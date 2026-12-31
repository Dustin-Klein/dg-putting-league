'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, ArrowRight, Loader2, Undo2, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/components/ui/use-toast';
import { HelpLink } from '@/components/guide/help-link';
import { BRACKET_FORMATS, type BracketFormat } from '@/lib/brackets/format';
import { BRACKET_FORMAT_LABELS } from '@/lib/utils/bracket-format';
import type { LaneWithMatch } from '@/lib/types/bracket';
import type {
  EventStatus,
  EventWithDetails,
  SecondChancePlayer,
  SecondChanceRoster,
  SecondChanceSummary,
} from '@/lib/types/event';

const STATUS_LABELS: Record<EventStatus, string> = {
  created: 'Created',
  'pre-bracket': 'Taking entries',
  bracket: 'Bracket play',
  completed: 'Completed',
};

function generateAccessCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

async function readJson<T>(response: Response): Promise<T> {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((data as { error?: string })?.error || 'Request failed');
  return data as T;
}

function CreateSecondChanceDialog({
  event,
  zonesAvailable,
  open,
  onOpenChange,
}: {
  event: EventWithDetails;
  zonesAvailable: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const router = useRouter();
  const [accessCode, setAccessCode] = useState(generateAccessCode);
  const [format, setFormat] = useState<BracketFormat>('single_elimination');
  const [extraMatch, setExtraMatch] = useState(false);
  const [entryFee, setEntryFee] = useState('');
  const [zones, setZones] = useState(event.handicap_enabled === true && zonesAvailable);
  const [distance, setDistance] = useState(String(event.putt_distance_ft));
  const [lanes, setLanes] = useState<LaneWithMatch[] | null>(null);
  const [laneIds, setLaneIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    fetch(`/api/event/${event.id}/lanes`)
      .then((response) => readJson<LaneWithMatch[]>(response))
      .then((data) => { if (!cancelled) setLanes(data); })
      .catch(() => { if (!cancelled) setLanes([]); });
    return () => { cancelled = true; };
  }, [open, event.id]);

  const toggleLane = (laneId: string) =>
    setLaneIds((current) => current.includes(laneId) ? current.filter((id) => id !== laneId) : [...current, laneId]);
  const busyPicked = lanes?.filter((lane) => laneIds.includes(lane.id) && lane.status === 'occupied') ?? [];

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      const created = await readJson<{ id: string }>(await fetch(`/api/event/${event.id}/second-chance`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          access_code: accessCode,
          lane_ids: laneIds,
          handicap_enabled: zones,
          ...(zones ? {} : { putt_distance_ft: Number(distance) }),
          bracket_format: format,
          double_grand_final: format === 'double_elimination' && extraMatch,
          third_place_match: format === 'single_elimination' && extraMatch,
          entry_fee_per_player: entryFee === '' ? null : Number(entryFee),
        }),
      }));
      onOpenChange(false);
      router.push(`/admin/event/${created.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create the second chance');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>Create second chance</DialogTitle>
          <DialogDescription>
            A singles bracket for players knocked out of this event. It starts empty: add knocked-out
            players one at a time until its bracket starts. It plays on lanes it borrows from this event.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <div className="grid gap-1.5">
            <Label htmlFor="sc-format">Bracket format</Label>
            <Select
              value={format}
              onValueChange={(value) => {
                setFormat(value as BracketFormat);
                setExtraMatch(value === 'double_elimination');
              }}
              disabled={saving}
            >
              <SelectTrigger id="sc-format" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                {BRACKET_FORMATS.map((option) => (
                  <SelectItem key={option} value={option}>{BRACKET_FORMAT_LABELS[option]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-xl bg-muted px-3.5 py-3">
            <div className="flex flex-col gap-0.5">
              <Label htmlFor="sc-extra">{format === 'single_elimination' ? 'Third-place match' : 'Grand final reset'}</Label>
              <span className="text-xs text-muted-foreground">
                {format === 'single_elimination'
                  ? 'Semifinal losers play for 3rd'
                  : 'WB champion must lose twice in the grand final'}
              </span>
            </div>
            <Switch id="sc-extra" checked={extraMatch} onCheckedChange={setExtraMatch} disabled={saving} />
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="sc-distance-mode">Putting distance</Label>
            <div className="flex gap-2">
              <Select
                value={zones ? 'zones' : 'fixed'}
                onValueChange={(value) => setZones(value === 'zones')}
                disabled={saving || !zonesAvailable}
              >
                <SelectTrigger id="sc-distance-mode" className="flex-1"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {zonesAvailable && <SelectItem value="zones">Zones (handicap distances)</SelectItem>}
                  <SelectItem value="fixed">One distance for everyone</SelectItem>
                </SelectContent>
              </Select>
              {!zones && (
                <div className="flex items-center gap-1.5">
                  <Input
                    id="sc-distance"
                    type="number"
                    min={1}
                    step="0.5"
                    value={distance}
                    onChange={(e) => setDistance(e.target.value)}
                    disabled={saving}
                    aria-label="Distance in feet"
                    className="w-20"
                  />
                  <span className="text-sm text-muted-foreground">ft</span>
                </div>
              )}
            </div>
            <span className="text-xs text-muted-foreground">
              {zones
                ? event.handicap_enabled ? 'Same zone distances as tonight\'s main event.' : 'Zone distances from the league ladder.'
                : event.handicap_enabled ? 'Everyone putts from the same distance, whatever their zone.' : 'Same as the main event unless you change it.'}
            </span>
          </div>

          <div className="grid gap-1.5">
            <Label id="sc-lanes-label">Lanes</Label>
            {lanes === null ? (
              <span className="text-sm text-muted-foreground">Loading lanes…</span>
            ) : lanes.length === 0 ? (
              <span className="text-sm text-muted-foreground">This event has no lanes to lend.</span>
            ) : (
              <div role="group" aria-labelledby="sc-lanes-label" className="flex flex-wrap gap-2">
                {lanes.map((lane) => {
                  const picked = laneIds.includes(lane.id);
                  const unavailable = lane.status === 'maintenance' || lane.maintenance_pending;
                  return (
                    <Button
                      key={lane.id}
                      type="button"
                      size="sm"
                      variant={picked ? 'default' : 'outline'}
                      aria-pressed={picked}
                      onClick={() => toggleLane(lane.id)}
                      disabled={saving || unavailable}
                      title={unavailable ? 'In maintenance' : lane.status === 'occupied' ? 'In use: moves once its match is done' : undefined}
                    >
                      {lane.label}
                      {lane.status === 'occupied' && <span className="text-xs opacity-75">· in use</span>}
                    </Button>
                  );
                })}
              </div>
            )}
            <span className="text-xs text-muted-foreground">
              {busyPicked.length > 0
                ? `${busyPicked.map((lane) => lane.label).join(', ')} ${busyPicked.length === 1 ? 'finishes its' : 'finish their'} current match first, then ${busyPicked.length === 1 ? 'moves' : 'move'} over. No new main-event match goes there.`
                : 'You can lend or return lanes later from either event\'s lanes.'}
            </span>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="sc-fee">Entry fee (optional)</Label>
            <Input
              id="sc-fee"
              type="number"
              min={0}
              step="0.01"
              value={entryFee}
              onChange={(e) => setEntryFee(e.target.value)}
              disabled={saving}
            />
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="sc-code">Access code</Label>
            <div className="flex gap-2">
              <Input
                id="sc-code"
                value={accessCode}
                onChange={(e) => setAccessCode(e.target.value)}
                disabled={saving}
                className="font-mono"
              />
              <Button type="button" variant="outline" onClick={() => setAccessCode(generateAccessCode())} disabled={saving}>
                Generate
              </Button>
            </div>
            <span className="text-xs text-muted-foreground">Scorers use this code, not the main event&apos;s.</span>
          </div>

          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
          <Button onClick={submit} disabled={saving || accessCode.trim().length < 6 || (!zones && !(Number(distance) > 0))}>
            {saving && <Loader2 className="size-4 animate-spin" />}
            Create second chance
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** On a main event in bracket play or completed: create its second chance, or open it. */
export function SecondChancePanel({ event }: { event: EventWithDetails }) {
  const [summary, setSummary] = useState<SecondChanceSummary | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/event/${event.id}/second-chance`)
      .then((response) => readJson<SecondChanceSummary>(response))
      .then((data) => { if (!cancelled) setSummary(data); })
      .catch(() => { if (!cancelled) setSummary(null); });
    return () => { cancelled = true; };
  }, [event.id, event.status]);

  if (!summary || (!summary.child && !summary.can_create)) return null;

  const knockedOut = `${summary.eliminated_count} player${summary.eliminated_count === 1 ? '' : 's'}`;
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-4 space-y-0">
        <div className="space-y-1">
          <CardTitle>Second chance</CardTitle>
          <CardDescription>
            {summary.child
              ? `${STATUS_LABELS[summary.child.status]} · ${knockedOut} ${event.status === 'completed' ? 'eligible' : 'knocked out so far'}`
              : `${knockedOut} ${event.status === 'completed' ? 'eligible' : 'knocked out so far'}. Add them one at a time until its bracket starts.`}
          </CardDescription>
          <HelpLink to="second-chance">How does second chance work?</HelpLink>
        </div>
        {summary.child ? (
          <Button asChild variant="outline">
            <Link href={`/admin/event/${summary.child.id}`}>
              Open second chance
              <ArrowRight className="size-4" />
            </Link>
          </Button>
        ) : (
          <Button onClick={() => setDialogOpen(true)}>Create second chance</Button>
        )}
      </CardHeader>
      {summary.can_create && (
        <CreateSecondChanceDialog
          event={event}
          zonesAvailable={summary.zones_available}
          open={dialogOpen}
          onOpenChange={setDialogOpen}
        />
      )}
    </Card>
  );
}

export const ROSTER_POLL_MS = 15_000;

/** On a second-chance event: link back to the main event, and add players as they are knocked out. */
export function SecondChanceRosterPanel({
  event,
  onPlayersAdded,
}: {
  event: EventWithDetails;
  onPlayersAdded: () => void;
}) {
  const { toast } = useToast();
  const [roster, setRoster] = useState<SecondChanceRoster | null>(null);
  const [busy, setBusy] = useState<{ playerId: string; action: 'add' | 'putBack' } | null>(null);
  const isChanging = useRef(false);
  // Requests are numbered: one older than what is shown is dropped, so a slow read can't undo a change made after it.
  const issued = useRef(0);
  const shown = useRef(0);

  const load = useCallback(async ({ background = false } = {}) => {
    const request = ++issued.current;
    let next: SecondChanceRoster | null = null;
    try {
      next = await readJson<SecondChanceRoster>(await fetch(`/api/event/${event.id}/second-chance/roster`));
    } catch {
      if (background) return;
    }
    if (request < shown.current) return;
    shown.current = request;
    setRoster(next);
  }, [event.id]);

  /** Drops the reads still open. */
  const show = (next: SecondChanceRoster) => {
    shown.current = ++issued.current;
    setRoster(next);
  };
  const startChange = (change: NonNullable<typeof busy>) => {
    isChanging.current = true;
    shown.current = ++issued.current;
    setBusy(change);
  };
  const endChange = () => {
    isChanging.current = false;
    setBusy(null);
  };

  useEffect(() => {
    load();
  }, [load, event.status, event.players.length]);

  // Players are also marked not interested from the TV view, which changes nothing in `event`.
  const isSignupOpen = event.parent_event_id !== null
    && (event.status === 'created' || event.status === 'pre-bracket')
    && roster?.can_sync !== false;
  useEffect(() => {
    if (!isSignupOpen) return;
    const poll = () => {
      if (document.visibilityState === 'visible' && !isChanging.current) load({ background: true });
    };
    const timer = setInterval(poll, ROSTER_POLL_MS);
    document.addEventListener('visibilitychange', poll);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', poll);
    };
  }, [isSignupOpen, load]);

  const add = async (player: SecondChancePlayer) => {
    startChange({ playerId: player.player_id, action: 'add' });
    try {
      const next = await readJson<SecondChanceRoster & { added: number }>(
        await fetch(`/api/event/${event.id}/second-chance/roster`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ player_id: player.player_id }),
        })
      );
      show(next);
      toast({ title: `Added ${player.full_name}` });
      onPlayersAdded();
    } catch (err) {
      toast({ title: 'Error', description: err instanceof Error ? err.message : 'Failed to add player' });
      await load();
    } finally {
      endChange();
    }
  };

  const putBack = async (player: SecondChancePlayer) => {
    startChange({ playerId: player.player_id, action: 'putBack' });
    try {
      const next = await readJson<SecondChanceRoster>(
        await fetch(`/api/event/${event.id}/second-chance/declines/${player.player_id}`, { method: 'DELETE' })
      );
      show(next);
      // They may have been entered, or their knockout reset, since this roster loaded.
      const isPending = next.pending.some(({ player_id }) => player_id === player.player_id);
      toast({
        title: isPending
          ? `Put ${player.full_name} back on the knocked-out list`
          : `${player.full_name} is no longer marked not interested`,
      });
    } catch (err) {
      toast({ title: 'Error', description: err instanceof Error ? err.message : 'Failed to put player back' });
      await load();
    } finally {
      endChange();
    }
  };

  const addButton = (player: SecondChancePlayer) => (
    <Button
      size="sm"
      variant="outline"
      className="max-w-full min-w-0 shrink"
      onClick={() => add(player)}
      disabled={busy !== null}
      aria-label={`Add ${player.full_name}`}
    >
      {busy?.action === 'add' && busy.playerId === player.player_id
        ? <Loader2 className="size-4 animate-spin" />
        : <UserPlus className="size-4" />}
      <span className="truncate">{player.full_name}</span>
    </Button>
  );

  if (!event.parent_event_id) return null;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-4 space-y-0">
        <div className="space-y-1">
          <CardTitle>Second chance</CardTitle>
          <CardDescription>
            For players knocked out of the{' '}
            <Link href={`/admin/event/${event.parent_event_id}`} className="text-info underline-offset-4 hover:underline">
              main event
            </Link>
            {roster?.parent_status === 'bracket' ? ', which is still in bracket play.' : '.'}
          </CardDescription>
          <HelpLink to="second-chance#add-second-chance-players">How do I add players?</HelpLink>
        </div>
      </CardHeader>
      {roster?.can_sync && (
        <CardContent className="space-y-3 text-sm">
          {roster.pending.length === 0 ? (
            <p className="text-muted-foreground">No knocked-out players waiting to be added.</p>
          ) : (
            <div className="space-y-2">
              <p className="text-muted-foreground">Knocked out, not entered yet:</p>
              <ul className="flex flex-wrap gap-2" aria-label="Knocked-out players">
                {roster.pending.map((player) => (
                  <li key={player.player_id} className="max-w-full">
                    {addButton(player)}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {roster.declined.length > 0 && (
            <div className="space-y-2">
              <p className="text-muted-foreground">Not interested:</p>
              <ul className="flex flex-wrap gap-x-4 gap-y-2" aria-label="Players not interested">
                {roster.declined.map((player) => (
                  <li key={player.player_id} className="flex max-w-full items-center gap-1">
                    {addButton(player)}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => putBack(player)}
                      disabled={busy !== null}
                      aria-label={`Put back ${player.full_name}`}
                    >
                      {busy?.action === 'putBack' && busy.playerId === player.player_id
                        ? <Loader2 className="size-4 animate-spin" />
                        : <Undo2 className="size-4" />}
                      Put back
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {roster.not_eliminated.length > 0 && (
            <p className="flex items-start gap-2 text-warning">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span>
                Entered but still alive in the main event: {roster.not_eliminated.map((player) => player.full_name).join(', ')}.
                Remove them below if they shouldn&apos;t play.
              </span>
            </p>
          )}
        </CardContent>
      )}
    </Card>
  );
}
