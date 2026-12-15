'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Loader2, Search } from 'lucide-react';
import type { SiteAdminCorrection, SiteAdminPlayer } from '@/lib/types/site-admin';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/components/ui/use-toast';
import { cn } from '@/lib/utils/utils';
import {
  CORRECTION_REASONS,
  SELECT_CLASS,
  SiteAdminApiError,
  correctionValues,
  errorMessage,
  siteAdminFetch,
} from './site-admin-api';

interface SearchResult {
  id: string;
  full_name: string;
  player_number: number;
}

type SearchState =
  | { status: 'idle' }
  | { status: 'loading'; query: string }
  | { status: 'done'; query: string; results: SearchResult[] }
  | { status: 'error'; query: string };

interface Draft {
  full_name: string;
  nickname: string;
  reason: SiteAdminCorrection['reason'] | '';
}

export function PlayerCorrection({
  onChanged,
  onAccessFailure,
}: {
  onChanged: () => void;
  onAccessFailure: (error: unknown) => Promise<boolean>;
}) {
  const { toast } = useToast();
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState<SearchState>({ status: 'idle' });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [player, setPlayer] = useState<SiteAdminPlayer | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>({ full_name: '', nickname: '', reason: '' });
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Authoritative names from site admin reads/writes; public search results can be cached and stale.
  const [knownNames, setKnownNames] = useState<Record<string, string>>({});
  const savingRef = useRef(false);
  // Bumped by every load and save so only the latest response updates the editor.
  const playerSeq = useRef(0);

  const showRecord = (record: SiteAdminPlayer) => {
    setPlayer(record);
    setDraft({ full_name: record.full_name, nickname: record.nickname ?? '', reason: '' });
    setKnownNames((names) =>
      names[record.id] === record.full_name ? names : { ...names, [record.id]: record.full_name }
    );
  };

  const trimmedQuery = query.trim();

  useEffect(() => {
    if (!trimmedQuery) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setSearch({ status: 'loading', query: trimmedQuery });
      fetch(`/api/players/search?query=${encodeURIComponent(trimmedQuery)}`, {
        cache: 'no-store',
        signal: controller.signal,
      })
        .then(async (response) => {
          if (!response.ok) throw new Error('search failed');
          const data = (await response.json()) as { results?: SearchResult[] };
          setSearch({ status: 'done', query: trimmedQuery, results: data.results ?? [] });
        })
        .catch(() => {
          if (!controller.signal.aborted) setSearch({ status: 'error', query: trimmedQuery });
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [trimmedQuery]);

  // Only show results for the text currently in the box.
  const current = search.status !== 'idle' && search.query === trimmedQuery && trimmedQuery ? search : null;

  const loadPlayer = async (playerId: string) => {
    const seq = ++playerSeq.current;
    setSelectedId(playerId);
    setPlayer(null);
    setLoadError(null);
    setFormError(null);
    try {
      const record = await siteAdminFetch<SiteAdminPlayer>(
        `/api/site-admin/players?playerId=${encodeURIComponent(playerId)}`
      );
      if (seq !== playerSeq.current) return;
      showRecord(record);
    } catch (error) {
      if (seq !== playerSeq.current) return;
      if (await onAccessFailure(error)) return;
      setLoadError(errorMessage(error));
    }
  };

  const next = player ? correctionValues(player, draft) : null;
  const fullNameError = next?.fullNameError ?? null;
  const nicknameError = next?.nicknameError ?? null;
  const changed = next !== null && (next.fullNameChanged || next.nicknameChanged);
  const dirty = player !== null && (draft.full_name !== player.full_name || draft.nickname !== (player.nickname ?? ''));
  const canSave = changed && !fullNameError && !nicknameError && draft.reason !== '' && !saving;

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!player || !next || !canSave || savingRef.current || draft.reason === '') return;
    savingRef.current = true;
    setSaving(true);
    setFormError(null);
    const target = player;
    const seq = ++playerSeq.current;
    try {
      const updated = await siteAdminFetch<SiteAdminPlayer>('/api/site-admin/players', {
        method: 'PATCH',
        json: {
          playerId: target.id,
          expected: { full_name: target.full_name, nickname: target.nickname },
          full_name: next.full_name,
          nickname: next.nickname,
          reason: draft.reason,
        } satisfies SiteAdminCorrection,
      });
      if (seq === playerSeq.current) showRecord(updated);
      toast({ title: 'Player updated', description: `#${updated.player_number} ${updated.full_name}` });
      onChanged();
    } catch (error) {
      if (await onAccessFailure(error)) return;
      if (seq !== playerSeq.current) return;
      if (error instanceof SiteAdminApiError && error.status === 409) {
        await loadPlayer(target.id);
        // A newer selection superseded the reload; don't attach this notice to it.
        if (playerSeq.current !== seq + 1) return;
        setFormError('This player changed since you opened it. The current record is loaded. Review it and save again.');
      } else {
        setFormError(errorMessage(error));
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <section aria-labelledby="player-correction-title" className="flex flex-col gap-4 rounded-2xl border bg-card p-5">
      <div className="flex flex-col gap-1">
        <h2 id="player-correction-title" className="text-lg font-bold">
          Correct a player name
        </h2>
        <p className="text-sm text-muted-foreground">Find a player by name or player number.</p>
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="site-admin-player-search">Find a player</Label>
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            id="site-admin-player-search"
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              if (!e.target.value.trim()) setSearch({ status: 'idle' });
            }}
            placeholder="Name or player number"
            maxLength={100}
            autoComplete="off"
            className="pl-9"
          />
        </div>
        <div aria-live="polite" className="text-sm">
          {current?.status === 'loading' && <span className="text-muted-foreground">Searching…</span>}
          {current?.status === 'error' && <span className="text-destructive">Search failed. Try again.</span>}
          {current?.status === 'done' && current.results.length === 0 && (
            <span className="text-muted-foreground">No players match “{current.query}”.</span>
          )}
        </div>
        {current?.status === 'done' && current.results.length > 0 && (
          <ul aria-label="Matching players" className="flex max-h-64 flex-col overflow-y-auto rounded-lg border">
            {current.results.map((result) => {
              const selected = result.id === selectedId;
              return (
                <li key={result.id} className="border-b last:border-b-0">
                  <button
                    type="button"
                    onClick={() => loadPlayer(result.id)}
                    aria-pressed={selected}
                    disabled={saving}
                    className={cn(
                      'flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left text-sm transition-colors outline-none hover:bg-accent focus-visible:bg-accent disabled:opacity-50',
                      selected && 'bg-accent font-semibold'
                    )}
                  >
                    <span className="w-14 shrink-0 font-score text-base text-muted-foreground tabular-nums">
                      #{result.player_number}
                    </span>
                    <span className="min-w-0 break-words">{knownNames[result.id] ?? result.full_name}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {selectedId && !player && !loadError && (
        <div role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          Loading player…
        </div>
      )}
      {loadError && (
        <p role="alert" className="text-sm text-destructive">
          {loadError}
        </p>
      )}

      {player && (
        <form onSubmit={save} className="flex flex-col gap-4 border-t pt-4" noValidate aria-label="Player correction">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div className="flex min-w-0 items-baseline gap-3">
              <span className="font-score text-3xl leading-none font-bold tabular-nums">#{player.player_number}</span>
              <span className="min-w-0 font-semibold break-words">
                {player.full_name}
                {player.nickname && <span className="font-normal text-muted-foreground"> “{player.nickname}”</span>}
              </span>
            </div>
            <Link href={`/player/${player.player_number}`} className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
              View profile
            </Link>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="site-admin-full-name" label="Full name" error={fullNameError}>
              <Input
                id="site-admin-full-name"
                value={draft.full_name}
                onChange={(e) => setDraft((d) => ({ ...d, full_name: e.target.value }))}
                maxLength={140}
                autoComplete="off"
                disabled={saving}
                required
                aria-invalid={fullNameError ? true : undefined}
                aria-describedby={fullNameError ? 'site-admin-full-name-error' : undefined}
              />
            </Field>
            <Field id="site-admin-nickname" label="Nickname (optional)" error={nicknameError}>
              <Input
                id="site-admin-nickname"
                value={draft.nickname}
                onChange={(e) => setDraft((d) => ({ ...d, nickname: e.target.value }))}
                maxLength={100}
                autoComplete="off"
                disabled={saving}
                aria-invalid={nicknameError ? true : undefined}
                aria-describedby={nicknameError ? 'site-admin-nickname-error' : undefined}
              />
            </Field>
          </div>

          <Field id="site-admin-correction-reason" label="Reason">
            <select
              id="site-admin-correction-reason"
              value={draft.reason}
              onChange={(e) => setDraft((d) => ({ ...d, reason: e.target.value as Draft['reason'] }))}
              className={cn(SELECT_CLASS, 'sm:max-w-xs')}
              disabled={saving}
              required
            >
              <option value="">Choose a reason</option>
              {CORRECTION_REASONS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </Field>

          <div className="flex gap-3 rounded-lg border border-warning/40 bg-warning/10 p-3 text-sm" role="note">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
            <div className="flex flex-col gap-1">
              <p className="font-semibold">This changes the player&apos;s name across leagues.</p>
              <p className="text-muted-foreground">
                Existing team labels can keep the old name, and cached pages can take a few minutes to update. Scores
                and the player&apos;s sign-in are not changed.
              </p>
              {next && changed && (
                <ul className="mt-1 flex flex-col gap-0.5 text-foreground">
                  {next.fullNameChanged && (
                    <li className="break-words">
                      Full name: {player.full_name} → {next.full_name || '—'}
                    </li>
                  )}
                  {next.nicknameChanged && (
                    <li className="break-words">
                      Nickname: {player.nickname || 'none'} → {next.nickname ?? 'none'}
                    </li>
                  )}
                </ul>
              )}
            </div>
          </div>

          {formError && (
            <p role="alert" className="text-sm text-destructive">
              {formError}
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={!canSave}>
              {saving && <Loader2 className="animate-spin" aria-hidden="true" />}
              {saving ? 'Saving…' : 'Save correction'}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={!dirty || saving}
              onClick={() => {
                setDraft({ full_name: player.full_name, nickname: player.nickname ?? '', reason: '' });
                setFormError(null);
              }}
            >
              Reset
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}

function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string | null;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error && (
        <p id={`${id}-error`} className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
