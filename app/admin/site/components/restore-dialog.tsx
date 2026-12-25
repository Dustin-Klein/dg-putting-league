'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, RefreshCw } from 'lucide-react';
import type { RestoreConflict, Restored } from '@/lib/types/deletion-copy';
import { LEAGUE_NAME_ERROR, isValidLeagueName } from '@/lib/types/league';
import type { DeletedItem } from '@/lib/types/site-admin';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ACCESS_CODE_MIN_LENGTH, normalizeAccessCode } from '@/lib/utils/access-code';
import { generateAccessCode } from '@/lib/utils/event-setup';
import { SiteAdminApiError, siteAdminFetch } from './site-admin-api';
import { ActionDialog, plural } from './oversight-shared';
import { TargetValue } from './target-value';
import { UuidText } from './uuid-text';

const CODE_MAX = 50;
const NAME_MAX = 255;

const DESCRIPTIONS = {
  event: 'This brings back the event with its players, matches, scores and results.',
  league: 'This brings back the league with its events, rosters, scores and results.',
};

/** A value to replace. `refused` is the last one the server reported as taken, '' for the copy's own code. */
interface CodeField {
  eventId: string;
  label: string;
  value: string;
  refused: string | null;
}
interface NameField {
  value: string;
  refused: string | null;
  city: string | null;
}

type Blocker = Exclude<RestoreConflict, { kind: 'access_code_taken' | 'league_name_taken' }>;
const isBlocker = (conflict: RestoreConflict): conflict is Blocker =>
  conflict.kind !== 'access_code_taken' && conflict.kind !== 'league_name_taken';

function codeError({ value, refused }: CodeField, all: CodeField[]): string | null {
  const code = normalizeAccessCode(value);
  if (!code) return null;
  if (code.length < ACCESS_CODE_MIN_LENGTH) return `Use at least ${ACCESS_CODE_MIN_LENGTH} characters.`;
  if (code === refused) return 'Another event already uses this code.';
  if (all.filter((field) => normalizeAccessCode(field.value) === code).length > 1) return 'Give each event a different code.';
  return null;
}

function nameFieldError({ value, refused, city }: NameField): string | null {
  const name = value.trim();
  if (!name) return 'Name is required.';
  if (name === refused || value === refused) return `Another league${city ? ` in ${city}` : ''} now has this name. Enter a new one.`;
  return isValidLeagueName(name) ? null : LEAGUE_NAME_ERROR;
}

export function RestoreDialog({
  item,
  items,
  onRestored,
  onClose,
  onDone,
  onReload,
  onAccessLost,
}: {
  item: DeletedItem;
  /** The loaded list, to identify a copy that has to be restored first. */
  items: DeletedItem[];
  onRestored: (restored: Restored) => void;
  onClose: () => void;
  onDone: () => void;
  onReload: () => void;
  onAccessLost: () => void;
}) {
  const [blockers, setBlockers] = useState<Blocker[]>([]);
  // Fields stay once shown: a fixed conflict isn't reported again, but its new value must still be sent.
  const [name, setName] = useState<NameField | null>(null);
  const [codes, setCodes] = useState<CodeField[]>([]);
  const [attempt, setAttempt] = useState(0);
  const problems = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (attempt) problems.current?.focus();
  }, [attempt]);

  const show = (conflicts: RestoreConflict[]) => {
    setBlockers(conflicts.filter(isBlocker));
    const nameTaken = conflicts.find((c) => c.kind === 'league_name_taken');
    setName((prev) =>
      nameTaken ? { value: prev?.value ?? nameTaken.name, refused: nameTaken.name, city: nameTaken.city } : prev && { ...prev, refused: null }
    );
    const taken = conflicts.filter((c) => c.kind === 'access_code_taken');
    setCodes((prev) => [
      ...prev.map((field) => ({
        ...field,
        refused: taken.some((c) => c.eventId === field.eventId) ? normalizeAccessCode(field.value) : null,
      })),
      ...taken
        .filter((c) => !prev.some((field) => field.eventId === c.eventId))
        .map((c) => ({ eventId: c.eventId, label: c.label, value: '', refused: '' })),
    ]);
    setAttempt((n) => n + 1);
  };

  const valid =
    blockers.length === 0 &&
    (!name || !nameFieldError(name)) &&
    codes.every((field) => field.value.trim() !== '' && !codeError(field, codes));

  return (
    <ActionDialog
      idPrefix="site-restore"
      thing="item"
      title={`Restore this ${item.kind}?`}
      description={DESCRIPTIONS[item.kind]}
      submitLabel={`Restore ${item.kind}`}
      valid={valid}
      onClose={onClose}
      onDone={onDone}
      onReload={onReload}
      onAccessLost={onAccessLost}
      onSubmit={async ({ reason }) => {
        try {
          const restored = await siteAdminFetch<Restored>(`/api/site-admin/deleted/${item.id}/restore`, {
            method: 'POST',
            json: {
              reason,
              ...(name && { leagueName: name.value.trim() }),
              ...(codes.length > 0 && {
                accessCodes: Object.fromEntries(codes.map((field) => [field.eventId, normalizeAccessCode(field.value)])),
              }),
            },
          });
          onRestored(name ? { ...restored, label: name.value.trim() } : restored);
        } catch (error) {
          if (!(error instanceof SiteAdminApiError) || !error.details) throw error;
          show(error.details);
          throw new SiteAdminApiError(
            error.status,
            error.details.some(isBlocker)
              ? `This ${item.kind} can't be restored yet. Nothing was changed.`
              : 'Nothing was changed. Fix what is listed above, then try again.',
            error.details
          );
        }
      }}
    >
      {(submitting) => (
        <>
          <div className="min-w-0 font-bold">
            <TargetValue label={item.label} id={item.targetId} idLabel={`${item.kind} ID`} />
          </div>
          {attempt > 0 && (
            <div ref={problems} tabIndex={-1} role="group" aria-label="What to fix" className="flex min-w-0 flex-col gap-4 outline-none">
              {blockers.map((conflict, i) => (
                <div key={i} className="flex min-w-0 flex-col gap-1.5 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-sm">
                  <BlockerText conflict={conflict} item={item} items={items} />
                </div>
              ))}
              {name && <NameInput field={name} onChange={(value) => setName({ ...name, value })} disabled={submitting} />}
              {codes.length > 0 && (
                <CodeInputs
                  fields={codes}
                  onChange={(eventId, value) =>
                    setCodes((prev) => prev.map((field) => (field.eventId === eventId ? { ...field, value } : field)))
                  }
                  disabled={submitting}
                />
              )}
            </div>
          )}
        </>
      )}
    </ActionDialog>
  );
}

function BlockerText({ conflict, item, items }: { conflict: Blocker; item: DeletedItem; items: DeletedItem[] }) {
  switch (conflict.kind) {
    case 'league_missing':
    case 'main_event_missing': {
      const missing = conflict.kind === 'league_missing' ? 'league' : 'main event';
      if (!conflict.copy) return <p>The {missing} no longer exists and has no saved copy, so this {item.kind} can&apos;t be restored.</p>;
      const { id, label } = conflict.copy;
      const listed = items.find((other) => other.id === id);
      return (
        <>
          <p>The {missing} is deleted too. Restore it first:</p>
          <div className="min-w-0 font-bold">
            {listed ? (
              <TargetValue label={label} id={listed.targetId} idLabel={`${listed.kind} ID`} />
            ) : (
              <span className="break-words">{label}</span>
            )}
          </div>
        </>
      );
    }
    case 'second_chance_replaced':
      return (
        <>
          <p>The main event has a new second chance. Delete that one first.</p>
          <Link
            href={`/admin/site/events?leagueId=${encodeURIComponent(conflict.leagueId)}`}
            prefetch={false}
            className="inline-flex items-center gap-1 self-start font-semibold underline underline-offset-2"
          >
            View this league&apos;s events
            <ArrowRight className="size-4" aria-hidden="true" />
          </Link>
        </>
      );
    case 'players_missing':
      return (
        <>
          <p>
            {plural(conflict.playerIds.length, 'player')} in this {item.kind} no longer{' '}
            {conflict.playerIds.length === 1 ? 'exists' : 'exist'}, so it can&apos;t be restored here. Send the{' '}
            {conflict.playerIds.length === 1 ? 'ID' : 'IDs'} to a developer.
          </p>
          <ul aria-label="Missing player IDs" className="m-0 flex max-h-40 list-none flex-col overflow-y-auto p-0">
            {conflict.playerIds.map((id) => (
              <li key={id}>
                <UuidText value={id} label={`player ID ${id}`} />
              </li>
            ))}
          </ul>
        </>
      );
    case 'incompatible':
      return (
        <>
          <p>This {item.kind} was saved in a form that can&apos;t be restored here. Send this detail to a developer:</p>
          <p className="font-mono text-[13px] wrap-anywhere">{conflict.detail}</p>
        </>
      );
  }
}

function NameInput({ field, onChange, disabled }: { field: NameField; onChange: (value: string) => void; disabled: boolean }) {
  const error = nameFieldError(field);
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor="site-restore-name">New league name</Label>
      <Input
        id="site-restore-name"
        value={field.value}
        onChange={(e) => onChange(e.target.value)}
        maxLength={NAME_MAX}
        autoComplete="off"
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? 'site-restore-name-error' : undefined}
      />
      {error && (
        <p id="site-restore-name-error" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

function CodeInputs({
  fields,
  onChange,
  disabled,
}: {
  fields: CodeField[];
  onChange: (eventId: string, value: string) => void;
  disabled: boolean;
}) {
  return (
    <>
      <p className="text-sm">
        {fields.length === 1
          ? "Another event now uses this event's access code. Give it a new one."
          : "Other events now use these events' access codes. Give each one a new code."}
      </p>
      {fields.map((field) => {
        const twins = fields.filter((other) => other.label === field.label);
        const event = twins.length > 1 ? `${field.label} (${twins.indexOf(field) + 1} of ${twins.length})` : field.label;
        const id = `site-restore-code-${field.eventId}`;
        const error = codeError(field, fields);
        return (
          <div key={field.eventId} className="flex min-w-0 flex-col gap-1.5">
            <div className="text-sm font-bold">
              <TargetValue label={event} id={field.eventId} idLabel={`event ID for ${event}`} />
            </div>
            <Label htmlFor={id}>
              <span>
                New access code<span className="sr-only"> for {event}</span>
              </span>
            </Label>
            <div className="flex items-center gap-2">
              <Input
                id={id}
                value={field.value}
                onChange={(e) => onChange(field.eventId, e.target.value)}
                maxLength={CODE_MAX}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                disabled={disabled}
                className="min-w-0 flex-1 uppercase"
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? `${id}-error` : undefined}
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => onChange(field.eventId, generateAccessCode())}
                disabled={disabled}
                aria-label={`Generate code for ${event}`}
              >
                <RefreshCw aria-hidden="true" />
                Generate
              </Button>
            </div>
            {error && (
              <p id={`${id}-error`} className="text-sm text-destructive">
                {error}
              </p>
            )}
          </div>
        );
      })}
    </>
  );
}
