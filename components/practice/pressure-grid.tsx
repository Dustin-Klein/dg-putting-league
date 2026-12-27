import { Check, X } from 'lucide-react';
import type { PracticeSet } from '@/lib/types/practice';
import { pressureSummary } from '@/lib/utils/practice-games';
import { cn } from '@/lib/utils/utils';
import { GameTiles } from './game-tiles';

export function PressureGrid({ sets }: { sets: PracticeSet[] }) {
  const { rows, rounds, tiles } = pressureSummary(sets);
  return (
    <div className="flex flex-col gap-5 tabular-nums">
      {/* Negative margin cancels the outer border spacing. */}
      <div className="-m-1">
        <table className="w-full table-fixed border-separate border-spacing-1">
          <caption className="px-1 pb-2">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold">Round by round</h3>
              <span className="text-xs text-muted-foreground">Six angles</span>
            </div>
          </caption>
          <thead>
            <tr className="text-xs text-muted-foreground">
              <th scope="col" className="relative w-10"><span className="sr-only">Distance</span></th>
              {rounds.map((_, index) => (
                <th key={index} scope="col" className="relative font-normal">
                  <span className="sr-only">Round </span>{index + 1}
                </th>
              ))}
              <th scope="col" className="relative w-8"><span className="sr-only">Made</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ distanceFt, putts, makes }) => (
              <tr key={distanceFt}>
                <th scope="row" className="text-left text-[13px] font-bold whitespace-nowrap">{distanceFt} ft</th>
                {putts.map((putt, index) => {
                  const made = putt.makes === 1;
                  const Icon = made ? Check : X;
                  return (
                    <td key={index} className="relative p-0">
                      <span className={cn('flex h-11 items-center justify-center rounded-md',
                        made ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground')}>
                        <Icon aria-hidden="true" className="size-5" strokeWidth={2.5} />
                        <span className="sr-only">{made ? 'Made' : 'Missed'}</span>
                      </span>
                    </td>
                  );
                })}
                <td className="p-0 text-right text-sm font-bold">{makes}/{putts.length}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" className="text-left text-xs font-normal text-muted-foreground">Points</th>
              {rounds.map((makes, index) => (
                <td key={index} className="p-0 text-center text-[13px] font-semibold">{makes}</td>
              ))}
              <td className="p-0 text-right text-sm font-bold">{rounds.reduce((total, makes) => total + makes, 0)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <GameTiles tiles={tiles} />
    </div>
  );
}
