'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Ban, Loader2, Lock, Pencil, Ruler } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/use-toast';
import { PlayerLink } from '@/components/player-link';
import { ZoneBadge, formatDistanceFt, zoneColorClass } from '@/components/zone-badge';
import { cn } from '@/lib/utils/utils';
import { isValidDistance, sharedDistanceLabel } from '@/lib/utils/event-setup';
import { formatPct } from '@/lib/utils/handicap-format';
import { eventZoneDistancesError, zoneDistanceWarnings } from '@/lib/services/handicap/validation';
import {
  ZONE_DISTANCE_WARN_FT,
  type DistancesLockedReason,
  type EvaluationSummary,
  type EvaluationSummaryEntry,
  type EventZoneDistances,
} from '@/lib/types/handicap';
import type { EventWithDetails } from '@/lib/types/event';
import type { EventPlayer } from '@/lib/types/player';

type EventHandicapView = EventZoneDistances & { summary: EvaluationSummary | null };

interface EventHandicapContextValue {
  event: EventWithDetails;
  view: EventHandicapView | null;
  load: () => Promise<void>;
  applySavedView: (view: EventHandicapView) => void;
  /** Re-fetch the event after a write changed its entries. */
  onEntriesChanged: () => void;
}

const EventHandicapContext = createContext<EventHandicapContextValue | null>(null);

/** Null outside an admin view of a handicap event; callers then render read-only badges. */
export function useEventHandicap(): EventHandicapContextValue | null {
  return useContext(EventHandicapContext);
}

async function sendJson(url: string, method: 'POST' | 'PUT' | 'PATCH', body: unknown): Promise<unknown> {
  const response = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data?.error || 'Request failed');
  return data;
}

function isBeforeBracket(event: EventWithDetails): boolean {
  return event.status === 'created' || event.status === 'pre-bracket';
}

/**
 * Loads an event's handicap setup once for the header, the roster and every entry
 * popover. Render it only for event admins of a handicap event.
 */
export function EventHandicapProvider({
  event,
  onEntriesChanged,
  children,
}: {
  event: EventWithDetails;
  onEntriesChanged: () => void;
  children: React.ReactNode;
}) {
  const [view, setView] = useState<EventHandicapView | null>(null);
  const latestLoad = useRef(0);

  const load = useCallback(async () => {
    const request = ++latestLoad.current;
    const response = await fetch(`/api/event/${event.id}/handicap`);
    if (!response.ok) return;
    const data = await response.json();
    if (request === latestLoad.current) setView(data);
  }, [event.id]);

  function applySavedView(saved: EventHandicapView) {
    // A refresh started when the popover opened can still be in flight.
    latestLoad.current++;
    setView(saved);
  }

  useEffect(() => {
    load();
  }, [load, event.status]);

  return (
    <EventHandicapContext.Provider value={{ event, view, load, applySavedView, onEntriesChanged }}>
      {children}
    </EventHandicapContext.Provider>
  );
}

const LOCKED_COPY: Record<DistancesLockedReason, string> = {
  handicaps_off: 'Fixed: this event does not use handicaps.',
  bracket_started: 'Fixed: bracket play has started.',
  frames: 'Fixed: frames have been recorded for this event.',
};

function ZoneDistancesForm({ onDone }: { onDone: () => void }) {
  const handicap = useEventHandicap();
  const view = handicap?.view;
  const [distances, setDistances] = useState<Record<number, string>>({});
  const [qualifying, setQualifying] = useState<string>();
  const [saving, setSaving] = useState(false);
  const { toast } = useToast();

  if (!handicap || !view) return null;

  const drafts = view.editable ? distances : {};
  const edited = view.zones.map((zone) => ({ zone: zone.zone, distance_ft: Number(drafts[zone.zone] ?? zone.distance_ft) }));
  const league = view.zones.flatMap((zone) =>
    zone.league_distance_ft !== null ? [{ zone: zone.zone, distance_ft: zone.league_distance_ft }] : []
  );
  const shared = view.qualification_distance_ft;
  const qualifyingChanged = view.qualification_editable && qualifying !== undefined && Number(qualifying) !== shared;
  const error = qualifyingChanged && !isValidDistance(Number(qualifying))
    ? 'Enter a qualifying distance from 0.01 to 999.99 ft, with up to 2 decimals'
    : eventZoneDistancesError(edited, league);
  const warnings = new Set(zoneDistanceWarnings(edited, league));
  const changed = qualifyingChanged || edited.some((zone, i) => zone.distance_ft !== view.zones[i].distance_ft);

  const save = async () => {
    setSaving(true);
    try {
      const data = (await sendJson(`/api/event/${handicap.event.id}/handicap`, 'PUT', {
        zones: edited,
        ...(qualifyingChanged && { qualification_distance_ft: Number(qualifying) }),
      })) as EventHandicapView;
      handicap.applySavedView(data);
      toast({ title: 'Saved', description: "Tonight's distances updated" });
      handicap.onEntriesChanged();
      onDone();
    } catch (saveError) {
      void handicap.load();
      toast({
        title: 'Error',
        description: saveError instanceof Error ? saveError.message : 'Failed to save distances',
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[15px] font-bold">Zone distances tonight</h3>
        {!view.editable && (
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
            <Lock className="size-3" aria-hidden="true" />
            Fixed
          </span>
        )}
      </div>
      {shared != null && (
        <div className="flex flex-col gap-1">
          <label className="flex items-center gap-1.5 text-sm">
            <span className="font-semibold whitespace-nowrap">Qualifying, everyone</span>
            <Input
              type="number"
              inputMode="decimal"
              step="0.01"
              className="h-9 w-24 tabular-nums"
              aria-label="Qualifying distance"
              disabled={!view.qualification_editable}
              value={view.qualification_editable ? qualifying ?? shared : shared}
              onChange={(e) => setQualifying(e.target.value)}
            />
            ft
            {!view.qualification_editable && <Lock className="size-3 shrink-0" aria-label="Fixed" />}
          </label>
          {view.editable && (
            <p className="text-xs text-muted-foreground">
              {view.qualification_editable
                ? 'Fixed after the first qualifying frame.'
                : 'Fixed because a qualifying frame has been scored.'}
            </p>
          )}
        </div>
      )}
      {view.zones.map((zone) => (
        <div key={zone.zone} className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <ZoneBadge zone={zone.zone} distanceFt={null} className="w-[4.5rem] justify-center" />
            <Input
              type="number"
              inputMode="decimal"
              step="0.5"
              className="h-9 w-20 tabular-nums"
              aria-label={`Zone ${zone.zone} distance tonight`}
              disabled={!view.editable}
              value={drafts[zone.zone] ?? zone.distance_ft}
              onChange={(e) => setDistances((current) => ({ ...current, [zone.zone]: e.target.value }))}
            />
            <span className="text-sm text-muted-foreground">
              ft
              {zone.league_distance_ft !== null && ` · league ${formatDistanceFt(zone.league_distance_ft)}`}
            </span>
          </div>
          {warnings.has(zone.zone) && (
            <span className="flex items-center gap-1 text-xs text-warning">
              <AlertTriangle className="size-3" aria-hidden="true" />
              More than {ZONE_DISTANCE_WARN_FT} ft from the league default
            </span>
          )}
        </div>
      ))}
      <p className="text-xs text-muted-foreground">
        {view.locked_reason
          ? LOCKED_COPY[view.locked_reason]
          : shared != null
            ? 'Zone distances apply in the bracket unless set by hand. Fixed when bracket play starts.'
            : 'Applies to everyone without a hand-set distance. Fixed once the first frame is recorded or bracket play starts.'}
      </p>
      {view.editable && error && <p className="text-sm text-destructive">{error}</p>}
      {view.editable && (
        <Button size="sm" className="self-start" onClick={save} disabled={saving || !changed || error !== null}>
          {saving && <Loader2 className="mr-2 size-4 animate-spin" />}
          Save distances
        </Button>
      )}
    </div>
  );
}

/** Opens tonight's distances from any trigger (the header tile, the roster's ladder chip). */
export function ZoneDistancesPopover({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const handicap = useEventHandicap();
  return (
    <Popover open={open} onOpenChange={(next) => {
      if (next) void handicap?.load();
      setOpen(next);
    }}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="start" className="w-80">
        <ZoneDistancesForm onDone={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  );
}

/** "Tonight Z1 21 · Z2 27 · Z3 33" chip above the roster; null until the setup loads. */
export function ZoneLadderChip({ className }: { className?: string }) {
  const handicap = useEventHandicap();
  const view = handicap?.view;
  if (!view || view.zones.length === 0) return null;
  return (
    <ZoneDistancesPopover>
      <button
        type="button"
        className={cn(
          'inline-flex h-10 items-center gap-1 rounded-lg border-[1.5px] border-input bg-control pr-2 pl-2.5 text-xs hover:border-foreground/40',
          className
        )}
        aria-label={`Tonight's zone distances: ${view.zones.map((zone) => `Zone ${zone.zone} ${formatDistanceFt(zone.distance_ft)} feet`).join(', ')}`}
      >
        <span className="mr-0.5 font-semibold text-muted-foreground">Tonight</span>
        {view.zones.map((zone) => (
          <span
            key={zone.zone}
            className={cn('rounded-md border px-1.5 py-0.5 font-bold tabular-nums', zoneColorClass(zone.zone))}
          >
            Z{zone.zone} {formatDistanceFt(zone.distance_ft)}
          </span>
        ))}
        {view.editable ? (
          <Pencil className="ml-1 size-3.5 text-muted-foreground" aria-hidden="true" />
        ) : (
          <Lock className="ml-1 size-3.5 text-muted-foreground" aria-hidden="true" />
        )}
      </button>
    </ZoneDistancesPopover>
  );
}

/** "21 / 27 / 33" for the header's Putt Distance tile; null until the setup loads. */
export function zoneLadderText(view: EventHandicapView | null | undefined): string | null {
  if (!view || view.zones.length === 0) return null;
  return view.zones.map((zone) => formatDistanceFt(zone.distance_ft)).join(' / ');
}

/** Move the player to another zone in the league and any remaining zone play tonight. */
function EntryZonePicker({ entry, busy, setBusy }: {
  entry: EventPlayer;
  busy: string | null;
  setBusy: (busy: 'zone' | null) => void;
}) {
  const { event, view, onEntriesChanged } = useEventHandicap()!;
  const [target, setTarget] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const { toast } = useToast();
  if (!view || view.zones.length === 0) return null;

  const name = entry.player.full_name;
  const tonight = event.status !== 'completed';
  const shared = isBeforeBracket(event) ? view.qualification_distance_ft : null;
  const qualifyingNote = shared != null ? `They still qualify from ${shared} ft.` : '';
  const targetDistance = view.zones.find((zone) => zone.zone === target)?.distance_ft;

  const move = async () => {
    if (target === null) return;
    setBusy('zone');
    try {
      const result = (await sendJson(`/api/event/${event.id}/entries/${entry.id}/zone`, 'POST', {
        zone: target,
        note: note.trim(),
      })) as { applied_tonight: boolean };
      toast({
        title: 'Zone changed',
        description: !result.applied_tonight
          ? `${name} is in Zone ${target} from their next event`
          : qualifyingNote
            ? `${name} moves to Zone ${target} for tonight’s bracket and future events. ${qualifyingNote}`
            : `${name} putts from Zone ${target} tonight and in future events`,
      });
      setTarget(null);
      setNote('');
      onEntriesChanged();
    } catch (moveError) {
      toast({
        title: 'Error',
        description: moveError instanceof Error ? moveError.message : 'Failed to change zone',
        variant: 'destructive',
      });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-1.5">
      <span id={`zone-${entry.id}`} className="font-semibold">Zone</span>
      <div role="radiogroup" aria-labelledby={`zone-${entry.id}`} className="flex flex-wrap gap-1.5">
        {view.zones.map((zone) => {
          const current = zone.zone === entry.zone;
          const selected = target === null ? current : zone.zone === target;
          return (
            <button
              key={zone.zone}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={`Zone ${zone.zone}, ${formatDistanceFt(zone.distance_ft)} feet${current ? ', current' : ''}`}
              disabled={busy !== null}
              onClick={() => setTarget(current ? null : zone.zone)}
              className={cn(
                'rounded-md border px-2 py-1 text-xs font-bold tabular-nums transition-opacity disabled:opacity-50',
                zoneColorClass(zone.zone),
                selected ? 'ring-2 ring-foreground ring-offset-1 ring-offset-popover' : 'opacity-60 hover:opacity-100'
              )}
            >
              Z{zone.zone} · {formatDistanceFt(zone.distance_ft)} ft
            </button>
          );
        })}
      </div>
      {target === null ? (
        <p className="text-xs text-muted-foreground">
          Changes their zone in the league
          {qualifyingNote
            ? ` and for tonight’s bracket. ${qualifyingNote}`
            : tonight ? ', and tonight from their next frame.' : ' from their next event.'}
        </p>
      ) : (
        <>
          <Textarea
            aria-label={`Why ${name} moves to Zone ${target}`}
            placeholder="Why the move (required, kept in their zone history)"
            className="min-h-14 text-sm md:text-sm"
            maxLength={1000}
            value={note}
            disabled={busy !== null}
            onChange={(e) => setNote(e.target.value)}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" disabled={busy !== null || !note.trim()} onClick={move}>
              {busy === 'zone' && <Loader2 className="mr-1 size-3.5 animate-spin" />}
              Move to Zone {target}
            </Button>
            <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => { setTarget(null); setNote(''); }}>
              Cancel
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            {!tonight
              ? 'Applies from their next event.'
              : qualifyingNote
                ? `Applies to tonight’s bracket and future events. ${qualifyingNote}`
                : `From ${targetDistance !== undefined ? `${formatDistanceFt(targetDistance)} ft` : `Zone ${target}`} on their next frame tonight and in future events. Frames already scored stay with their current zone.`}
          </p>
        </>
      )}
    </div>
  );
}

/** One entry's zone, distance tonight and "don't count". */
function EntryHandicapForm({ entry }: { entry: EventPlayer }) {
  const handicap = useEventHandicap()!;
  const { event, view, onEntriesChanged } = handicap;
  const [distance, setDistance] = useState(entry.putt_distance_ft !== undefined ? String(entry.putt_distance_ft) : '');
  const [note, setNote] = useState(entry.handicap_note ?? '');
  const [busy, setBusy] = useState<'zone' | 'distance' | 'exclude' | 'note' | null>(null);
  const { toast } = useToast();
  const name = entry.player.full_name;
  const excluded = entry.exclude_from_handicap ?? false;
  const zoneDistance = view?.zones.find((zone) => zone.zone === entry.zone)?.distance_ft;
  const distanceEditable = isBeforeBracket(event);
  const shared = view?.qualification_distance_ft ?? event.qualification_distance_ft;

  const patch = async (kind: 'distance' | 'exclude' | 'note', body: Record<string, unknown>) => {
    setBusy(kind);
    try {
      await sendJson(`/api/event/${event.id}/entries/${entry.id}/handicap`, 'PATCH', body);
      onEntriesChanged();
    } catch (patchError) {
      toast({
        title: 'Error',
        description: patchError instanceof Error ? patchError.message : 'Failed to update entry',
        variant: 'destructive',
      });
    } finally {
      setBusy(null);
    }
  };

  const distanceValue = Number(distance);
  const distanceChanged = distance !== '' && distanceValue > 0 && distanceValue !== entry.putt_distance_ft;

  return (
    <div className="flex flex-col gap-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <h3 className="truncate text-[15px] font-bold">{name}</h3>
        <ZoneBadge zone={entry.zone} distanceFt={entry.putt_distance_ft} size="sm" />
      </div>

      <EntryZonePicker entry={entry} busy={busy} setBusy={setBusy} />

      <div className="h-px bg-border" />

      <div className="flex flex-col gap-1.5">
        <label htmlFor={`distance-${entry.id}`} className="font-semibold">Custom distance tonight</label>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            id={`distance-${entry.id}`}
            type="number"
            inputMode="decimal"
            step="0.5"
            className="h-9 w-20 tabular-nums"
            disabled={!distanceEditable || busy !== null}
            value={distance}
            onChange={(e) => setDistance(e.target.value)}
          />
          <span className="text-muted-foreground">ft</span>
          {distanceEditable && (
            <Button
              size="sm"
              variant="outline"
              disabled={busy !== null || !distanceChanged}
              onClick={() => patch('distance', { putt_distance_ft: distanceValue })}
            >
              {busy === 'distance' && <Loader2 className="mr-1 size-3.5 animate-spin" />}
              Set
            </Button>
          )}
          {distanceEditable && entry.distance_override && (
            <Button
              size="sm"
              variant="ghost"
              disabled={busy !== null}
              onClick={() => patch('distance', { putt_distance_ft: null })}
            >
              Reset{zoneDistance !== undefined && ` to ${formatDistanceFt(zoneDistance)}`}
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          {!distanceEditable
            ? `Fixed for this event${entry.distance_override ? ' (set by hand)' : ''}.`
            : entry.distance_override
              ? 'Set by hand for this player.'
              : 'Only for a station off the zone ladder. Tonight only; keeps their zone.'}
          {distanceEditable && shared != null &&
            ` You can change it until bracket play starts. ${sharedDistanceLabel(shared)} in qualification.`}
        </p>
      </div>

      <div className="h-px bg-border" />

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          <label htmlFor={`exclude-${entry.id}`} className="font-semibold">Don&apos;t count this night</label>
          <Switch
            id={`exclude-${entry.id}`}
            checked={excluded}
            disabled={busy !== null}
            onCheckedChange={(checked) =>
              patch('exclude', checked ? { exclude_from_handicap: true } : { exclude_from_handicap: false, note: null })
            }
            className="data-[state=checked]:bg-success"
          />
        </div>
        {excluded ? (
          <>
            <Textarea
              aria-label={`Note about ${name}'s night, for organizers`}
              placeholder="Note for organizers (optional)"
              className="min-h-16 text-sm md:text-sm"
              maxLength={1000}
              value={note}
              disabled={busy !== null}
              onChange={(e) => setNote(e.target.value)}
            />
            <Button
              size="sm"
              variant="outline"
              className="self-start"
              disabled={busy !== null || note.trim() === (entry.handicap_note ?? '')}
              onClick={() => patch('note', { note: note.trim() || null })}
            >
              {busy === 'note' && <Loader2 className="mr-1 size-3.5 animate-spin" />}
              Save note
            </Button>
          </>
        ) : (
          <p className="text-xs text-muted-foreground">
            Leaves tonight out of their zone decision, for example an injury accommodation. It still shows in
            their career stats.
          </p>
        )}
      </div>

      <div className="h-px bg-border" />

      <Link href={`/admin/leagues/${event.league_id}?tab=handicaps`} className="text-[13px] text-info hover:underline">
        Zone history and stats in the league&apos;s Handicaps tab
      </Link>
    </div>
  );
}

/**
 * An entry's zone badge, with markers for a hand-set distance and "don't count". For
 * event admins it opens the entry's handicap controls.
 */
export function EntryZoneCell({ entry, compact = false }: { entry: EventPlayer; compact?: boolean }) {
  const handicap = useEventHandicap();
  if (entry.zone === null || entry.zone === undefined) {
    return handicap ? <span className="text-xs text-muted-foreground">No zone</span> : null;
  }

  const badge = <ZoneBadge zone={entry.zone} distanceFt={entry.putt_distance_ft} size="sm" />;
  const markers = (
    <>
      {entry.distance_override && (
        compact ? (
          <Ruler className="size-3.5 shrink-0 text-info" aria-label="Distance set by hand" />
        ) : (
          <span className="text-[11px] font-semibold whitespace-nowrap text-info">Set by hand</span>
        )
      )}
      {entry.exclude_from_handicap && (
        compact ? (
          <Ban className="size-3.5 shrink-0 text-warning" aria-label="Not counted toward handicap" />
        ) : (
          <span className="text-[11px] font-semibold whitespace-nowrap text-warning">Not counted</span>
        )
      )}
    </>
  );

  if (!handicap) {
    return <span className="inline-flex items-center gap-1.5">{badge}{markers}</span>;
  }

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="-mx-1 inline-flex shrink-0 items-center gap-1.5 rounded-md px-1 py-0.5 hover:bg-muted"
          aria-label={`Handicap for ${entry.player.full_name}: Zone ${entry.zone}, ${entry.putt_distance_ft ?? '?'} feet${entry.distance_override ? ', set by hand' : ''}${entry.exclude_from_handicap ? ', not counted' : ''}`}
        >
          {badge}
          {markers}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80">
        <EntryHandicapForm key={`${entry.zone}|${entry.putt_distance_ft}|${entry.handicap_note ?? ''}`} entry={entry} />
      </PopoverContent>
    </Popover>
  );
}

/** What completing the event did to handicaps, once it is completed. */
export function EventHandicapSummary() {
  const handicap = useEventHandicap();
  const summary = handicap?.view?.summary;
  if (!handicap || !summary) return null;
  return <EvaluationSummaryCard summary={summary} leagueId={handicap.event.league_id} />;
}

function SummaryList({ title, entries, render }: {
  title: string;
  entries: EvaluationSummaryEntry[];
  render: (entry: EvaluationSummaryEntry) => string;
}) {
  if (entries.length === 0) return null;
  return (
    <div className="space-y-1">
      <h4 className="text-sm font-semibold">{title}</h4>
      <ul className="space-y-0.5 text-sm">
        {entries.map((entry) => (
          <li key={entry.player_id}>
            <span className="font-medium">
              <PlayerLink playerNumber={entry.player_number}>{entry.player_name}</PlayerLink>
            </span>{' '}
            — {render(entry)}
          </li>
        ))}
      </ul>
    </div>
  );
}

const SKIP_LABELS: Record<string, string> = {
  period_changed: 'zone changed since this event started',
  excluded: "marked don't count",
};

export function EvaluationSummaryCard({ summary, leagueId }: { summary: EvaluationSummary; leagueId: string }) {
  const parts = [
    summary.moved_up.length > 0 && `${summary.moved_up.length} moved up`,
    summary.moved_down.length > 0 && `${summary.moved_down.length} moved closer`,
    summary.flagged.length > 0 && `${summary.flagged.length} flagged for review`,
    `${summary.unchanged} unchanged`,
    summary.skipped.length > 0 && `${summary.skipped.length} not evaluated`,
  ].filter(Boolean);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Handicap results</CardTitle>
        <CardDescription>{parts.join(' · ')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <SummaryList
          title="Moved up"
          entries={summary.moved_up}
          render={(entry) => `Zone ${entry.zone} → ${entry.new_zone ?? entry.zone + 1} (${formatPct(entry.make_pct)} over ${entry.putts_attempted} putts)`}
        />
        <SummaryList
          title="Moved closer"
          entries={summary.moved_down}
          render={(entry) => `Zone ${entry.zone} → ${entry.new_zone ?? entry.zone - 1} (${formatPct(entry.make_pct)} over ${entry.putts_attempted} putts)`}
        />
        <SummaryList
          title="Flagged for review"
          entries={summary.flagged}
          render={(entry) => `${formatPct(entry.make_pct)} over ${entry.putts_attempted} putts in Zone ${entry.zone}`}
        />
        {summary.flagged.length > 0 && (
          <Link href={`/admin/leagues/${leagueId}?tab=handicaps`} className="text-sm text-primary hover:underline">
            Review in the league&apos;s Handicaps tab
          </Link>
        )}
        <SummaryList
          title="Not evaluated"
          entries={summary.skipped}
          render={(entry) => SKIP_LABELS[entry.skip_reason ?? ''] ?? 'skipped'}
        />
      </CardContent>
    </Card>
  );
}
