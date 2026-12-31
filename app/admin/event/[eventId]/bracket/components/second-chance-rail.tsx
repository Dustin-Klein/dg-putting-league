'use client';

import { useCallback, useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { X } from 'lucide-react';
import { ToastAction } from '@/components/ui/toast';
import { useToast } from '@/components/ui/use-toast';
import type { RemoveSecondChancePlayer, SecondChanceSignupView } from '@/lib/hooks/use-second-chance-signup';
import type { SecondChancePlayer } from '@/lib/types/event';
import { formatMoney } from '@/lib/utils/event-setup';
import {
  getSecondChanceRailLayout,
  isWideRail,
  MIN_SIGNED_UP_ROWS,
  PENDING_ROWS,
  type RailList,
} from '@/lib/utils/second-chance-rail-layout';
import { cn } from '@/lib/utils/utils';
import { ScrollingName } from './match-card';
import { ScorePanel } from './score-panel';

export const RAIL_PAGE_MS = 15_000;
/** Remove buttons hide this long after the last sign of someone using the list. */
export const REMOVE_IDLE_MS = 10_000;

/** Heights in the signed-up list, in `em`. They are set on the elements, so the rows that fit can be computed. */
const SIGNED_UP_HEADER = 1.75;
const SIGNED_UP_GAP = 0.125;
const OTHER_SIGNUPS_LINE = 1.55;
const signedUpRowHeight = (wide: boolean) => (wide ? 1.541 : 1.63);

/** Paged lists keep a full page's height, so a short last page doesn't move the rest. */
function rowCount({ names, columns, pageCount }: RailList<unknown>, fullRows: number) {
  return pageCount > 1 ? fullRows : Math.ceil(names.length / columns);
}

/** An element's height in its own `em`, or 0 until measured. */
function useHeightInEm() {
  const [height, setHeight] = useState(0);
  const ref = useCallback((node: HTMLElement | null) => {
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => {
      setHeight(entry.contentRect.height / parseFloat(getComputedStyle(node).fontSize));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return [ref, height] as const;
}

function PageLabel({ list }: { list: RailList<unknown> }) {
  if (list.pageCount === 1) return null;
  return (
    <span className="ml-auto shrink-0 text-[1.0625em] leading-tight font-semibold whitespace-nowrap text-muted-foreground tabular-nums">
      {list.page} of {list.pageCount}
    </span>
  );
}

/** The rail as it was when the remove buttons appeared, so nothing moves under the pointer. */
interface Held {
  signup: SecondChanceSignupView;
  /** Their rows stay as gaps. */
  removedIds: string[];
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : 'Request failed');

interface SecondChanceRailProps {
  signup: SecondChanceSignupView;
  /** Docks the score panel at the top of the rail. */
  accessCode?: string;
  /** Offers a remove button per pending player. Needs `signup.pending_players`. */
  onRemove?: RemoveSecondChancePlayer;
}

/**
 * Who can still sign up for the second chance, beside the TV bracket. Sized in `em` from the
 * screen (16px at 1920x1080), so every TV gets the same proportions. The 9px floor keeps the text
 * and QR code usable in narrow windows, which have height to spare.
 */
export function SecondChanceRail({ signup: latest, accessCode, onRemove }: SecondChanceRailProps) {
  const { toast } = useToast();
  const [held, setHeld] = useState<Held | null>(null);
  const [requests, setRequests] = useState(0);
  const idleCount = useRef(0);
  const idleTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const lastPointer = useRef('');
  const listRef = useRef<HTMLUListElement>(null);
  useEffect(() => () => clearTimeout(idleTimer.current), []);

  const signup = held?.signup ?? latest;
  const isHolding = held !== null;
  const canRemove = onRemove !== undefined && signup.pending_players !== undefined;

  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (isHolding) return;
    const timer = setInterval(() => setTick((prev) => prev + 1), RAIL_PAGE_MS);
    return () => clearInterval(timer);
  }, [isHolding]);

  const reveal = () => {
    setHeld((prev) => prev ?? { signup: latest, removedIds: [] });
    clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => {
      idleCount.current++;
      setHeld(null);
    }, REMOVE_IDLE_MS);
  };
  // Touch and pen reveal on click instead: revealing earlier would let the same tap press a button.
  const revealOnMouse = (event: PointerEvent) => {
    // Browsers also send moves when the page changes under a mouse that is still.
    const position = `${event.screenX},${event.screenY}`;
    if (event.pointerType !== 'mouse' || position === lastPointer.current) return;
    lastPointer.current = position;
    reveal();
  };

  const track = async <T,>(request: Promise<T>) => {
    setRequests((count) => count + 1);
    try {
      return await request;
    } finally {
      setRequests((count) => count - 1);
    }
  };

  const putBack = async (player: SecondChancePlayer, undo: () => Promise<boolean>) => {
    try {
      if (!(await track(undo()))) {
        toast({ title: `${player.full_name} is no longer marked not interested` });
        return;
      }
      setHeld((prev) => prev && { ...prev, removedIds: prev.removedIds.filter((id) => id !== player.player_id) });
    } catch (error) {
      toast({ title: `Couldn’t put ${player.full_name} back`, description: errorText(error) });
    }
  };

  const remove = async (event: MouseEvent<HTMLButtonElement>, player: SecondChancePlayer) => {
    if (!onRemove || !held || requests > 0) return;
    const button = event.currentTarget;
    const idleCountAtStart = idleCount.current;
    try {
      const undo = await track(onRemove(player));
      // Focus shows the buttons, so once they have hidden it must stay where it is.
      if (idleCount.current === idleCountAtStart && document.activeElement === button) {
        const buttons = [...(listRef.current?.querySelectorAll('button') ?? [])];
        const index = buttons.indexOf(button);
        (buttons[index + 1] ?? buttons[index - 1])?.focus();
      }
      setHeld((prev) => {
        if (!prev) return prev;
        const removedIds = [...prev.removedIds, player.player_id];
        // With the whole page removed there is nothing left to hold still.
        return pageIds.every((id) => removedIds.includes(id)) ? null : { ...prev, removedIds };
      });
      toast({
        title: `Removed ${player.full_name}`,
        action: <ToastAction altText={`Undo removing ${player.full_name}`} onClick={() => putBack(player, undo)}>Undo</ToastAction>,
      });
    } catch (error) {
      toast({ title: `Couldn’t remove ${player.full_name}`, description: errorText(error) });
    }
  };

  const [signedUpRef, signedUpHeight] = useHeightInEm();
  const rowHeight = signedUpRowHeight(isWideRail(signup.pending.length));
  const aroundRows = SIGNED_UP_HEADER + (signup.other_signups > 0 ? OTHER_SIGNUPS_LINE : 0);
  const signedUpRows = Math.max(
    MIN_SIGNED_UP_ROWS,
    Math.floor((signedUpHeight - aroundRows + SIGNED_UP_GAP) / (rowHeight + SIGNED_UP_GAP)),
  );

  const pendingEntries: { full_name: string; player_id?: string }[] =
    signup.pending_players ?? signup.pending.map((full_name) => ({ full_name }));
  const { wide, pending, signedUp } = getSecondChanceRailLayout(pendingEntries, signup.signed_up, tick, signedUpRows);
  const pageIds = pending.names.flatMap(({ player_id }) => player_id ?? []);
  const pendingRows = rowCount(pending, PENDING_ROWS);
  const minSignedUpRows = Math.min(MIN_SIGNED_UP_ROWS, Math.ceil(signup.signed_up.length / signedUp.columns));

  return (
    <aside
      aria-label="Second chance"
      className={`mt-[1em] mr-[1em] mb-[0.75em] flex shrink-0 flex-col gap-[0.75em] text-[length:min(100vh/67.5,max(100vw/120,9px))] ${wide ? 'w-[35em]' : 'w-[27.5em]'}`}
    >
      {accessCode && <ScorePanel accessCode={accessCode} docked />}
      <section className="flex min-h-0 flex-1 flex-col gap-[1.125em] overflow-hidden rounded-[1.125em] border bg-card px-[1.5em] pt-[1.375em] pb-[1.25em]">
        <div className="flex shrink-0 items-center gap-[1.125em]">
          <span className="font-score text-[5.5em] leading-[0.8] font-bold text-info">{latest.pending.length}</span>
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
            ref={listRef}
            aria-label="Knocked out, not signed up yet"
            onPointerMove={canRemove ? revealOnMouse : undefined}
            onClick={canRemove ? reveal : undefined}
            onFocus={canRemove ? reveal : undefined}
            className="grid min-h-0 gap-x-[1.5em]"
            style={{
              flex: `0 1 ${pendingRows * (wide ? 2.75 : 2.9375)}em`,
              gridTemplateColumns: `repeat(${pending.columns}, minmax(0, 1fr))`,
              gridTemplateRows: `repeat(${pendingRows}, minmax(0, 1fr))`,
            }}
          >
            {pending.names.map(({ full_name, player_id }, index) => (
              <li key={player_id ?? `${index}-${full_name}`} className="relative flex min-w-0 items-center border-t">
                {!(player_id && held?.removedIds.includes(player_id)) && (
                  <>
                    <div className={cn('min-w-0 flex-1', isHolding && 'pr-[3em]')}>
                      <div className="text-[1.625em] leading-[1.2] font-semibold">
                        <ScrollingName name={full_name} />
                      </div>
                    </div>
                    {canRemove && player_id && (
                      // Out of the flow, so it can't change the row's height.
                      <button
                        type="button"
                        aria-label={`Remove ${full_name}`}
                        aria-disabled={requests > 0}
                        onClick={(event) => remove(event, { player_id, full_name })}
                        className={cn(
                          'absolute inset-y-0 right-0 flex w-[2.75em] items-center justify-center rounded-[0.5em] text-muted-foreground hover:bg-destructive/15 hover:text-destructive focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-hidden focus-visible:ring-inset',
                          isHolding ? 'aria-disabled:opacity-50' : 'pointer-events-none opacity-0',
                        )}
                      >
                        <X className="size-[1.5em]" />
                      </button>
                    )}
                  </>
                )}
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

        {(signup.signed_up.length > 0 || signup.other_signups > 0) && (
          // Takes the free height. Neither its basis nor (with overflow hidden) its minimum depends on
          // the names rendered, or measuring it to choose the page size would loop.
          <div
            ref={signedUpRef}
            className="-mb-[0.25em] flex flex-col justify-end overflow-hidden"
            style={{ flex: `1 0 ${aroundRows + minSignedUpRows * (rowHeight + SIGNED_UP_GAP)}em` }}
          >
            <div className="flex shrink-0 items-start gap-[1em]" style={{ height: `${SIGNED_UP_HEADER}em` }}>
              <h3 className="text-[0.9375em] leading-tight font-bold tracking-[0.08em] text-muted-foreground uppercase">
                Already signed up
              </h3>
              <PageLabel list={signedUp} />
            </div>
            {signedUp.names.length > 0 && (
              <ul
                className="grid shrink-0 gap-x-[1em] text-muted-foreground"
                style={{
                  rowGap: `${SIGNED_UP_GAP}em`,
                  gridTemplateColumns: `repeat(${signedUp.columns}, minmax(0, 1fr))`,
                  gridTemplateRows: `repeat(${rowCount(signedUp, signedUpRows)}, ${rowHeight}em)`,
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
              <p className="shrink-0" style={{ height: `${OTHER_SIGNUPS_LINE}em` }}>
                <span className="block text-[1.0625em] leading-[1.45] text-muted-foreground">
                  +{signup.other_signups} not in the main event
                </span>
              </p>
            )}
          </div>
        )}

        <div className="mt-auto flex shrink-0 flex-col gap-[0.875em]">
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
