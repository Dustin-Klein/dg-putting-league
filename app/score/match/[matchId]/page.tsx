'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { useCoalescedRefresh } from '@/lib/hooks/use-coalesced-refresh';
import { readScoringSession } from '@/lib/utils/scoring-session';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { MatchSetup } from './components/match-setup';
import { FrameWizard } from './components/frame-wizard';
import { ReviewSubmit } from './components/review-submit';
import type { WizardStage, MatchInfo, ScoreState } from './components/wizard-types';
import { getFrameNumbers, getScoreKey, areScoresTiedWithLocalScores } from './components/wizard-types';

const LOAD_FAILED = "Couldn't load this match. Check your connection and try again.";
const WRONG_EVENT = "This match isn't part of the event you're scoring.";
const SAVE_UNCONFIRMED = "Couldn't confirm the save. Check the scores and try again.";

/** Sends a scoring request; failures throw the server's message, or `fallback` if there is none. */
async function sendScoring(url: string, method: 'PUT' | 'PATCH', body: object, fallback: string): Promise<Response> {
  const response = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).catch(() => null);

  if (!response?.ok) {
    const data = await response?.json().catch(() => null);
    throw new Error(data?.error || fallback);
  }
  return response;
}

export default function MatchScoringPage({
  params,
}: {
  params: Promise<{ matchId: string }>;
}) {
  const router = useRouter();
  const [matchId, setMatchId] = useState<string | null>(null);
  const [accessCode, setAccessCode] = useState<string | null>(null);
  const [bonusPointEnabled, setBonusPointEnabled] = useState(true);
  const [bracketFrameCount, setBracketFrameCount] = useState<number | null>(null);
  const [match, setMatch] = useState<MatchInfo | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isCompleting, setIsCompleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Wizard state
  const [wizardStage, setWizardStage] = useState<WizardStage>('setup');
  const [currentFrame, setCurrentFrame] = useState(1);

  // Optimistic local scores for immediate UI feedback
  const [localScores, setLocalScores] = useState<ScoreState>(new Map());

  // Resolve params
  useEffect(() => {
    params.then((p) => setMatchId(p.matchId));
  }, [params]);

  const fetchMatch = useCallback(async (signal: AbortSignal) => {
    if (!accessCode || !matchId) return;
    let serverMessage: string | null = null;
    try {
      const response = await fetch(`/api/score/match/${matchId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ access_code: accessCode }),
        signal,
      });

      if (!response.ok) {
        const data = await response.json().catch(() => null);
        serverMessage = data?.error ?? null;
        // The server only says "Forbidden" when the match belongs to another event.
        if (response.status === 403 && serverMessage) serverMessage = WRONG_EVENT;
        throw new Error(serverMessage ?? 'Failed to load match');
      }

      const data = await response.json();
      if (signal.aborted) return;
      setMatch(data);
      // The event's scoring settings come with the match.
      setBonusPointEnabled(data.bonus_point_enabled);
      setBracketFrameCount(data.bracket_frame_count);
      setLoadError(null);
    } catch (err) {
      if (signal.aborted) return;
      // Not in the banner: a message there means a save, start or submit wasn't confirmed.
      console.error('Failed to load match:', err);
      setLoadError(serverMessage ?? LOAD_FAILED);
    } finally {
      if (!signal.aborted) setIsLoading(false);
    }
  }, [accessCode, matchId]);
  const matchRefresh = useCoalescedRefresh(fetchMatch, accessCode && matchId ? `${accessCode}:${matchId}` : null);

  useEffect(() => {
    const code = readScoringSession()?.code;
    if (!code) {
      router.replace('/score');
      return;
    }
    setAccessCode(code);
  }, [router]);

  useEffect(() => {
    if (accessCode && matchId) {
      setIsLoading(true);
      matchRefresh.refresh();
    }
  }, [accessCode, matchId, matchRefresh]);

  // Realtime subscription for frame_results changes (a frame save is one refetch)
  useEffect(() => {
    if (!matchId || !accessCode) return;

    const supabase = createClient();
    const bracketMatchId = parseInt(matchId, 10);

    if (isNaN(bracketMatchId)) return;

    const channel = supabase
      .channel(`public-match-scoring-${bracketMatchId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'putting_league',
          table: 'frame_results',
          filter: `bracket_match_id=eq.${bracketMatchId}`,
        },
        () => {
          matchRefresh.request();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [matchId, accessCode, matchRefresh]);

  // Save all local scores for a frame to the server
  const saveFrameScores = useCallback(async (frameNumber: number): Promise<boolean> => {
    if (!accessCode || !matchId || !match) return true;
    setError(null);

    // Collect all local scores for this frame
    const allPlayers = [...match.team_one.players, ...match.team_two.players];
    const frameScores: Array<{ event_player_id: string; putts_made: number }> = [];

    for (const player of allPlayers) {
      const key = getScoreKey(player.event_player_id, frameNumber);
      const localScore = localScores.get(key);
      if (localScore !== undefined) {
        frameScores.push({
          event_player_id: player.event_player_id,
          putts_made: localScore,
        });
      }
    }

    // Only call API if there are local scores to save
    if (frameScores.length === 0) return true;

    try {
      const response = await sendScoring(
        `/api/score/match/${matchId}/batch`,
        'PUT',
        { access_code: accessCode, frame_number: frameNumber, scores: frameScores },
        SAVE_UNCONFIRMED
      );

      const updatedMatch = await response.json().catch(() => null);
      if (!updatedMatch) throw new Error(SAVE_UNCONFIRMED);
      // A read still in flight started before this save; the save's result is newer.
      matchRefresh.invalidate();
      setMatch(updatedMatch);

      // Clear local scores for this frame now that server confirmed
      setLocalScores(prev => {
        const next = new Map(prev);
        for (const player of allPlayers) {
          const key = getScoreKey(player.event_player_id, frameNumber);
          next.delete(key);
        }
        return next;
      });

      return true;
    } catch (err) {
      console.error('Failed to save frame scores:', err);
      setError(err instanceof Error ? err.message : SAVE_UNCONFIRMED);
      return false;
    }
  }, [accessCode, matchId, match, localScores, matchRefresh]);

  // Simple score change - just updates local state, no API call
  const handleScoreChange = (
    eventPlayerId: string,
    frameNumber: number,
    puttsMade: number
  ): void => {
    const saveKey = getScoreKey(eventPlayerId, frameNumber);
    setLocalScores(prev => {
      const next = new Map(prev);
      next.set(saveKey, puttsMade);
      return next;
    });
  };

  const handleScoreClear = (eventPlayerId: string, frameNumber: number): void => {
    const saveKey = getScoreKey(eventPlayerId, frameNumber);
    setLocalScores(prev => {
      const next = new Map(prev);
      next.delete(saveKey);
      return next;
    });
  };

  const handleComplete = async () => {
    if (!accessCode || !matchId || !match) return;

    // Save any pending scores before completing
    const saved = await saveFrameScores(currentFrame);
    if (!saved) return;

    if (match.team_one_score === match.team_two_score) {
      setError('Scores are tied. Continue scoring in overtime until there is a winner.');
      return;
    }

    setIsCompleting(true);
    setError(null);

    try {
      await sendScoring(
        `/api/score/match/${matchId}`,
        'PATCH',
        { access_code: accessCode },
        "Couldn't confirm the match was submitted. Try again."
      );

      router.push('/score/matches');
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't confirm the match was submitted. Try again.");
    } finally {
      setIsCompleting(false);
    }
  };

  // Wizard navigation handlers
  const handleBeginScoring = async () => {
    if (!accessCode || !matchId || bracketFrameCount === null) return;

    // Transition match to Running so admin idle timer clears
    setError(null);
    try {
      await sendScoring(
        `/api/score/match/${matchId}`,
        'PATCH',
        { access_code: accessCode, action: 'start' },
        "Couldn't confirm the match started. Try again."
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't confirm the match started. Try again.");
      return;
    }
    // The lane may have been assigned since this match was loaded.
    matchRefresh.refresh();

    // If match already has scores, start from where they left off
    if (match && match.frames.length > 0) {
      // Find the first incomplete frame
      const frameNumbers = getFrameNumbers(match, bracketFrameCount);
      const allPlayers = [...match.team_one.players, ...match.team_two.players];

      for (const frameNum of frameNumbers) {
        const frame = match.frames.find(f => f.frame_number === frameNum);
        const isComplete = allPlayers.every(player => {
          const result = frame?.results.find(r => r.event_player_id === player.event_player_id);
          return result?.putts_made !== undefined;
        });

        if (!isComplete) {
          setCurrentFrame(frameNum);
          setWizardStage('scoring');
          return;
        }
      }

      // All frames complete, go to the last one
      setCurrentFrame(frameNumbers[frameNumbers.length - 1]);
    } else {
      setCurrentFrame(1);
    }
    setWizardStage('scoring');
  };

  const handleNextFrame = async () => {
    if (!match || bracketFrameCount === null) return;

    // Check if tied before saving (local scores will be cleared after save)
    const isTiedBeforeSave = areScoresTiedWithLocalScores(match, localScores, bonusPointEnabled, bracketFrameCount);

    const saved = await saveFrameScores(currentFrame);
    if (!saved) return;

    const frameNumbers = getFrameNumbers(match, bracketFrameCount);
    const currentIndex = frameNumbers.indexOf(currentFrame);

    // Check if we need overtime using pre-save tie status
    if (currentFrame >= bracketFrameCount && isTiedBeforeSave) {
      // Add overtime frame
      setCurrentFrame(currentFrame + 1);
    } else if (currentIndex < frameNumbers.length - 1) {
      setCurrentFrame(frameNumbers[currentIndex + 1]);
    }
  };

  const handlePrevFrame = async () => {
    const saved = await saveFrameScores(currentFrame);
    if (!saved) return;

    if (currentFrame > 1) {
      setCurrentFrame(currentFrame - 1);
    }
  };

  const handleGoToFrame = async (frameNumber: number) => {
    const saved = await saveFrameScores(currentFrame);
    if (!saved) return;

    setCurrentFrame(frameNumber);
  };

  const handleFinishScoring = async () => {
    const saved = await saveFrameScores(currentFrame);
    if (!saved) return;

    setWizardStage('review');
  };

  const handleBackToSetup = () => {
    setWizardStage('setup');
  };

  const handleBackToScoring = () => {
    setWizardStage('scoring');
  };

  const handleEditFrame = (frameNumber: number) => {
    setCurrentFrame(frameNumber);
    setWizardStage('scoring');
  };

  const handleBackToMatches = () => {
    router.push('/score/matches');
  };

  const handleRetryLoad = () => {
    setLoadError(null);
    setIsLoading(true);
    matchRefresh.refresh();
  };

  if (!match && loadError) {
    return (
      <div className="h-full flex items-center justify-center p-4">
        <Card className="w-full max-w-md">
          <CardContent className="pt-6 text-center">
            <p role="alert" className="text-destructive mb-4">{loadError}</p>
            <div className="flex flex-wrap justify-center gap-2">
              <Button variant="outline" onClick={handleBackToMatches}>Back to matches</Button>
              <Button onClick={handleRetryLoad}>Try again</Button>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Loading state
  if (isLoading || !match || bracketFrameCount === null) {
    return (
      <div className="h-full flex items-center justify-center">
        <div className="animate-pulse text-muted-foreground">Loading match...</div>
      </div>
    );
  }

  // Render based on wizard stage
  switch (wizardStage) {
    case 'setup':
      return (
        <MatchSetup
          match={match}
          error={error}
          onBeginScoring={handleBeginScoring}
          onBack={handleBackToMatches}
        />
      );

    case 'scoring':
      return (
        <FrameWizard
          match={match}
          localScores={localScores}
          bonusPointEnabled={bonusPointEnabled}
          standardFrames={bracketFrameCount}
          currentFrame={currentFrame}
          error={error}
          onScoreChange={handleScoreChange}
          onScoreClear={handleScoreClear}
          onNextFrame={handleNextFrame}
          onPrevFrame={handlePrevFrame}
          onGoToFrame={handleGoToFrame}
          onFinish={handleFinishScoring}
          onBack={handleBackToSetup}
        />
      );

    case 'review':
      return (
        <ReviewSubmit
          match={match}
          standardFrames={bracketFrameCount}
          isCompleting={isCompleting}
          error={error}
          onSubmit={handleComplete}
          onEditFrame={handleEditFrame}
          onBack={handleBackToScoring}
        />
      );
  }
}
