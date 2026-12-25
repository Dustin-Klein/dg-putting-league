'use client';

import { useEffect, useState } from 'react';
import type { SecondChanceSignup } from '@/lib/types/event';
import { formatMoney } from '@/lib/utils/event-setup';
import { getSecondChanceRailLayout, type RailList } from '@/lib/utils/second-chance-rail-layout';
import { ScrollingName } from './match-card';
import { ScorePanel } from './score-panel';

export const RAIL_PAGE_MS = 15_000;

/** Rows on a full page of getSecondChanceRailLayout, narrow or wide. */
const PENDING_ROWS = 10;
const SIGNED_UP_ROWS = 3;

/** Paged lists keep a full page's height, so a short last page doesn't move the rest. */
function rowCount({ names, columns, pageCount }: RailList, fullRows: number) {
  return pageCount > 1 ? fullRows : Math.ceil(names.length / columns);
}

function PageLabel({ list }: { list: RailList }) {
  if (list.pageCount === 1) return null;
  return (
    <span className="ml-auto shrink-0 text-[1.0625em] leading-tight font-semibold whitespace-nowrap text-muted-foreground tabular-nums">
      {list.page} of {list.pageCount}
    </span>
  );
}

interface SecondChanceRailProps {
  signup: SecondChanceSignup;
  /** Docks the score panel at the top of the rail. */
  accessCode?: string;
}

/**
 * Who can still sign up for the second chance, beside the TV bracket. Sized in `em` from the
 * screen (16px at 1920x1080), so every TV gets the same proportions. The 9px floor keeps the text
 * and QR code usable in narrow windows, which have height to spare.
 */
export function SecondChanceRail({ signup, accessCode }: SecondChanceRailProps) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((prev) => prev + 1), RAIL_PAGE_MS);
    return () => clearInterval(timer);
  }, []);

  const { wide, pending, signedUp } = getSecondChanceRailLayout(signup.pending, signup.signed_up, tick);
  const pendingRows = rowCount(pending, PENDING_ROWS);

  return (
    <aside
      aria-label="Second chance"
      className={`mt-[1em] mr-[1em] mb-[0.75em] flex shrink-0 flex-col gap-[0.75em] text-[length:min(100vh/67.5,max(100vw/120,9px))] ${wide ? 'w-[35em]' : 'w-[27.5em]'}`}
    >
      {accessCode && <ScorePanel accessCode={accessCode} docked />}
      <section className="flex min-h-0 flex-1 flex-col gap-[1.125em] overflow-hidden rounded-[1.125em] border bg-card px-[1.5em] pt-[1.375em] pb-[1.25em]">
        <div className="flex shrink-0 items-center gap-[1.125em]">
          <span className="font-score text-[5.5em] leading-[0.8] font-bold text-info">{signup.pending.length}</span>
          <div className="flex min-w-0 flex-col gap-[0.25em]">
            <h2 className="font-score text-[2.375em] leading-none font-bold">Second chance</h2>
            <p className="text-[1.25em] leading-tight font-medium whitespace-nowrap text-muted-foreground">
              knocked out, not signed up yet
            </p>
          </div>
          <PageLabel list={pending} />
        </div>

        {pending.names.length > 0 ? (
          // Rows give up spacing, never text size, when the panel above or the lists below are tall.
          <ul
            className="grid min-h-0 gap-x-[1.5em]"
            style={{
              flex: `0 1 ${pendingRows * (wide ? 2.75 : 2.9375)}em`,
              gridTemplateColumns: `repeat(${pending.columns}, minmax(0, 1fr))`,
              gridTemplateRows: `repeat(${pendingRows}, minmax(0, 1fr))`,
            }}
          >
            {pending.names.map((name, index) => (
              <li key={`${index}-${name}`} className="flex min-w-0 items-center border-t">
                <div className="min-w-0 flex-1 text-[1.625em] leading-[1.2] font-semibold">
                  <ScrollingName name={name} />
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="border-t pt-[1em]">
            <p className="text-[1.625em] leading-tight font-semibold">
              {signup.knocked_out === 0 ? "Nobody's out yet" : 'No one left to sign up'}
            </p>
          </div>
        )}

        <div className="mt-auto flex shrink-0 flex-col gap-[0.875em]">
          {(signup.signed_up.length > 0 || signup.other_signups > 0) && (
            <div>
              <div className="mb-[0.375em] flex items-center gap-[1em]">
                <h3 className="text-[0.9375em] leading-tight font-bold tracking-[0.08em] text-muted-foreground uppercase">
                  Already signed up
                </h3>
                <PageLabel list={signedUp} />
              </div>
              {signedUp.names.length > 0 && (
                <ul
                  className="grid gap-x-[1em] gap-y-[0.125em] text-muted-foreground"
                  style={{
                    gridTemplateColumns: `repeat(${signedUp.columns}, minmax(0, 1fr))`,
                    gridTemplateRows: `repeat(${rowCount(signedUp, SIGNED_UP_ROWS)}, ${wide ? 1.541 : 1.63}em)`,
                  }}
                >
                  {signedUp.names.map((name, index) => (
                    <li key={`${index}-${name}`} className={`min-w-0 leading-[1.45] ${wide ? 'text-[1.0625em]' : 'text-[1.125em]'}`}>
                      <ScrollingName name={name} />
                    </li>
                  ))}
                </ul>
              )}
              {signup.other_signups > 0 && (
                <p className="text-[1.0625em] leading-[1.45] text-muted-foreground">
                  +{signup.other_signups} not in the main event
                </p>
              )}
            </div>
          )}
          <div className="rounded-[0.75em] bg-info/15 px-[1em] py-[0.75em] text-info">
            <p className="flex justify-between text-[1.3125em] leading-[1.2] font-bold">
              <span>See the organizer to sign up</span>
              {signup.entry_fee ? <span>{formatMoney(signup.entry_fee)}</span> : null}
            </p>
          </div>
          <p className="text-[1.0625em] leading-[1.4] text-muted-foreground">Not just for knockouts. Anyone can join.</p>
        </div>
      </section>
    </aside>
  );
}
