'use client';

import { useState, useEffect } from 'react';
import type { Match } from 'brackets-model';
import type { PublicMatchDetails, TeamWithPlayers } from '@/lib/types/scoring';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Loader2 } from 'lucide-react';
import { PlayerLink, PlayerNames } from '@/components/player-link';
import { ZoneBadge } from '@/components/zone-badge';
import { cn } from '@/lib/utils/utils';
import { poolLabel, sortBySlot } from '@/lib/utils/team-utils';

interface MatchResultsDialogProps {
  match: Match | null;
  eventId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Link players' names to their pages. */
  linkPlayers?: boolean;
}

export function MatchResultsDialog({
  match,
  eventId,
  open,
  onOpenChange,
  linkPlayers = false,
}: MatchResultsDialogProps) {
  const [matchDetails, setMatchDetails] = useState<PublicMatchDetails | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !match || !eventId) {
      setMatchDetails(null);
      setError(null);
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    setError(null);

    fetch(`/api/public/event/${eventId}/bracket/match/${match.id}`)
      .then(async (res) => {
        if (!res.ok) {
          const message = await res.json().then((errorBody) => errorBody.error).catch(() => null);
          throw new Error(message || 'Failed to load match results');
        }
        return res.json();
      })
      .then((matchDetails) => {
        if (!cancelled) setMatchDetails(matchDetails);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load match results');
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, match, eventId]);

  if (!match) return null;

  const team1Score = matchDetails?.opponent1?.score ?? 0;
  const team2Score = matchDetails?.opponent2?.score ?? 0;
  const standardFrames = matchDetails?.bracket_frame_count ?? 0;
  const frames = matchDetails?.frames ?? [];

  const frameNumbers = standardFrames > 0
    ? Array.from(
        { length: Math.max(standardFrames, ...frames.map((f) => f.frame_number)) },
        (_, i) => i + 1
      )
    : [];

  const getPlayerScore = (eventPlayerId: string, frameNumber: number): number | null => {
    const frame = frames.find((f) => f.frame_number === frameNumber);
    const result = frame?.results?.find((r) => r.event_player_id === eventPlayerId);
    return result?.putts_made ?? null;
  };

  const getPlayerTotalPoints = (eventPlayerId: string): number => {
    let total = 0;
    for (const frame of frames) {
      const result = frame.results?.find((r) => r.event_player_id === eventPlayerId);
      if (result) total += result.points_earned;
    }
    return total;
  };

  const teamName = (team: TeamWithPlayers | null) =>
    linkPlayers && team?.players.length ? (
      <PlayerNames
        players={sortBySlot(team.players).map(({ player }) => ({ name: player.full_name, player_number: player.player_number }))}
      />
    ) : (
      team?.pool_combo
    );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="grid-cols-[minmax(0,1fr)] sm:max-w-4xl">
        <DialogHeader className="pr-8 text-left">
          <DialogTitle>Match {match.number} Results</DialogTitle>
          <DialogDescription>Frame-by-frame results</DialogDescription>
        </DialogHeader>

        {isLoading ? (
          <div className="flex items-center justify-center py-12">
            <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          </div>
        ) : error ? (
          <div className="text-center py-8">
            <p className="text-destructive">{error}</p>
          </div>
        ) : matchDetails ? (
          <div className="space-y-4">
            {/* Score Summary */}
            <Card>
              <CardContent className="pt-6">
                <div className="flex items-center justify-around gap-3 text-center">
                  <div className="min-w-0 flex-1 break-words">
                    <div className="text-sm text-muted-foreground mb-1">
                      #{matchDetails.team_one?.seed} {teamName(matchDetails.team_one)}
                    </div>
                    <div className={cn(
                      "text-4xl font-score tabular-nums font-bold",
                      team1Score > team2Score && "text-success"
                    )}>
                      {team1Score}
                    </div>
                  </div>
                  <div className="text-2xl text-muted-foreground">vs</div>
                  <div className="min-w-0 flex-1 break-words">
                    <div className="text-sm text-muted-foreground mb-1">
                      #{matchDetails.team_two?.seed} {teamName(matchDetails.team_two)}
                    </div>
                    <div className={cn(
                      "text-4xl font-score tabular-nums font-bold",
                      team2Score > team1Score && "text-success"
                    )}>
                      {team2Score}
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Frame-by-frame table */}
            {frames.length === 0 ? (
              <p className="text-center text-muted-foreground py-4">No results recorded yet</p>
            ) : (
              <Card className="overflow-hidden">
                <CardHeader className="pb-2">
                  <CardTitle className="text-lg">Frame Scores</CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  <div className="overflow-x-auto">
                    <table className="w-full">
                      <thead>
                        <tr className="border-b bg-muted/50">
                          <th className="text-left p-3 font-medium">Player</th>
                          {frameNumbers.map((num) => (
                            <th
                              key={num}
                              className={cn(
                                "text-center p-3 font-medium min-w-[60px]",
                                num > standardFrames && "bg-warning/10"
                              )}
                            >
                              {num > standardFrames ? `OT${num - standardFrames}` : num}
                            </th>
                          ))}
                          <th className="text-center p-3 font-medium bg-muted min-w-[70px]">
                            Total
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {matchDetails.team_one && (
                          <>
                            <tr className="bg-team-1/5">
                              <td
                                colSpan={frameNumbers.length + 2}
                                className="p-2 text-xs font-semibold text-muted-foreground"
                              >
                                {teamName(matchDetails.team_one)}
                              </td>
                            </tr>
                            {sortBySlot(matchDetails.team_one.players).map((player) => (
                              <tr key={player.event_player_id} className="border-b">
                                <td className="p-3">
                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                    <span className="font-medium">
                                      <PlayerLink playerNumber={linkPlayers ? player.player.player_number : null}>
                                        {player.player.full_name}
                                      </PlayerLink>
                                    </span>
                                    <ZoneBadge zone={player.zone} distanceFt={player.putt_distance_ft} size="sm" />
                                  </div>
                                  {player.pool && (
                                    <div className="text-xs text-muted-foreground">
                                      {poolLabel(player.pool)}
                                    </div>
                                  )}
                                </td>
                                {frameNumbers.map((frameNum) => {
                                  const score = getPlayerScore(player.event_player_id, frameNum);
                                  return (
                                    <td
                                      key={frameNum}
                                      className={cn(
                                        "text-center p-3 font-score tabular-nums",
                                        frameNum > standardFrames && "bg-warning/5"
                                      )}
                                    >
                                      {score ?? '—'}
                                    </td>
                                  );
                                })}
                                <td className="text-center p-3 bg-muted font-score tabular-nums font-bold text-lg">
                                  {getPlayerTotalPoints(player.event_player_id)}
                                </td>
                              </tr>
                            ))}
                          </>
                        )}

                        {matchDetails.team_two && (
                          <>
                            <tr className="bg-team-2/5">
                              <td
                                colSpan={frameNumbers.length + 2}
                                className="p-2 text-xs font-semibold text-muted-foreground"
                              >
                                {teamName(matchDetails.team_two)}
                              </td>
                            </tr>
                            {sortBySlot(matchDetails.team_two.players).map((player) => (
                              <tr key={player.event_player_id} className="border-b">
                                <td className="p-3">
                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                    <span className="font-medium">
                                      <PlayerLink playerNumber={linkPlayers ? player.player.player_number : null}>
                                        {player.player.full_name}
                                      </PlayerLink>
                                    </span>
                                    <ZoneBadge zone={player.zone} distanceFt={player.putt_distance_ft} size="sm" />
                                  </div>
                                  {player.pool && (
                                    <div className="text-xs text-muted-foreground">
                                      {poolLabel(player.pool)}
                                    </div>
                                  )}
                                </td>
                                {frameNumbers.map((frameNum) => {
                                  const score = getPlayerScore(player.event_player_id, frameNum);
                                  return (
                                    <td
                                      key={frameNum}
                                      className={cn(
                                        "text-center p-3 font-score tabular-nums",
                                        frameNum > standardFrames && "bg-warning/5"
                                      )}
                                    >
                                      {score ?? '—'}
                                    </td>
                                  );
                                })}
                                <td className="text-center p-3 bg-muted font-score tabular-nums font-bold text-lg">
                                  {getPlayerTotalPoints(player.event_player_id)}
                                </td>
                              </tr>
                            ))}
                          </>
                        )}
                      </tbody>
                    </table>
                  </div>
                </CardContent>
              </Card>
            )}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
