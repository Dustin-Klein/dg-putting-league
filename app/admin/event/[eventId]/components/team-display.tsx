'use client';

import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { PlayerLink } from '@/components/player-link';
import { PoolBadge } from '@/components/pool-badge';
import { EventWithDetails } from '@/lib/types/event';
import type { Team, TeamMember } from '@/lib/types/team';
import { poolLabel, sortBySlot } from '@/lib/utils/team-utils';
import { ArrowLeftRight, Trophy, Users } from 'lucide-react';
import { EntryZoneCell } from './event-handicap';
import { SubstituteDialog } from './substitute-dialog';

interface TeamDisplayProps {
  event: EventWithDetails;
  isAdmin?: boolean;
  /** Called after a substitution, to reload the event. */
  onChanged?: () => void;
}

export function TeamDisplay({ event, isAdmin = false, onChanged }: TeamDisplayProps) {
  const teams = event.teams || [];
  const [substituteTeam, setSubstituteTeam] = useState<Team | null>(null);
  const canSubstitute = isAdmin && event.status === 'bracket';
  const pooled = event.team_size === 2 && event.team_assignment === 'random_pairing';
  const formationDetail =
    event.team_size === 1
      ? 'Every player enters the bracket on their own'
      : pooled
        ? 'Teams are formed with 1 player from Pool A and 1 player from Pool B'
        : event.team_assignment === 'manual'
          ? `Teams of ${event.team_size} were picked by the organizer`
          : `Teams of ${event.team_size} were drawn at random from all players`;
  // Column headers follow the first team's slots: pool names when the event drew
  // from pools, otherwise player positions.
  const slotHeaders = sortBySlot(teams[0]?.team_members ?? []).map((member) =>
    poolLabel(member.event_player.pool) ?? (event.team_size === 1 ? 'Player' : `Player ${member.slot}`)
  );
  // Let each ten-team column stack its members when the names would be squeezed out.
  const memberLayout = event.team_size > 2 ? '@4xl:flex-row' : '@md:flex-row';

  if (teams.length === 0) {
    return (
      <div className="text-center py-12">
        <Users className="mx-auto h-12 w-12 text-muted-foreground mb-4" />
        <h3 className="text-lg font-medium text-muted-foreground mb-2">No Teams Generated</h3>
        <p className="text-sm text-muted-foreground">
          Teams will be generated when the event status changes to bracket play.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h2 className="text-2xl font-bold flex items-center gap-2">
          <Trophy className="h-6 w-6" />
          Teams
        </h2>
        <Badge variant="secondary">
          {teams.length} teams
        </Badge>
      </div>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,28rem),1fr))] gap-4">
        {Array.from({ length: Math.ceil(teams.length / 10) }, (_, colIndex) => {
          const columnTeams = teams.slice(colIndex * 10, (colIndex + 1) * 10);
          return (
            <div key={colIndex} className="@container space-y-1">
              <div className="flex items-center gap-2 px-2.5 py-1 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                <span className="w-7 shrink-0">Seed</span>
                <div className={`flex min-w-0 flex-1 flex-col gap-x-2 ${memberLayout}`}>
                  {slotHeaders.map((header) => (
                    <span key={header} className="flex-1 text-center">{header}</span>
                  ))}
                </div>
                <span className="w-10 text-right shrink-0">Total</span>
                {canSubstitute && <span className="w-8 shrink-0" aria-hidden="true" />}
              </div>
              {columnTeams.map((team) => {
                const members = sortBySlot(team.team_members);
                const hasScore = (member: TeamMember) =>
                  member.event_player.scoring_method !== 'default' && member.event_player.pfa_score != null;
                const combinedScore = members.reduce((sum, member) => sum + (member.event_player.pfa_score ?? 0), 0);

                return (
                  <div key={team.id} className="flex items-center gap-2 px-2.5 py-1.5 rounded border bg-card text-card-foreground text-sm">
                    <span className="font-score text-base font-bold text-primary tabular-nums w-7 shrink-0">#{team.seed}</span>
                    <div className={`flex min-w-0 flex-1 flex-col gap-2 ${memberLayout}`}>
                      {members.map((member) => {
                        const subbedFor = team.substitutions?.findLast((sub) => sub.in_event_player_id === member.event_player_id);
                        return (
                          <div key={member.event_player_id} className={`flex items-center gap-1 min-w-0 flex-1 ${event.handicap_enabled ? 'flex-wrap' : ''}`}>
                            <PoolBadge
                              pool={member.event_player.pool}
                              className="h-4 w-4 p-0 flex items-center justify-center text-[9px] shrink-0"
                            />
                            <span className="truncate font-medium" title={subbedFor ? `${subbedFor.out_player_name} → ${member.event_player.player.full_name}` : undefined}>
                              {/* The truncating parent clips an outer focus ring. */}
                              <PlayerLink playerNumber={member.event_player.player.player_number} className="focus-visible:ring-inset">
                                {member.event_player.player.full_name}
                              </PlayerLink>
                            </span>
                            {subbedFor && (
                              <span
                                className="shrink-0 rounded bg-info/15 px-1 text-[9px] font-bold tracking-wide text-info uppercase"
                                title={`Substituted in for ${subbedFor.out_player_name}`}
                              >
                                Sub
                                <span className="sr-only"> for {subbedFor.out_player_name}</span>
                              </span>
                            )}
                            <span className="text-[10px] text-muted-foreground shrink-0">
                              ({hasScore(member) ? member.event_player.pfa_score!.toFixed(2) : 'X'})
                            </span>
                            {event.handicap_enabled && <EntryZoneCell entry={member.event_player} compact />}
                          </div>
                        );
                      })}
                    </div>
                    <span className="font-score tabular-nums font-bold text-xs shrink-0 w-10 text-right">
                      {members.every(hasScore) ? (
                        combinedScore.toFixed(2)
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </span>
                    {canSubstitute && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8 shrink-0"
                        onClick={() => setSubstituteTeam(team)}
                        aria-label={`Substitute a player on seed ${team.seed}`}
                        title="Substitute a player"
                      >
                        <ArrowLeftRight className="size-4" />
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>

      {canSubstitute && (
        <SubstituteDialog
          event={event}
          team={substituteTeam}
          teams={teams}
          open={substituteTeam !== null}
          onOpenChange={(open) => { if (!open) setSubstituteTeam(null); }}
          onDone={() => onChanged?.()}
        />
      )}

      <div className="bg-muted/50 rounded-lg p-4">
        <h3 className="font-medium mb-2">Team Generation Details</h3>
        <ul className="text-sm text-muted-foreground space-y-1">
          <li>• {formationDetail}</li>
          <li>
            • {event.team_size === 1 ? 'Players are seeded by score' : 'Teams are seeded based on combined scores'}
            {' '}(lower seed = higher score)
          </li>
          {event.qualification_round_enabled ? (
            <li>• Scores based on qualification round performance</li>
          ) : (
            <>
              <li>
                • Scores based on PFA (Per Frame Average): putts made per frame over the last 18 months — this
                league&apos;s frames at any distance, plus verified leagues&apos; frames within 1 ft of this event&apos;s distance
              </li>
              <li>
                • Players with no frame history show &quot;X&quot;
                {pooled && ' and are assigned pools by default pool setting'}
              </li>
            </>
          )}
        </ul>
      </div>
    </div>
  );
}
