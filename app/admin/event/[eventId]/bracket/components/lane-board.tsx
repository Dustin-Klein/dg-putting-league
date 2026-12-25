import { RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import type { LaneBoardState } from '@/lib/hooks/use-lane-board';
import type { LaneBoardLane } from '@/lib/types/lane-board';
import { cn } from '@/lib/utils/utils';

function laneState({ label, maintenance, match }: LaneBoardLane): { text: string; className: string } {
  if (match?.status === 'playing') return { text: 'Playing', className: 'text-success' };
  if (match) return { text: `Head to ${label.toLowerCase()}`, className: 'text-warning' };
  return { text: maintenance ? 'Maintenance' : 'Open', className: 'text-muted-foreground' };
}

function LaneCard({ lane }: { lane: LaneBoardLane }) {
  const state = laneState(lane);
  const secondChance = lane.match ? lane.match.event === 'second_chance' : lane.lent === 'now';
  return (
    <li className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className="font-score text-2xl font-bold">{lane.label}</h2>
        <span className={cn('text-sm font-semibold', state.className)}>{state.text}</span>
      </div>
      {secondChance && <p className="text-sm font-semibold text-info">Second chance</p>}
      {lane.match?.sides.map((side, index) => (
        <div key={index} className="flex items-center justify-between gap-3">
          <div className="min-w-0 text-sm font-medium">
            {side.players.length === 0 && <p>TBD</p>}
            {side.players.map((player) => <p key={player.id} className="truncate">{player.name}</p>)}
          </div>
          <span className="font-score text-4xl font-bold tabular-nums">
            {lane.match?.status === 'playing' ? side.score ?? 0 : '–'}
          </span>
        </div>
      ))}
    </li>
  );
}

/** What every lane is playing, from `useLaneBoard`. Read-only. */
export function LaneBoard({ board, failed, isRefreshing, refresh }: Pick<LaneBoardState, 'board' | 'failed' | 'isRefreshing' | 'refresh'>) {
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

  return (
    <ul aria-label="Lanes" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {board.lanes.map((lane) => <LaneCard key={lane.id} lane={lane} />)}
    </ul>
  );
}
