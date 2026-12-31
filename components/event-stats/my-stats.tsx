'use client';

import { Fragment } from 'react';
import Link from 'next/link';
import { PlayerLink } from '@/components/player-link';
import { ZoneBadge } from '@/components/zone-badge';
import { useMyPlayer } from '@/lib/hooks/use-my-player';
import type { PublicEventStats, StandingRow } from '@/lib/types/event-stats';
import { cn } from '@/lib/utils/utils';
import { formatPlacement } from '@/lib/utils/format-utils';
import { DASH, formatCount, formatFt, formatOne, formatRate } from './format';
import { SectionHeading, Tile, card, statusBadge } from './report';

const nameList = new Intl.ListFormat('en', { type: 'conjunction' });

function renderTeamMembers(partners: StandingRow['members']) {
  let elementIndex = 0;
  return nameList.formatToParts(['you', ...partners.map((p) => p.name)]).map((part, i) => {
    if (part.type !== 'element') return <Fragment key={i}>{part.value}</Fragment>;
    const current = elementIndex++;
    if (current === 0) return <Fragment key={i}>{part.value}</Fragment>;
    const partner = partners[current - 1];
    return <PlayerLink key={partner.entry_id} playerNumber={partner.player_number}>{partner.name}</PlayerLink>;
  });
}

/** The signed-in viewer's own numbers; renders nothing unless their linked player is in this event. */
export function MyStats({ stats }: { stats: PublicEventStats }) {
  const { player: viewer } = useMyPlayer();
  if (!viewer) return null;

  const isViewer = (p: { player_number: number }) => p.player_number === viewer.player_number;
  const player = stats.players.find(isViewer);
  const standing = stats.standings.find((row) => row.members.some(isViewer));
  if (!player && !standing) return null;

  const live = stats.event.status === 'bracket';
  const singles = stats.event.team_size === 1;
  const name = player?.name ?? standing?.members.find(isViewer)?.name ?? viewer.full_name;
  const partners = standing?.members.filter((m) => !isViewer(m)) ?? [];
  const frames = player?.line.frames ?? 0;
  const season = player?.season;

  const frameNote = (seasonText: string | null) => {
    if (frames === 0) return live ? 'No frames yet' : 'No frames recorded';
    return [
      player?.small_sample ? 'Small sample' : null,
      seasonText && `Season ${seasonText}`,
    ].filter(Boolean).join(' · ') || 'This event';
  };
  const makeNote = frames > 0 && !stats.event.putt_counts_reliable
    ? 'Imported scores: points only'
    : frameNote(season?.make_rate != null ? formatRate(season.make_rate) : null);
  const pointsNote = frameNote(season?.points_per_match != null ? formatOne(season.points_per_match) : null);

  const own = (label: string) => (singles ? label : `Your ${label.toLowerCase()}`);
  const shared = (label: string) => (singles ? label[0].toUpperCase() + label.slice(1) : `Team ${label}`);
  const place = live ? standing?.seed : standing?.placement;
  const details = frames > 0 && player ? [
    { label: 'Frames', value: player.line.frames },
    { label: 'Matches', value: player.matches },
    { label: '3-for-3', value: player.line.threes },
    { label: 'Best match', value: player.best_match },
  ].filter((d) => d.value !== null) : [];

  return (
    <section aria-labelledby="my-stats-h" className="flex flex-col gap-3">
      <SectionHeading id="my-stats-h" title="Your stats" />
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Link href={`/player/${viewer.player_number}`} className="inline-flex min-h-8 min-w-0 items-center font-semibold wrap-anywhere hover:underline">
            {name}
          </Link>
          {player && (
            <>
              <ZoneBadge zone={player.zone} distanceFt={player.distance_ft} size="sm" />
              {(player.zone === null || player.zone_moved) && (
                <span className="text-sm text-muted-foreground">
                  {[player.zone === null ? formatFt(player.distance_ft) : null, player.zone_moved ? 'moved mid-event' : null].filter(Boolean).join(' · ')}
                </span>
              )}
            </>
          )}
          {singles && standing && statusBadge(standing)}
        </div>
        {!singles && standing && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
            <span>{partners.length > 0 ? <>Your team: {renderTeamMembers(partners)}</> : 'Your team'}</span>
            {statusBadge(standing)}
          </div>
        )}
      </div>
      <div className={cn('grid grid-cols-2 gap-3', standing && 'lg:grid-cols-4')}>
        <Tile label={own('Make %')} value={formatRate(player?.line.make_rate)} sub={makeNote} />
        <Tile label={own('Pts / match')} value={formatOne(player?.line.points_per_match)} sub={pointsNote} />
        {standing && (
          <>
            <Tile
              label={shared(live ? 'seed' : 'place')}
              value={live ? formatCount(place) : place != null ? formatPlacement(place) : DASH}
              sub={`of ${stats.counts.teams} ${singles ? 'players' : 'teams'}`}
            />
            <Tile label={shared('W–L')} value={`${standing.wins}–${standing.losses}`} sub={live ? 'Completed matches' : 'Official results'} />
          </>
        )}
      </div>
      {details.length > 0 && (
        <dl className={cn(card, 'flex flex-wrap gap-x-5 gap-y-1 px-4 py-3 text-sm')}>
          {details.map((d) => (
            <div key={d.label} className="flex gap-1.5">
              <dt className="text-muted-foreground">{d.label}</dt>
              <dd className="font-semibold tabular-nums">{d.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
