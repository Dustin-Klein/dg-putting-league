'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { StatusBadge } from '@/components/status-badge';
import { cn } from '@/lib/utils/utils';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ArrowLeft, RefreshCw, LayoutGrid, MapPin } from 'lucide-react';
import Link from 'next/link';
import { formatDisplayDate } from '@/lib/utils/date-utils';
import { MatchStatus } from '@/lib/types/bracket';
import type { PublicMatchInfo, PublicPlayerInfo, ScoringLane } from '@/lib/types/scoring';
import { ZoneBadge } from '@/components/zone-badge';
import { safeStorageGet, safeStorageRemove, safeStorageSet } from '@/lib/utils/safe-storage';
import { forgetScoringCode, readScoringSession } from '@/lib/utils/scoring-session';
import { useIdentityGrace } from '@/lib/hooks/use-identity-grace';
import { useMyPlayer } from '@/lib/hooks/use-my-player';
import { countCompletedFrames } from '@/app/score/components/scoring-wizard/scoring-utils';

interface EventInfo {
  id: string;
  event_date: string;
  location: string | null;
  lane_count: number;
  bonus_point_enabled: boolean;
  bracket_frame_count: number;
  status: string;
}

interface MatchLoad {
  event: EventInfo;
  matches: PublicMatchInfo[];
  lanes: ScoringLane[];
}

const showAllKey = (eventId: string, playerId: string) => `scoring_show_all:${eventId}:${playerId}`;

const hasPlayer = (match: PublicMatchInfo, playerId: string) =>
  [match.team_one, match.team_two].some(team => team.players.some(p => p.player_id === playerId));

export default function MatchesPage() {
  const router = useRouter();
  const [accessCode, setAccessCode] = useState<string | null>(null);
  const { player, loading: identityLoading, refresh: refreshPlayer } = useMyPlayer();
  /** The latest answer, which may still be waiting for the viewer's identity. */
  const [loaded, setLoaded] = useState<MatchLoad | null>(null);
  /** The answer on screen. */
  const [shown, setShown] = useState<MatchLoad | null>(null);
  /** The linked player whose matches are the only ones listed; null lists them all. */
  const [onlyPlayerId, setOnlyPlayerId] = useState<string | null>(null);
  const [selectedLaneId, setSelectedLaneId] = useState<string | null>(null);
  const [isFetching, setIsFetching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latestFetch = useRef(0);

  const fetchMatches = useCallback(async (code: string) => {
    const fetchId = ++latestFetch.current;
    const isStale = () => fetchId !== latestFetch.current;
    try {
      setIsFetching(true);
      const response = await fetch('/api/score', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ access_code: code }),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.error || 'Failed to load matches');
      }

      const data = await response.json();
      if (isStale()) return;

      if (data.mode === 'qualification') {
        router.replace('/score/qualification');
        return;
      }

      setLoaded({ event: data.event, matches: data.matches, lanes: data.lanes ?? [] });
      setError(null);
    } catch (err) {
      if (isStale()) return;
      setError(err instanceof Error ? err.message : 'Failed to load matches');
    } finally {
      if (!isStale()) setIsFetching(false);
    }
  }, [router]);

  useEffect(() => {
    const code = readScoringSession()?.code;
    if (!code) {
      router.replace('/score');
      return;
    }
    setAccessCode(code);

    const storedLane = safeStorageGet(localStorage, 'scoring_device_lane');
    if (storedLane) setSelectedLaneId(storedLane);

    fetchMatches(code);
  }, [router, fetchMatches]);

  const filterFor = (load: MatchLoad) =>
    player
    && load.matches.some(m => hasPlayer(m, player.id))
    && !safeStorageGet(sessionStorage, showAllKey(load.event.id, player.id))
      ? player.id
      : null;

  const identityReady = useIdentityGrace(loaded, identityLoading);
  const laneIsSelected = !!loaded?.lanes.some(l => l.id === selectedLaneId);

  // The filter is chosen once per load, so a late identity can't move or hide a match.
  if (loaded && loaded !== shown && (identityReady || laneIsSelected)) {
    setShown(loaded);
    setOnlyPlayerId(filterFor(loaded));
  } else if (onlyPlayerId && onlyPlayerId !== player?.id) {
    setOnlyPlayerId(null);
  }

  // Clear a persisted selectedLaneId if it isn't present in the loaded lanes.
  // Prevents a stale localStorage value from filtering matches with no way to clear it.
  useEffect(() => {
    if (!shown) return;
    if (selectedLaneId && !shown.lanes.find(l => l.id === selectedLaneId)) {
      setSelectedLaneId(null);
      safeStorageRemove(localStorage, 'scoring_device_lane');
    }
  }, [shown, selectedLaneId]);

  // Auto-navigate when a match on the selected lane becomes active.
  // Skips navigation if we already auto-navigated to this match ID, so
  // returning via the back button doesn't immediately redirect again.
  useEffect(() => {
    if (!selectedLaneId || !shown) return;
    const laneMatch = shown.matches.find(
      m => m.lane_id === selectedLaneId &&
      (m.status === MatchStatus.Ready || m.status === MatchStatus.Running)
    );
    if (!laneMatch) return;

    const lastNavKey = 'scoring_last_autonav_match';
    const lastNavId = safeStorageGet(sessionStorage, lastNavKey);
    if (lastNavId === String(laneMatch.id)) return;

    safeStorageSet(sessionStorage, lastNavKey, String(laneMatch.id));
    router.push(`/score/match/${laneMatch.id}`);
  }, [selectedLaneId, shown, router]);

  const handleLaneSelect = (value: string) => {
    const laneId = value === 'all' ? null : value;
    setSelectedLaneId(laneId);
    if (laneId) {
      safeStorageSet(localStorage, 'scoring_device_lane', laneId);
    } else {
      safeStorageRemove(localStorage, 'scoring_device_lane');
      if (shown) setOnlyPlayerId(filterFor(shown));
    }
  };

  const handleRefresh = () => {
    if (!accessCode) return;
    fetchMatches(accessCode);
    refreshPlayer();
  };

  const handleShowAll = (showAll: boolean) => {
    if (!player || !shown) return;
    const key = showAllKey(shown.event.id, player.id);
    if (showAll) {
      safeStorageSet(sessionStorage, key, '1');
    } else {
      safeStorageRemove(sessionStorage, key);
    }
    setOnlyPlayerId(showAll ? null : player.id);
  };

  const handleSelectMatch = (matchId: number) => {
    router.push(`/score/match/${matchId}`);
  };

  const handleBack = () => {
    if (accessCode) forgetScoringCode(accessCode);
    router.replace('/score');
  };

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <Card className="w-full max-w-md">
          <CardContent className="pt-6 text-center">
            <p className="text-destructive mb-4">{error}</p>
            <Button onClick={handleBack}>Back to Access Code</Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!shown) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-pulse text-muted-foreground">Loading matches...</div>
      </div>
    );
  }

  const { event, matches, lanes } = shown;
  const selectedLane = lanes.find(l => l.id === selectedLaneId);
  const myMatches = player ? matches.filter(m => hasPlayer(m, player.id)) : [];
  const showingOnlyMine = !selectedLane && onlyPlayerId !== null;

  let displayedMatches = matches;
  if (selectedLane) displayedMatches = matches.filter(m => m.lane_id === selectedLane.id);
  else if (showingOnlyMine) displayedMatches = myMatches;

  let heading = 'Matches on the lanes';
  if (selectedLane) heading = `Matches on ${selectedLane.label}`;
  else if (showingOnlyMine) heading = 'Your match';

  const canToggleMine = !selectedLane && myMatches.length > 0 && myMatches.length < matches.length;
  const noneAreMine = !selectedLane && player !== null && matches.length > 0 && myMatches.length === 0;
  const myMatchElsewhere = selectedLane && !displayedMatches.some(m => myMatches.includes(m))
    ? myMatches[0]
    : undefined;

  return (
    <div className="min-h-screen bg-background">
      {/* Scoreboard band: dark in both themes, like the site header. */}
      <header className="bg-board border-b border-board dark:border-border">
        <div className="dark text-foreground max-w-2xl mx-auto px-4 pt-2 pb-[18px] flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <Button variant="ghost" onClick={handleBack} className="-ml-3 px-3 font-medium">
              <ArrowLeft className="size-5" />
              Change event
            </Button>
            <div className="flex items-center gap-1.5">
              <Button variant="outline" asChild className="h-10 px-3">
                <Link href={`/event/${event.id}/bracket`}>
                  <LayoutGrid className="size-4" />
                  Bracket
                </Link>
              </Button>
              <Button
                variant="outline"
                size="icon"
                className="size-10"
                aria-label="Refresh"
                onClick={handleRefresh}
              >
                <RefreshCw className={cn('size-4', (isFetching || loaded !== shown) && 'animate-spin')} />
              </Button>
            </div>
          </div>

          <div className="flex flex-col gap-0.5">
            <h1 className="font-score text-3xl leading-tight font-bold">Matches</h1>
            <p className="text-sm text-muted-foreground">
              {[accessCode && `Code ${accessCode}`, event.location, formatDisplayDate(event.event_date)]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>

          {lanes.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="device-lane" className="flex items-center gap-1.5 text-[13px] font-semibold text-foreground/85">
                <MapPin className="size-3.5" aria-hidden="true" />
                This device scores
              </label>
              <Select
                value={selectedLaneId ?? 'all'}
                onValueChange={handleLaneSelect}
              >
                <SelectTrigger id="device-lane" className="w-full data-[size=default]:h-12 rounded-xl text-base font-semibold">
                  <SelectValue placeholder="All lanes" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All lanes</SelectItem>
                  {lanes.map(lane => (
                    <SelectItem key={lane.id} value={lane.id}>
                      {lane.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>
      </header>

      <div className="max-w-2xl mx-auto p-4 flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          {/* One line, and a button that adds no height, so a late button moves no cards. */}
          <h2 className={cn('min-w-0 text-[15px] font-bold', !selectedLane && 'truncate')}>{heading}</h2>
          {canToggleMine && (
            <Button
              variant="ghost"
              className="-my-4 -mr-2 h-9 max-w-full shrink-0 px-2"
              onClick={() => handleShowAll(showingOnlyMine)}
            >
              <span className="truncate">{showingOnlyMine ? 'Show all matches' : 'Show only my match'}</span>
            </Button>
          )}
        </div>

        {displayedMatches.length === 0 ? (
          <Card>
            <CardContent className="py-6 text-center text-muted-foreground">
              {selectedLane ? (
                <>
                  Waiting for match on {selectedLane.label}...
                  <br />
                  The page will navigate automatically when a match is assigned.
                </>
              ) : (
                <>
                  No matches available for scoring right now.
                  <br />
                  Check back when matches are ready to play.
                </>
              )}
            </CardContent>
          </Card>
        ) : (
          displayedMatches.map((match) => {
            const running = match.status === MatchStatus.Running;
            return (
              <div
                key={match.id}
                data-state={running ? 'running' : 'ready'}
                className={cn(
                  'relative bg-card rounded-2xl border p-3.5 flex flex-col gap-3 cursor-pointer transition-colors',
                  running ? 'border-success ring-[0.5px] ring-success' : 'hover:border-input'
                )}
                onClick={() => handleSelectMatch(match.id)}
              >
                {!showingOnlyMine && myMatches.includes(match) && (
                  <span className="absolute -top-2.5 left-3.5 rounded-full bg-foreground px-2.5 py-0.5 text-xs font-bold leading-none text-background">
                    Your match
                  </span>
                )}
                <div className="flex items-center gap-2">
                  <StatusBadge tone={running ? 'success' : 'warning'}>
                    {match.lane_label && `${match.lane_label} · `}
                    {running ? 'In Progress' : 'Ready'}
                  </StatusBadge>
                  {running && (
                    <FrameProgress match={match} regulationFrames={event.bracket_frame_count} />
                  )}
                </div>

                <TeamRow team={match.team_one} score={match.team_one_score} side="one" showScore={running} />
                <TeamRow team={match.team_two} score={match.team_two_score} side="two" showScore={running} />

                <Button className="h-[50px] rounded-xl">
                  {running ? 'Continue scoring' : 'Score this match'}
                </Button>
              </div>
            );
          })
        )}

        {lanes.length > 0 && (
          <p className="mt-1 text-center text-[13px] text-muted-foreground">
            {selectedLane
              ? `Showing matches for ${selectedLane.label}. Its next match opens automatically.`
              : 'Pick a lane above and its next match opens automatically.'}
          </p>
        )}

        {noneAreMine && (
          <p className="text-center text-sm text-muted-foreground">None of these matches are yours right now.</p>
        )}

        {myMatchElsewhere && (
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-center text-sm">
            <p className="min-w-0 break-words">Your match is on {myMatchElsewhere.lane_label ?? 'another lane'}</p>
            {/* Leaves the lane alone: this may be a shared device that keeps scoring it. */}
            <Button variant="outline" className="h-10 px-3" onClick={() => handleSelectMatch(myMatchElsewhere.id)}>
              Open my match
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

function TeamRow({
  team,
  score,
  side,
  showScore,
}: {
  team: PublicMatchInfo['team_one'];
  score: number;
  side: 'one' | 'two';
  showScore: boolean;
}) {
  const names = team.players.map(p => p.full_name).join(' & ');
  return (
    <div className="flex items-center gap-2.5">
      <span
        aria-hidden="true"
        className={cn('w-[5px] self-stretch rounded-[3px]', side === 'one' ? 'bg-team-1' : 'bg-team-2')}
      />
      <span className="w-6 shrink-0 font-score text-sm font-semibold text-muted-foreground tabular-nums">
        #{team.seed}
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-[15px] font-semibold leading-snug">{team.pool_combo}</div>
        {names !== team.pool_combo && <div className="text-xs text-muted-foreground">{names}</div>}
        <TeamZoneBadges players={team.players} />
      </div>
      <span className="font-score text-[28px] leading-none font-bold tabular-nums">
        {showScore ? score : ''}
      </span>
    </div>
  );
}

function FrameProgress({ match, regulationFrames }: { match: PublicMatchInfo; regulationFrames: number }) {
  const playerIds = [...match.team_one.players, ...match.team_two.players].map((p) => p.event_player_id);
  const completed = countCompletedFrames(match.frames, playerIds);
  const overtime = completed - regulationFrames;
  return (
    <span className="ml-auto font-score text-sm font-semibold text-muted-foreground tabular-nums">
      {overtime > 0 ? `OT · frame ${overtime}` : `${completed}/${regulationFrames} frames`}
    </span>
  );
}

/** Each player's zone on a match card; nothing for an event without handicaps. */
function TeamZoneBadges({ players }: { players: PublicPlayerInfo[] }) {
  if (!players.some((player) => player.zone !== null)) return null;
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {players.map((player) => (
        <ZoneBadge
          key={player.event_player_id}
          zone={player.zone}
          distanceFt={player.putt_distance_ft}
          size="sm"
        />
      ))}
    </div>
  );
}
