'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import type { Match } from 'brackets-model';
import { Status } from 'brackets-model';
import type { Team } from '@/lib/types/team';
import { createClient } from '@/lib/supabase/client';
import { BracketCanvas, BracketLegend, BracketToolbar, BracketView, HideFinishedToggle, LaneBoard, LanesPresentation, SecondChanceToggle, ViewSwitch, MatchScoringDialog, PresentationView, useHideFinished, type BracketCanvasHandle } from './components';
import type { BracketWithTeams } from '@/lib/types/bracket';
import { Button } from '@/components/ui/button';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import { useCoalescedRefresh } from '@/lib/hooks/use-coalesced-refresh';
import { useLaneBoard } from '@/lib/hooks/use-lane-board';
import { usePartnerAccessCode } from '@/lib/hooks/use-partner-access-code';
import { useSecondChance } from '@/lib/hooks/use-second-chance-signup';
import { cn } from '@/lib/utils/utils';

interface MatchWithTeamInfo extends Match {
  team1?: Team;
  team2?: Team;
  displayNumber?: number;
}

export default function BracketPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const router = useRouter();
  const [eventId, setEventId] = useState<string | null>(null);
  const [bracketData, setBracketData] = useState<BracketWithTeams | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedMatch, setSelectedMatch] = useState<MatchWithTeamInfo | null>(null);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [scale, setScale] = useState(100);
  const canvasRef = useRef<BracketCanvasHandle>(null);
  const [hideFinished, setHideFinished] = useHideFinished();
  const secondChance = useSecondChance(eventId, { admin: true });
  const [isPresentationMode, setIsPresentationMode] = useState(false);

  // Resolve params
  useEffect(() => {
    params.then((p) => setEventId(p.eventId));
  }, [params]);

  // Fetch bracket data
  const fetchBracket = useCallback(async (signal: AbortSignal) => {
    if (!eventId) return;

    try {
      setLoading(true);
      const response = await fetch(`/api/event/${eventId}/bracket`, { signal });

      if (!response.ok) {
        if (response.status === 404) {
          if (!signal.aborted) setError('Bracket not found. The event may not have started bracket play yet.');
        } else {
          const data = await response.json();
          throw new Error(data.error || 'Failed to load bracket');
        }
        return;
      }

      const data = await response.json();
      if (signal.aborted) return;
      setBracketData(data);
      setError(null);
    } catch (err) {
      if (signal.aborted) return;
      setError(err instanceof Error ? err.message : 'Failed to load bracket');
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [eventId]);
  const bracketRefresh = useCoalescedRefresh(fetchBracket, eventId);
  // The error screen replaces both views, so changes must reach the bracket for it to recover.
  const lanes = useLaneBoard(eventId, error ? undefined : bracketData?.eventStatus, bracketRefresh);
  const { onChange } = lanes;
  const showLanes = lanes.view === 'lanes';
  const partnerCode = usePartnerAccessCode(
    eventId,
    isPresentationMode && showLanes ? lanes.board?.partner_event_id ?? null : null
  );

  // Initial fetch
  useEffect(() => {
    if (eventId) {
      bracketRefresh.refresh();
    }
  }, [eventId, bracketRefresh]);

  // Set up realtime subscription
  useEffect(() => {
    if (!eventId) return;

    const supabase = createClient();

    // Subscribe to bracket_match changes
    const channel = supabase
      .channel(`bracket-${eventId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'putting_league',
          table: 'bracket_match',
          filter: `event_id=eq.${eventId}`,
        },
        () => {
          onChange();
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'putting_league',
          table: 'lanes',
          filter: `event_id=eq.${eventId}`,
        },
        () => { onChange(); }
      )
      // Realtime DELETE events cannot be filtered by event_id.
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'putting_league', table: 'lanes' },
        () => { onChange(); }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [eventId, onChange]);

  const handleMatchClick = (match: Match, displayNumber?: number) => {
    if (!bracketData) return;

    const opp1 = match.opponent1 as { id: number | null } | null;
    const opp2 = match.opponent2 as { id: number | null } | null;

    const team1 = bracketData.participantTeamMap[opp1?.id ?? -1];
    const team2 = bracketData.participantTeamMap[opp2?.id ?? -1];

    setSelectedMatch({ ...match, team1, team2, displayNumber });
    setIsDialogOpen(true);
  };

  const handleScoreSubmit = () => {
    bracketRefresh.refresh();
  };

  if (loading && !bracketData) {
    return (
      <div className="container mx-auto px-4 py-8">
        <div className="animate-pulse space-y-4">
          <div className="h-8 bg-muted rounded w-48"></div>
          <div className="h-64 bg-muted rounded"></div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="container mx-auto px-4 py-8">
        <Button
          variant="ghost"
          onClick={() => router.back()}
          className="mb-4"
        >
          <ArrowLeft className="mr-2 h-4 w-4" />
          Back
        </Button>
        <div className="text-center py-12">
          <p className="text-muted-foreground">{error}</p>
          <Button onClick={bracketRefresh.refresh} className="mt-4">
            <RefreshCw className="mr-2 h-4 w-4" />
            Retry
          </Button>
        </div>
      </div>
    );
  }

  if (!bracketData) {
    return (
      <div className="container mx-auto px-4 py-8">
        <Button
          variant="ghost"
          onClick={() => router.back()}
          className="mb-4"
        >
          <ArrowLeft className="mr-2 h-4 w-4" />
          Back
        </Button>
        <div className="text-center py-12">
          <p className="text-muted-foreground">No bracket data available</p>
        </div>
      </div>
    );
  }

  const viewSwitch = lanes.available ? <ViewSwitch view={lanes.view} onChange={lanes.setView} /> : undefined;

  if (isPresentationMode && showLanes) {
    return (
      <LanesPresentation
        lanes={lanes}
        stageName={bracketData.bracket.stage.name}
        onExit={() => setIsPresentationMode(false)}
        accessCodes={{ own: bracketData.accessCode, partner: partnerCode }}
      />
    );
  }

  if (isPresentationMode) {
    return (
      <>
        <PresentationView
          data={bracketData}
          viewSwitch={viewSwitch}
          manualScale={scale / 100}
          hideFinished={hideFinished}
          onToggleHideFinished={() => setHideFinished((prev) => !prev)}
          secondChance={secondChance}
          onMatchClick={handleMatchClick}
          onRefresh={bracketRefresh.refresh}
          isRefreshing={loading}
          onExit={() => setIsPresentationMode(false)}
          accessCode={bracketData.accessCode}
        />
        {eventId && (
          <MatchScoringDialog
            match={selectedMatch}
            displayNumber={selectedMatch?.displayNumber}
            team1={selectedMatch?.team1}
            team2={selectedMatch?.team2}
            eventId={eventId}
            open={isDialogOpen}
            onOpenChange={setIsDialogOpen}
            onScoreSubmit={handleScoreSubmit}
            isCorrectionMode={
              bracketData?.eventStatus === 'bracket' &&
              selectedMatch !== null &&
              (selectedMatch.status === Status.Completed || selectedMatch.status === Status.Archived)
            }
          />
        )}
      </>
    );
  }

  return (
    <div
      className={cn(
        'mx-auto flex max-w-[1200px] flex-col gap-3 px-4 pt-4 md:gap-5 md:px-6 md:pt-6 md:pb-12',
        // On phones the bracket fills the screen and pans inside it; the lanes scroll with the page.
        showLanes ? 'pb-6' : 'h-[calc(100dvh-65px)] md:h-auto'
      )}
    >
      <BracketToolbar
        title={bracketData.bracket.stage.name}
        view={lanes.view}
        scale={scale}
        onScaleChange={(percent) => canvasRef.current?.setScale(percent)}
        onBack={() => router.back()}
        onRefresh={showLanes ? lanes.refresh : bracketRefresh.refresh}
        isRefreshing={showLanes ? lanes.isRefreshing : loading}
        onPresent={() => setIsPresentationMode(true)}
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        {viewSwitch}
        {!showLanes && (
          <>
            <BracketLegend className={lanes.available ? 'order-last w-full' : undefined} />
            <div className="flex flex-wrap gap-2">
              <SecondChanceToggle secondChance={secondChance} />
              <HideFinishedToggle hideFinished={hideFinished} onToggle={() => setHideFinished((prev) => !prev)} />
            </div>
          </>
        )}
      </div>

      {showLanes ? (
        <LaneBoard board={lanes.board} failed={lanes.failed} isRefreshing={lanes.isRefreshing} refresh={lanes.refresh} linkPlayers />
      ) : (
        <div className="-mx-4 min-h-0 flex-1 overflow-hidden border-t bg-card md:mx-0 md:flex-none md:rounded-[18px] md:border">
          <BracketCanvas ref={canvasRef} onScaleChange={setScale} className="h-full">
            <BracketView
              data={bracketData}
              eventStatus={bracketData.eventStatus}
              onMatchClick={handleMatchClick}
              hideFinished={hideFinished}
            />
          </BracketCanvas>
        </div>
      )}

      {eventId && (
        <MatchScoringDialog
          match={selectedMatch}
          displayNumber={selectedMatch?.displayNumber}
          team1={selectedMatch?.team1}
          team2={selectedMatch?.team2}
          eventId={eventId}
          open={isDialogOpen}
          onOpenChange={setIsDialogOpen}
          onScoreSubmit={handleScoreSubmit}
          isCorrectionMode={
            bracketData?.eventStatus === 'bracket' &&
            selectedMatch !== null &&
            (selectedMatch.status === Status.Completed || selectedMatch.status === Status.Archived)
          }
        />
      )}
    </div>
  );
}
