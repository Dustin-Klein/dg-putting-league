'use client';

import { useId } from 'react';
import { AlertTriangle, Check, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { PlayerLink } from '@/components/player-link';
import { ZoneBadge, formatDistanceFt, zoneColorClass } from '@/components/zone-badge';
import type { EventWithDetails } from '@/lib/types/event';
import { cn } from '@/lib/utils/utils';
import { effectiveZoneFor, useStartingZones } from './use-starting-zones';

const REFRESH_FAILED = 'Couldn’t refresh starting zones. The list below may be out of date.';
const PILL = 'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold';

/**
 * Admin pre-bracket card for confirming starting zones for players without a zone record.
 * Appears above the player list only when anyone is listed (or a load failed).
 */
export function StartingZonesCard({
  event,
  qualificationSaves = 0,
  paymentSaves = 0,
  distanceSaves = 0,
  onZonesConfirmed,
}: {
  event: EventWithDetails;
  qualificationSaves?: number;
  paymentSaves?: number;
  distanceSaves?: number;
  onZonesConfirmed: () => void | Promise<void>;
}) {
  const headingId = useId();
  const {
    active,
    data,
    players,
    sortedZones,
    validZones,
    drafts,
    readyUnconfirmed,
    loadError,
    actionError,
    submitting,
    pickZone,
    confirm,
    retryLoad,
  } = useStartingZones({ event, qualificationSaves, paymentSaves, distanceSaves, onZonesConfirmed });

  if (!active) return null;
  const hasPlayers = players.length > 0;
  if (!hasPlayers && !loadError) return null;

  const distanceOf = (zone: number) => sortedZones.find((z) => z.zone === zone)?.distance_ft;
  const distance = data?.qualification_distance_ft ?? event.qualification_distance_ft;
  const busy = submitting !== null;

  return (
    <Card aria-labelledby={headingId}>
      <CardHeader className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between sm:p-6">
        <div className="flex flex-col gap-1">
          <CardTitle id={headingId}>Starting zones</CardTitle>
          <CardDescription>A suggestion from a few putts. You decide.</CardDescription>
        </div>
        {hasPlayers && (
          <Button
            className="w-full sm:w-auto"
            disabled={busy || readyUnconfirmed.length === 0}
            onClick={() => void confirm(
              'all',
              readyUnconfirmed.map((i) => i.assignment),
              readyUnconfirmed.length === 1 ? readyUnconfirmed[0].player.player_name : undefined
            )}
          >
            {submitting === 'all' && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
            Confirm all
          </Button>
        )}
      </CardHeader>

      <CardContent className="flex flex-col gap-3 p-4 pt-0 sm:p-6 sm:pt-0">
        {loadError && (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm">
            <span className="min-w-0 flex-1 basis-48">{hasPlayers ? REFRESH_FAILED : loadError}</span>
            <Button variant="outline" disabled={busy} onClick={retryLoad}>
              Try again
            </Button>
          </div>
        )}
        {actionError && hasPlayers && (
          <div role="alert" className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive">
            {actionError}
          </div>
        )}

        {hasPlayers && (
          <ul aria-label="Starting zone suggestions" className="m-0 flex list-none flex-col gap-2.5 p-0">
            {players.map((player) => {
              const stillQualifying = player.suggested_zone === null;
              const pickedZone = effectiveZoneFor(player, drafts, validZones);
              const canConfirm = !stillQualifying && pickedZone !== null
                && (!player.confirmed || player.score_changed || pickedZone !== player.current_zone);
              const scoreText = `${player.putts_made} of ${player.putts_attempted} from ${distance} ft`;
              return (
                <li
                  key={player.event_player_id}
                  className={cn(
                    'flex flex-col gap-3 rounded-xl border bg-background p-3.5 sm:flex-row sm:items-center sm:justify-between',
                    player.score_changed && 'border-warning/50 bg-warning/10'
                  )}
                >
                  <div className="flex min-w-0 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <PlayerLink playerNumber={player.player_number} className="-my-2 inline-flex min-h-11 items-center font-semibold">
                        {player.player_name}
                      </PlayerLink>
                      {stillQualifying && <span className={cn(PILL, 'bg-muted text-muted-foreground')}>Still qualifying</span>}
                      {player.score_changed ? (
                        <span className={cn(PILL, 'bg-warning/15 text-warning')}>
                          <AlertTriangle className="size-3" aria-hidden="true" />Score changed
                        </span>
                      ) : player.confirmed && !stillQualifying ? (
                        <span className={cn(PILL, 'bg-success/15 text-success')}>
                          <Check className="size-3" aria-hidden="true" />Confirmed
                        </span>
                      ) : null}
                      {player.confirmed && <ZoneBadge zone={player.current_zone} distanceFt={distanceOf(player.current_zone)} size="sm" />}
                    </div>
                    <p className="text-sm text-muted-foreground tabular-nums">
                      {stillQualifying
                        ? `${player.frames_completed} of ${player.frames_required} frames${player.putts_attempted > 0 ? ` · ${scoreText}` : ''}`
                        : player.score_changed ? `${scoreText} · New suggestion: Zone ${player.suggested_zone}`
                        : player.confirmed ? scoreText
                        : `${scoreText} · Suggested: Zone ${player.suggested_zone}`}
                    </p>
                  </div>

                  {!stillQualifying && sortedZones.length > 0 && pickedZone !== null && (
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                      <div role="radiogroup" aria-label={`Starting zone for ${player.player_name}`} className="flex flex-wrap gap-1.5">
                        {sortedZones.map((zone) => (
                          <button
                            key={zone.zone}
                            type="button"
                            role="radio"
                            aria-checked={zone.zone === pickedZone}
                            aria-label={`Zone ${zone.zone}, ${formatDistanceFt(zone.distance_ft)} feet${zone.zone === player.suggested_zone ? ', suggested' : ''}`}
                            disabled={busy}
                            onClick={() => pickZone(player, zone.zone)}
                            className={cn(
                              'inline-flex min-h-11 items-center rounded-lg border px-2.5 py-2 text-xs font-bold tabular-nums transition-opacity disabled:opacity-50 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-hidden',
                              zoneColorClass(zone.zone),
                              zone.zone === pickedZone ? 'ring-2 ring-foreground ring-offset-2 ring-offset-background' : 'opacity-55 hover:opacity-100'
                            )}
                          >
                            Z{zone.zone} · {formatDistanceFt(zone.distance_ft)} ft
                          </button>
                        ))}
                      </div>
                      <Button
                        className="w-full sm:w-auto"
                        disabled={busy || !canConfirm}
                        onClick={() => void confirm(
                          player.event_player_id,
                          [{
                            event_player_id: player.event_player_id,
                            zone: pickedZone,
                            revision: player.revision,
                            expected_zone: player.current_zone,
                            expected_confirmed: player.confirmed,
                          }],
                          player.player_name
                        )}
                      >
                        {submitting === player.event_player_id && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
                        Confirm<span className="sr-only"> for {player.player_name}</span>
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
