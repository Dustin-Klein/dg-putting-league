import { RefreshCw } from 'lucide-react';
import { Fragment, useContext } from 'react';
import { PlayerLink, PlayerNames } from '@/components/player-link';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useMediaQuery } from '@/lib/hooks/use-media-query';
import type { LaneBoardState } from '@/lib/hooks/use-lane-board';
import type { LaneBoard as LaneBoardData } from '@/lib/types/lane-board';
import { fitOnDeck, ON_DECK_EM } from '@/lib/utils/lane-board-layout';
import { shortPlayerNames, shortTeamName } from '@/lib/utils/lane-scorecard';
import { LaneBoardSingle } from './lane-board-single';
import { LaneViewerContext, ShortName } from './lane-column';
import { WideLanes } from './lane-strip';

/** Narrower, four doubles scorecards side by side would be unreadable. */
const WIDE_SCREENS = '(min-width: 1200px)';

interface LaneBoardProps extends Pick<LaneBoardState, 'board' | 'failed' | 'isRefreshing' | 'refresh'> {
  /** The viewer's linked player: their lane and name are marked. */
  myPlayerId?: string;
  linkPlayers?: boolean;
}

/** What every lane is playing, from `useLaneBoard`. Read-only. */
export function LaneBoard({ board, failed, isRefreshing, refresh, myPlayerId, linkPlayers = false }: LaneBoardProps) {
  const wide = useMediaQuery(WIDE_SCREENS);

  if (!board && failed) {
    return (
      <div role="alert" className="py-12 text-center">
        <p className="text-muted-foreground">Could not load the lanes.</p>
        <Button onClick={refresh} disabled={isRefreshing} className="mt-4">
          <RefreshCw className="size-4" />
          Retry
        </Button>
      </div>
    );
  }
  if (!board) return <Skeleton role="status" aria-label="Loading lanes" className="h-64" />;
  if (board.lanes.length === 0) return <p className="py-12 text-center text-muted-foreground">No lanes in play</p>;

  if (!wide) {
    return (
      <LaneViewerContext value={{ myPlayerId, linkPlayers }}>
        <div className="mx-auto w-full max-w-2xl">
          <LaneBoardSingle lanes={board.lanes} />
          <OnDeckLine board={board} />
        </div>
      </LaneViewerContext>
    );
  }

  // Everything inside is sized in `em`: 16px when the board is 1824px wide, as on a 1920px TV.
  return (
    <LaneViewerContext value={{ myPlayerId, linkPlayers }}>
      <div className="@container">
        <div className="text-[length:calc(100cqw/114)]">
          <WideLanes lanes={board.lanes} />
          <OnDeckLine board={board} wide />
        </div>
      </div>
    </LaneViewerContext>
  );
}

function OnDeckLine({ board, wide = false }: { board: LaneBoardData; wide?: boolean }) {
  const { linkPlayers } = useContext(LaneViewerContext);
  if (board.on_deck.length === 0) return null;
  const bothInPlay = board.event_status === 'bracket' && board.partner_event_id !== null;
  const entries = board.on_deck.map(({ event, position, teams, short_teams, player_numbers }) => {
    const secondChance = bothInPlay && event === 'second_chance';
    const place = position === 1 ? 'On deck' : 'In the hole';
    const shortened = (team: string[], side: number) =>
      wide && team.length === 2 ? team.map((name, slot) => short_teams?.[side]?.[slot] ?? name) : null;
    const playerNumber = (side: number, slot: number) => (linkPlayers ? player_numbers?.[side]?.[slot] : undefined);
    return {
      key: `${event}-${position}`,
      color: secondChance ? 'text-info' : 'text-on-deck',
      place: secondChance ? `Second chance ${place.toLowerCase()}` : place,
      text: teams.map((team, side) => shortened(team, side)?.join(' & ') ?? shortTeamName(team)).join(' vs '),
      teams: teams.map((team, side) =>
        shortened(team, side)?.map((short, slot) => (
          <Fragment key={slot}>
            {slot > 0 && ' & '}
            <PlayerLink playerNumber={playerNumber(side, slot)}><ShortName name={team[slot]} short={short} /></PlayerLink>
          </Fragment>
        )) ?? (
          <PlayerNames key={side} players={shortPlayerNames(team).map((name, slot) => ({
            name,
            player_number: playerNumber(side, slot),
          }))} />
        )
      ),
    };
  });

  if (!wide) {
    return (
      <ul aria-label="Up next" className="flex flex-col gap-y-1 pt-3.5 text-sm font-semibold">
        {entries.map(({ key, color, place, teams }) => (
          <li key={key}>
            <span className={`mr-[0.667em] ${color}`}>{place}</span>
            {teams[0]}
            <span className="mx-[0.333em] font-medium text-muted-foreground">vs</span>
            {teams[1]}
          </li>
        ))}
      </ul>
    );
  }

  const { stacked, size } = fitOnDeck(entries.map(({ place, text }) => `${place} ${text}`));
  return (
    <div className="mx-auto flex h-[5.4em] flex-col justify-center pb-[0.625em]" style={{ maxWidth: `${ON_DECK_EM}em` }}>
      <ul
        aria-label="Up next"
        style={{ fontSize: `${size}em` }}
        className={`flex justify-center gap-x-[2.333em] leading-[1.45] font-semibold ${stacked ? 'flex-col items-center' : ''}`}
      >
        {entries.map(({ key, color, place, teams }) => (
          <li key={key} className="flex max-w-full min-w-0 whitespace-nowrap">
            <span className={`mr-[0.667em] shrink-0 ${color}`}>{place}</span>
            <span className="truncate">{teams[0]}</span>
            <span className="mx-[0.333em] shrink-0 font-medium text-muted-foreground">vs</span>
            <span className="truncate">{teams[1]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
