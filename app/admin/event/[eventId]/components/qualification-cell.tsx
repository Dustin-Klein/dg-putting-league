'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, Pencil, Trophy } from 'lucide-react';
import { PuttButtonGroup } from '@/app/score/components/scoring-wizard/putt-score-row';
import { calculatePoints } from '@/app/score/components/scoring-wizard/scoring-utils';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Progress } from '@/components/ui/progress';
import { useToast } from '@/components/ui/use-toast';
import type { EventPlayer } from '@/lib/types/player';
import type { EntryQualification } from '@/lib/types/qualification';

export interface QualificationStatus {
  event_player_id: string;
  frames_completed: number;
  total_frames_required: number;
  total_points: number;
  is_complete: boolean;
}

const LOAD_FAILED = 'Couldn’t load the scores. Close this and try again.';
const UNCONFIRMED = 'Couldn’t confirm the save. Try again.';

async function readError(response: Response, fallback: string): Promise<string> {
  const body = await response.json().catch(() => null);
  return body?.error || fallback;
}

const points = (count: number) => `${count} ${count === 1 ? 'point' : 'points'}`;

function ScoreEditor({ url, name, saving, setSaving, onAttempted, onClose }: {
  url: string;
  name: string;
  saving: boolean;
  setSaving: (saving: boolean) => void;
  /** Called after every save, even a failed one: it may have been stored before its response was lost. */
  onAttempted: () => void;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [data, setData] = useState<EntryQualification | null>(null);
  /** Putts picked here and not saved yet, by frame number. */
  const [picked, setPicked] = useState<Record<number, number>>({});
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await fetch(url, { signal });
      if (!response.ok) {
        const message = await readError(response, LOAD_FAILED);
        if (!signal?.aborted) setError(message);
        return;
      }
      const loaded: EntryQualification = await response.json();
      if (!signal?.aborted) setData(loaded);
    } catch (loadError) {
      if (signal?.aborted) return;
      console.error('Failed to load qualification score:', loadError);
      setError(LOAD_FAILED);
    }
  }, [url]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const saved = new Map(data?.frames.map((frame) => [frame.frame_number, frame]));
  const changes = Object.entries(picked)
    .map(([frame, putts]) => ({
      frame_number: Number(frame),
      putts_made: putts,
      expected_putts_made: saved.get(Number(frame))?.putts_made ?? null,
    }))
    .filter((change) => change.expected_putts_made !== change.putts_made);
  const savedTotal = data?.frames.reduce((sum, frame) => sum + frame.points_earned, 0) ?? 0;
  const newTotal = changes.reduce((sum, change) => (
    sum
    + calculatePoints(change.putts_made, data?.bonus_point_enabled ?? false)
    - (saved.get(change.frame_number)?.points_earned ?? 0)
  ), savedTotal);
  const framesDone = saved.size + changes.filter((change) => !saved.has(change.frame_number)).length;

  const clearPick = (frame: number) => setPicked((current) => {
    const next = { ...current };
    delete next[frame];
    return next;
  });

  const save = async () => {
    if (!data) return;
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(url, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ frames: changes, qualification_distance_ft: data.qualification_distance_ft }),
      });
      if (response.ok) {
        const result: EntryQualification = await response.json();
        const total = result.frames.reduce((sum, frame) => sum + frame.points_earned, 0);
        toast({ title: 'Qualification score saved', description: `${name}: ${points(total)}` });
        onClose();
        return;
      }
      setError(await readError(response, UNCONFIRMED));
      if (response.status === 409) {
        setPicked({});
        setData(null);
        await load();
      }
    } catch (saveError) {
      console.error('Failed to save qualification score:', saveError);
      setError(UNCONFIRMED);
    } finally {
      setSaving(false);
      onAttempted();
    }
  };

  return (
    <>
      <DialogHeader className="pr-6 text-left">
        <DialogTitle>Edit qualification score</DialogTitle>
        <DialogDescription>
          {name}{data && ` · ${data.frame_count} frames from ${data.putt_distance_ft} ft`}
        </DialogDescription>
      </DialogHeader>
      {data && (
        <>
          <div className="flex flex-col gap-2">
            {Array.from({ length: data.frame_count }, (_, index) => index + 1).map((frame) => (
              <div key={frame} className="flex items-center gap-3">
                <span className="w-16 shrink-0 text-sm font-semibold">Frame {frame}</span>
                <PuttButtonGroup
                  label={`Putts made, frame ${frame}`}
                  score={picked[frame] ?? saved.get(frame)?.putts_made ?? null}
                  bonusPointEnabled={data.bonus_point_enabled}
                  bonusLabel="+1"
                  disabled={saving}
                  onChange={(putts) => setPicked((current) => ({ ...current, [frame]: putts }))}
                  onClear={saved.has(frame) ? undefined : () => clearPick(frame)}
                  className="min-w-0 flex-1"
                  buttonClassName="h-11 text-2xl"
                />
              </div>
            ))}
          </div>
          <div className="flex items-baseline justify-between gap-3 border-t pt-3" aria-live="polite">
            <span className="text-sm text-muted-foreground">{framesDone} of {data.frame_count} frames</span>
            <span className="text-sm">
              {newTotal !== savedTotal && <span className="mr-2 text-muted-foreground">was {savedTotal}</span>}
              New total <span className="ml-1 font-score text-2xl font-bold tabular-nums">{newTotal}</span>
            </span>
          </div>
        </>
      )}
      {!data && (!error || saving) && (
        <div role="status" className="flex justify-center py-8">
          <Loader2 className="size-5 animate-spin text-muted-foreground" aria-hidden="true" />
          <span className="sr-only">Loading scores</span>
        </div>
      )}
      {error && <p role="alert" className="text-sm font-semibold text-destructive">{error}</p>}
      <DialogFooter>
        <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
        <Button onClick={save} disabled={saving || changes.length === 0}>
          {saving && <Loader2 className="animate-spin" />}
          Save score
        </Button>
      </DialogFooter>
    </>
  );
}

/** A player's qualification progress; for admins it opens the dialog that corrects it. */
export function QualificationCell({ eventId, entry, status, editable, disabled, onSaved }: {
  eventId: string;
  entry: EventPlayer;
  /** Undefined before the event's qualification round exists. */
  status: QualificationStatus | undefined;
  editable: boolean;
  disabled: boolean;
  /** Scores may have changed; reload whatever shows them. */
  onSaved: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  if (entry.payment_type === null) {
    return <span className="text-muted-foreground text-xs">Pay to qualify</span>;
  }

  const progress = status ? (
    <span className="flex items-center gap-2">
      {status.is_complete && <Trophy className="h-4 w-4 text-gold" />}
      <span className="flex min-w-[80px] flex-col gap-1">
        <span className="flex items-center justify-between text-xs">
          <span>{status.frames_completed}/{status.total_frames_required}</span>
          <span className="font-score tabular-nums font-medium">{status.total_points}pts</span>
        </span>
        <Progress
          value={status.total_frames_required > 0 ? (status.frames_completed / status.total_frames_required) * 100 : 0}
          className="h-1.5"
        />
      </span>
    </span>
  ) : (
    <span className="text-muted-foreground text-sm">-</span>
  );
  if (!editable) return progress;

  const name = entry.player.full_name;
  const summary = status
    ? `: ${status.frames_completed} of ${status.total_frames_required} frames, ${points(status.total_points)}`
    : '';
  return (
    <>
      <button
        type="button"
        aria-label={`Edit qualification score for ${name}${summary}`}
        onClick={() => setOpen(true)}
        disabled={disabled}
        className="-mx-2 inline-flex min-h-11 items-center gap-2 rounded-md px-2 text-left hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-hidden disabled:opacity-50"
      >
        {progress}
        <Pencil className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      </button>
      <Dialog open={open} onOpenChange={(next) => { if (!saving) setOpen(next); }}>
        <DialogContent className="sm:max-w-md" showCloseButton={!saving}>
          <ScoreEditor
            url={`/api/event/${eventId}/entries/${entry.id}/qualification`}
            name={name}
            saving={saving}
            setSaving={setSaving}
            onAttempted={onSaved}
            onClose={() => setOpen(false)}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}
