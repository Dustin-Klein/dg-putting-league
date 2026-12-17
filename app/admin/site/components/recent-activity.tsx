'use client';

import { useState } from 'react';
import type { SiteAdminAuditEntry } from '@/lib/types/site-admin';
import { Button } from '@/components/ui/button';
import { StatusBadge, type StatusTone } from '@/components/status-badge';
import { REASON_LABELS, formatTimestamp } from './site-admin-api';
import { UuidText } from './uuid-text';

type Subject = 'account' | 'player' | 'league' | 'event';

// Keyed by string so entries from a newer server still render with a fallback label.
type ActionStyle = { label: string; tone: StatusTone; target: Subject; subject?: string };

const ACTIONS: Record<string, ActionStyle> = {
  bootstrap: { label: 'First admin', tone: 'outline', target: 'account' },
  grant: { label: 'Access granted', tone: 'success', target: 'account' },
  revoke: { label: 'Access removed', tone: 'danger', target: 'account' },
  correct_player: { label: 'Player corrected', tone: 'neutral', target: 'player' },
  update_league: { label: 'League edited', tone: 'neutral', target: 'league' },
  transfer_league_owner: { label: 'Owner transferred', tone: 'warning', target: 'league', subject: 'New owner' },
  add_league_admin: { label: 'League admin added', tone: 'success', target: 'league', subject: 'Admin' },
  remove_league_admin: { label: 'League admin removed', tone: 'danger', target: 'league', subject: 'Admin' },
  verify_league_history: { label: 'League history verified', tone: 'success', target: 'league' },
  unverify_league_history: { label: 'League verification removed', tone: 'warning', target: 'league' },
  delete_league: { label: 'League deleted', tone: 'danger', target: 'league' },
  update_event: { label: 'Event edited', tone: 'neutral', target: 'event' },
  delete_event: { label: 'Event deleted', tone: 'danger', target: 'event' },
};

const TARGET_LABELS: Record<Subject, string> = { account: 'Account', player: 'Player', league: 'League', event: 'Event' };

// Owner and admin changes already name the account, so only edited fields are listed.
const FIELD_LABELS: Record<string, string> = {
  full_name: 'Full name',
  nickname: 'Nickname',
  name: 'Name',
  city: 'City',
  event_date: 'Date',
  location: 'Location',
};

/** For account actions the subject email is the target account's email. */
function targetLabelOf(entry: SiteAdminAuditEntry, action: ActionStyle, userId: string): string | null {
  if (action.target === 'account') {
    if (entry.targetId === userId) return 'You';
    return entry.subjectEmail;
  }
  return entry.targetLabel;
}

/** Keeps YYYY-MM-DD dates on one line; a narrow screen otherwise breaks them at the hyphens. */
function KeepDates({ text }: { text: string }) {
  return text.split(/(\d{4}-\d{2}-\d{2})/).map((part, i) =>
    i % 2 === 1 ? (
      <span key={i} className="whitespace-nowrap">
        {part}
      </span>
    ) : (
      part
    )
  );
}

/** A readable label with its ID one click away (labels such as an event's league and date aren't unique); the ID alone when there's no label. */
function TargetValue({ label, id, idLabel }: { label: string | null; id: string; idLabel: string }) {
  if (!label) return <UuidText value={id} label={idLabel} />;
  return (
    <details className="group min-w-0 pt-1.5">
      <summary className="flex cursor-pointer list-none items-baseline gap-2 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 break-words">
          <KeepDates text={label} />
        </span>
        <span className="shrink-0 text-muted-foreground underline-offset-2 group-open:hidden hover:underline">Show ID</span>
        <span className="hidden shrink-0 text-muted-foreground underline-offset-2 group-open:inline hover:underline">Hide ID</span>
      </summary>
      <UuidText value={id} label={idLabel} className="mt-1" />
    </details>
  );
}

const COLLAPSED_COUNT = 10;

export function RecentActivity({ audit, userId }: { audit: SiteAdminAuditEntry[]; userId: string }) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? audit : audit.slice(0, COLLAPSED_COUNT);

  return (
    <section aria-labelledby="site-activity-title" className="flex flex-col gap-3 rounded-2xl border bg-card p-5">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="site-activity-title" className="text-lg font-bold">
          Recent activity
        </h2>
        <span className="text-xs text-muted-foreground">Latest 50</span>
      </div>

      {audit.length === 0 ? (
        <p className="text-sm text-muted-foreground">No changes recorded yet.</p>
      ) : (
        <ol aria-label="Site admin changes" className="flex flex-col divide-y">
          {shown.map((entry) => {
            const action: ActionStyle = ACTIONS[entry.action] ?? { label: entry.action, tone: 'outline', target: 'account' };
            const fields = (entry.changedFields as string[]).filter((field) => field in FIELD_LABELS);
            const target = TARGET_LABELS[action.target];
            return (
              <li key={entry.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge tone={action.tone}>{action.label}</StatusBadge>
                    <span className="text-sm">
                      {REASON_LABELS[entry.reason] ?? entry.reason}
                      {fields.length > 0 && (
                        <span className="text-muted-foreground">
                          {' · '}
                          {fields.map((field) => FIELD_LABELS[field]).join(', ')}
                        </span>
                      )}
                    </span>
                  </div>
                  <time dateTime={entry.createdAt} className="text-xs text-muted-foreground tabular-nums">
                    {formatTimestamp(entry.createdAt)}
                  </time>
                </div>
                <dl className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-start gap-x-2 gap-y-1 text-xs">
                  <dt className="pt-1.5 text-muted-foreground">{target}</dt>
                  <dd className="min-w-0">
                    <TargetValue
                      label={targetLabelOf(entry, action, userId)}
                      id={entry.targetId}
                      idLabel={`${target.toLowerCase()} ID`}
                    />
                  </dd>
                  {entry.subjectId && action.target !== 'account' && (
                    <>
                      <dt className="pt-1.5 text-muted-foreground">{action.subject ?? 'Account'}</dt>
                      <dd className="min-w-0">
                        {entry.subjectId === userId ? (
                          <span className="inline-block pt-1.5">You</span>
                        ) : entry.subjectEmail ? (
                          <TargetValue label={entry.subjectEmail} id={entry.subjectId} idLabel="account ID" />
                        ) : (
                          <UuidText value={entry.subjectId} label="account ID" />
                        )}
                      </dd>
                    </>
                  )}
                  <dt className="pt-1.5 text-muted-foreground">By</dt>
                  <dd className="min-w-0">
                    {entry.actorId === null ? (
                      <span className="inline-block pt-1.5 text-muted-foreground">System</span>
                    ) : entry.actorId === userId ? (
                      <span className="inline-block pt-1.5">You</span>
                    ) : entry.actorEmail ? (
                      <TargetValue label={entry.actorEmail} id={entry.actorId} idLabel="account ID" />
                    ) : (
                      <UuidText value={entry.actorId} label="account ID" />
                    )}
                  </dd>
                </dl>
              </li>
            );
          })}
        </ol>
      )}
      {audit.length > COLLAPSED_COUNT && (
        <Button variant="outline" size="sm" className="self-start" onClick={() => setExpanded((e) => !e)}>
          {expanded ? 'Show fewer' : `Show all ${audit.length}`}
        </Button>
      )}
    </section>
  );
}
