'use client';

import { useState } from 'react';
import type { SiteAdminAuditEntry } from '@/lib/types/site-admin';
import { Button } from '@/components/ui/button';
import { StatusBadge, type StatusTone } from '@/components/status-badge';
import { REASON_LABELS, formatTimestamp } from './site-admin-api';
import { UuidText } from './uuid-text';

const ACTIONS: Record<SiteAdminAuditEntry['action'], { label: string; tone: StatusTone }> = {
  bootstrap: { label: 'First admin', tone: 'outline' },
  grant: { label: 'Access granted', tone: 'success' },
  revoke: { label: 'Access removed', tone: 'danger' },
  correct_player: { label: 'Player corrected', tone: 'neutral' },
};

const FIELD_LABELS: Record<SiteAdminAuditEntry['changedFields'][number], string> = {
  full_name: 'Full name',
  nickname: 'Nickname',
};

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
            const action = ACTIONS[entry.action] ?? { label: entry.action, tone: 'outline' as const };
            const isPlayer = entry.action === 'correct_player';
            return (
              <li key={entry.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge tone={action.tone}>{action.label}</StatusBadge>
                    <span className="text-sm">
                      {REASON_LABELS[entry.reason] ?? entry.reason}
                      {isPlayer && entry.changedFields.length > 0 && (
                        <span className="text-muted-foreground">
                          {' · '}
                          {entry.changedFields.map((field) => FIELD_LABELS[field] ?? field).join(', ')}
                        </span>
                      )}
                    </span>
                  </div>
                  <time dateTime={entry.createdAt} className="text-xs text-muted-foreground tabular-nums">
                    {formatTimestamp(entry.createdAt)}
                  </time>
                </div>
                <dl className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-start gap-x-2 gap-y-1 text-xs">
                  <dt className="pt-1.5 text-muted-foreground">{isPlayer ? 'Player' : 'Account'}</dt>
                  <dd className="min-w-0">
                    <UuidText value={entry.targetId} label={isPlayer ? 'player ID' : 'account ID'} />
                  </dd>
                  <dt className="pt-1.5 text-muted-foreground">By</dt>
                  <dd className="min-w-0">
                    {entry.actorId === null ? (
                      <span className="inline-block pt-1.5 text-muted-foreground">System</span>
                    ) : entry.actorId === userId ? (
                      <span className="inline-block pt-1.5">You</span>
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
