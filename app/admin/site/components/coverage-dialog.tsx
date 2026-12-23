'use client';

import { useState } from 'react';
import type { SiteLeagueCoverage, SiteOwnerRow } from '@/lib/types/site-admin';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { isCoverageCurrent } from '@/lib/utils/coverage';
import { formatForDatabase, formatShortDate } from '@/lib/utils/date-utils';
import { cn } from '@/lib/utils/utils';
import { accountEmail, siteAdminFetch } from './site-admin-api';
import { ActionDialog, plural } from './oversight-shared';
import { titleName, type LeagueDialogProps } from './league-dialogs';

type Choice = 'open' | 'dated' | 'none';

const CHOICES: { value: Choice; label: string; detail: string }[] = [
  { value: 'open', label: 'No end date', detail: 'Covers every night until you change it.' },
  { value: 'dated', label: 'Through a date', detail: 'Covers nights on or before that date.' },
  { value: 'none', label: 'No coverage', detail: 'All their leagues need a paid plan or free nights. Nights created while covered count toward the 2 free ones.' },
];

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function coverageLabel(coverage: SiteLeagueCoverage | null, now: Date) {
  if (!coverage) return 'No complimentary coverage';
  if (!coverage.through) return 'Complimentary';
  const date = formatShortDate(coverage.through);
  return isCoverageCurrent(coverage, now) ? `Complimentary through ${date}` : `Complimentary coverage ended ${date}`;
}

function choiceOf(coverage: SiteLeagueCoverage | null): Choice {
  if (!coverage) return 'none';
  return coverage.through ? 'dated' : 'open';
}

const leagueIds = (owner: SiteOwnerRow) => owner.leagues.map((league) => league.id).sort().join();

function scopeChange(reviewed: SiteOwnerRow, latest: SiteOwnerRow | undefined) {
  if (!latest) return 'This account no longer owns a league.';
  if (leagueIds(latest) !== leagueIds(reviewed)) {
    return "This owner's leagues changed. Close this and open it again to review them.";
  }
  const { coverage } = latest;
  if (choiceOf(coverage) !== choiceOf(reviewed.coverage) || coverage?.through !== reviewed.coverage?.through) {
    return "This owner's coverage changed. Close this and open it again to review it.";
  }
  return null;
}

export function CoverageDialog({
  owner,
  latest,
  onClose,
  onDone,
  onReload,
  onAccessLost,
  onUpdated,
}: Omit<LeagueDialogProps, 'league'> & {
  /** The row as it was when opened, which is what the admin reviews and confirms. */
  owner: SiteOwnerRow;
  /** The row after any refresh, undefined once the account owns no league. */
  latest: SiteOwnerRow | undefined;
  onUpdated: (coverage: SiteLeagueCoverage | null) => void;
}) {
  const { coverage: current, leagues } = owner;
  const [choice, setChoice] = useState(() => choiceOf(current));
  const [date, setDate] = useState(current?.through ?? '');

  const dateValid = DATE_PATTERN.test(date);
  const past = dateValid && date < formatForDatabase(new Date());
  const changed = choice !== choiceOf(current) || (choice === 'dated' && date !== current?.through);
  const removing = choice === 'none' && current !== null;
  const affected = leagues.length === 1 ? 'the league they own' : `all ${plural(leagues.length, 'league')} they own`;

  return (
    <ActionDialog
      idPrefix="site-owner-coverage"
      thing="owner"
      title={`Coverage for ${accountEmail(owner) ?? 'account without email'}`}
      description={`${removing ? 'Removing coverage affects' : 'This covers'} ${affected} and any they create later. Nights already created aren't affected.`}
      submitLabel={choice === 'none' ? 'Remove coverage' : 'Save coverage'}
      destructive={choice === 'none'}
      valid={changed && (choice !== 'dated' || dateValid)}
      blocked={scopeChange(owner, latest)}
      onClose={onClose}
      onDone={onDone}
      onReload={onReload}
      onAccessLost={onAccessLost}
      onSubmit={async ({ reason }) => {
        const coverage = choice === 'none' ? null : { through: choice === 'dated' ? date : null };
        const saved = await siteAdminFetch<{ coverage: SiteLeagueCoverage | null }>(
          `/api/site-admin/owners/${encodeURIComponent(owner.userId)}/coverage`,
          { method: 'PUT', json: { coverage, reason } }
        );
        onUpdated(saved.coverage);
        return { title: coverage ? 'Owner coverage set' : 'Owner coverage removed' };
      }}
    >
      {(submitting) => (
        <>
          <ul
            // Resizing or zooming can make it scroll, and not every browser lets the keyboard reach a scroller.
            tabIndex={0}
            aria-label="Leagues they own"
            className="max-h-32 shrink-0 list-disc overflow-y-auto rounded-md pl-5 text-sm wrap-anywhere outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
          >
            {leagues.map((league) => (
              <li key={league.id}>{[titleName(league), league.city].filter(Boolean).join(' · ')}</li>
            ))}
          </ul>
          {latest?.subscribed && (
            <p className="text-sm">They also have a subscription. This doesn&apos;t change or cancel it.</p>
          )}
          <fieldset className="flex min-w-0 flex-col gap-1.5" disabled={submitting}>
            <legend className="mb-1.5 text-[13px] font-semibold">Complimentary coverage</legend>
            {CHOICES.map(({ value, label, detail }) => (
              <label
                key={value}
                className={cn(
                  'flex cursor-pointer gap-3 rounded-[10px] border px-3 py-2.5',
                  choice === value && 'border-primary bg-muted/50'
                )}
              >
                <input
                  type="radio"
                  name="site-owner-coverage"
                  className="mt-0.5 size-4 shrink-0 accent-primary"
                  // Radix would otherwise focus the first radio, whichever is selected.
                  autoFocus={choice === value}
                  checked={choice === value}
                  onChange={() => setChoice(value)}
                  aria-labelledby={`site-owner-coverage-${value}`}
                  aria-describedby={`site-owner-coverage-${value}-detail`}
                />
                <span className="flex flex-col gap-0.5">
                  <span id={`site-owner-coverage-${value}`} className="text-[15px] font-semibold">
                    {label}
                  </span>
                  <span id={`site-owner-coverage-${value}-detail`} className="text-[13px] text-muted-foreground">
                    {detail}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
          {choice === 'dated' && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="site-owner-coverage-date">Last covered date</Label>
              <Input
                id="site-owner-coverage-date"
                type="date"
                max="9999-12-31"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                disabled={submitting}
                aria-describedby={past ? 'site-owner-coverage-date-past' : undefined}
              />
              {past && (
                <p id="site-owner-coverage-date-past" className="text-sm text-muted-foreground">
                  This date is in the past.
                </p>
              )}
            </div>
          )}
        </>
      )}
    </ActionDialog>
  );
}
