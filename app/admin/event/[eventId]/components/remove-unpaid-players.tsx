'use client';

import { useRef, useState, type RefObject } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useToast } from '@/components/ui/use-toast';
import type { EventPlayer } from '@/lib/types/player';

const FAILED = 'Failed to remove players. Please try again.';
const UNCONFIRMED = 'The players may have been removed. Close this to see the current list.';

const countPlayers = (count: number) => `${count} ${count === 1 ? 'player' : 'players'}`;

type RemovalResult =
  | { removedIds: string[] }
  /** `stale`: the server refused or its answer was unreadable, so this page is probably out of date. */
  | { error: string; stale: boolean };

function removalToast(removed: number, listed: number) {
  if (removed === listed) return { title: `${countPlayers(removed)} removed` };
  if (removed === 0) {
    return { title: 'No players removed', description: 'They were marked paid or removed on another device.' };
  }
  return {
    title: `${removed} of ${countPlayers(listed)} removed`,
    description: 'The rest were marked paid or removed on another device.',
  };
}

async function deleteUnpaid(eventId: string, eventPlayerIds: string[]): Promise<RemovalResult> {
  let response: Response;
  try {
    response = await fetch(`/api/event/${eventId}/players`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventPlayerIds }),
    });
  } catch (error) {
    console.error('Failed to remove unpaid players:', error);
    return { error: FAILED, stale: false };
  }

  const body = await response.json().catch(() => null);
  if (!response.ok) {
    return { error: body?.error || FAILED, stale: response.status >= 400 && response.status < 500 };
  }
  const removedIds = body?.data?.removedIds;
  return Array.isArray(removedIds) ? { removedIds } : { error: UNCONFIRMED, stale: true };
}

/** Button and confirmation that take every unpaid player off the event at once. */
export function RemoveUnpaidPlayers({
  eventId,
  unpaid,
  deletesFrames,
  disabled,
  onRemoved,
  onStale,
  fallbackFocusRef,
}: {
  eventId: string;
  unpaid: EventPlayer[];
  deletesFrames: boolean;
  disabled: boolean;
  onRemoved: (eventPlayerIds: string[]) => void;
  /** The server kept some of the listed players or refused, so the caller's event is out of date. */
  onStale?: () => void;
  /** Takes focus when the dialog closes and the button is gone or about to go. */
  fallbackFocusRef: RefObject<HTMLElement | null>;
}) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  // Snapshot from when the dialog opened: a roster change must not add somebody the admin never saw.
  const [listed, setListed] = useState<EventPlayer[]>([]);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const staleRef = useRef(false);

  const openDialog = () => {
    setListed([...unpaid].sort((a, b) => a.player.full_name.localeCompare(b.player.full_name)));
    setError(null);
    staleRef.current = false;
    setOpen(true);
  };

  const close = () => {
    setOpen(false);
    if (staleRef.current) onStale?.();
  };

  const remove = async () => {
    setRemoving(true);
    setError(null);
    const result = await deleteUnpaid(eventId, listed.map((player) => player.id));
    setRemoving(false);
    if ('error' in result) {
      setError(result.error);
      if (result.stale) staleRef.current = true;
      return;
    }

    const { removedIds } = result;
    if (removedIds.length < listed.length) staleRef.current = true;
    onRemoved(removedIds);
    toast(removalToast(removedIds.length, listed.length));
    close();
  };

  return (
    <>
      {unpaid.length > 0 && (
        <Button
          ref={buttonRef}
          variant="outline"
          className="text-destructive hover:text-destructive"
          onClick={openDialog}
          disabled={disabled}
        >
          Remove unpaid ({unpaid.length})
        </Button>
      )}
      <Dialog open={open} onOpenChange={(next) => { if (!next && !removing) close(); }}>
        <DialogContent
          className="flex flex-col sm:max-w-[500px]"
          showCloseButton={!removing}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            // A stale roster is being refreshed, which can remove the button after it got focus.
            const target = staleRef.current ? null : buttonRef.current;
            (target ?? fallbackFocusRef.current)?.focus();
          }}
        >
          <DialogHeader className="pr-6 text-left">
            <DialogTitle className="text-[22px] leading-tight">
              Remove {listed.length} unpaid {listed.length === 1 ? 'player' : 'players'}?
            </DialogTitle>
            <DialogDescription>
              They come off this event only and can be added again before the bracket starts. Cash,
              electronic and waived players stay.
              {deletesFrames && ' Qualification frames of the removed players are deleted too.'}
            </DialogDescription>
          </DialogHeader>
          <ul
            aria-label="Players to remove"
            tabIndex={0}
            className="min-h-24 max-h-64 divide-y overflow-y-auto overscroll-contain rounded-lg border text-sm"
          >
            {listed.map(({ id, player }) => (
              <li key={id} className="flex justify-between gap-3 px-3.5 py-3">
                <span className="min-w-0 break-words font-semibold">{player.full_name}</span>
                <span className="text-muted-foreground">
                  {player.player_number ? `#${player.player_number}` : 'N/A'}
                </span>
              </li>
            ))}
          </ul>
          {error && <p role="alert" className="text-sm font-semibold text-destructive">{error}</p>}
          <DialogFooter>
            <Button variant="outline" onClick={close} disabled={removing}>Cancel</Button>
            <Button variant="destructive" onClick={remove} disabled={removing}>
              {removing && <Loader2 className="animate-spin" />}
              Remove {countPlayers(listed.length)}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
