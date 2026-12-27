import { Fragment } from 'react';
import type { PracticeSet } from '@/lib/types/practice';
import { ladderPoints, ladderSummary } from '@/lib/utils/practice-games';
import { GameTiles } from './game-tiles';

export function LadderGrid({ sets }: { sets: PracticeSet[] }) {
  return (
    <div className="space-y-5 tabular-nums">
      <section className="relative space-y-3.5">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-sm font-semibold">Your climb</h3>
          <p aria-hidden="true" className="text-xs text-muted-foreground">Six sets, left to right</p>
        </div>
        <ol className="sr-only">
          {sets.map((set, index) => {
            const points = ladderPoints(set);
            return (
              <li key={index}>
                {`Set ${index + 1}: ${set.distanceFt} ft, ${set.makes} of ${set.attempts}, ${points} ${points === 1 ? 'point' : 'points'}`}
              </li>
            );
          })}
        </ol>
        <div aria-hidden="true" className="grid grid-cols-[2.25rem_repeat(6,minmax(0,1fr))] items-center gap-1">
          {[30, 25, 20, 15, 10].map(distanceFt => (
            <Fragment key={distanceFt}>
              <span className="text-xs text-muted-foreground">{distanceFt} ft</span>
              {sets.map((set, index) => set.distanceFt === distanceFt ? (
                <span key={index} className="flex h-10 items-center justify-center rounded-md bg-primary font-score text-xl leading-none font-bold text-primary-foreground">
                  {set.makes}/{set.attempts}
                </span>
              ) : <span key={index} className="h-10 rounded-md bg-muted" />)}
            </Fragment>
          ))}
          <span className="text-xs text-muted-foreground">Points</span>
          {sets.map((set, index) => (
            <span key={index} className="text-center text-[13px] font-semibold">+{ladderPoints(set)}</span>
          ))}
        </div>
      </section>
      <GameTiles tiles={ladderSummary(sets).tiles} />
    </div>
  );
}
