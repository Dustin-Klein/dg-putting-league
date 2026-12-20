'use client';

import type { RefObject } from 'react';
import Link from 'next/link';
import { RefreshCw } from 'lucide-react';
import type { SiteClaimAccount, SitePlayerReport, SiteReportDecision } from '@/lib/types/player-claim';
import { Button } from '@/components/ui/button';
import { StatusBadge } from '@/components/status-badge';
import {
  REPORT_DISMISS_REASONS,
  REPORT_MOVE_REASONS,
  SiteAdminApiError,
  accountEmail,
  accountLabel,
  formatTimestamp,
  playerLabel,
  siteAdminFetch,
} from './site-admin-api';
import { ActionDialog, plural, type ReasonOption } from './oversight-shared';
import { TargetValue } from './target-value';

export type ReportDecision = SiteReportDecision['decision'];

const EMAIL_HINTS: Record<SiteClaimAccount['emailMatch'], string> = {
  match: 'Email matches the one on file',
  mismatch: "Email doesn't match the one on file",
  none_on_file: 'No email on file for this player',
};

export function SiteReports({
  reports,
  heading,
  onRefresh,
  onDecide,
}: {
  reports: SitePlayerReport[];
  heading: RefObject<HTMLHeadingElement | null>;
  onRefresh: () => void;
  onDecide: (decision: ReportDecision, report: SitePlayerReport) => void;
}) {
  return (
    <section aria-labelledby="site-reports" className="flex flex-col gap-3">
      <div className="flex items-end justify-between gap-4">
        <div className="flex flex-col gap-0.5">
          <h2 id="site-reports" ref={heading} tabIndex={-1} className="text-xl font-bold outline-none">
            Open reports
          </h2>
          <p role="status" className="text-sm text-muted-foreground">
            {plural(reports.length, 'report')}
            {reports.length > 1 && ', oldest first'}
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={onRefresh}>
          <RefreshCw aria-hidden="true" />
          Refresh
        </Button>
      </div>
      {reports.length === 0 ? (
        <div className="rounded-xl border-[1.5px] border-dashed border-input px-[18px] py-4 text-[15px] font-bold">
          No open reports
        </div>
      ) : (
        <ol aria-labelledby="site-reports" className="m-0 flex list-none flex-col gap-3 p-0">
          {reports.map((report) => (
            <ReportRow
              key={report.id}
              report={report}
              others={reports.filter((other) => other.id !== report.id && other.claim.id === report.claim.id)}
              onDecide={(decision) => onDecide(decision, report)}
            />
          ))}
        </ol>
      )}
    </section>
  );
}

function ReportRow({
  report,
  others,
  onDecide,
}: {
  report: SitePlayerReport;
  /** Other open reports on the same player. */
  others: SitePlayerReport[];
  onDecide: (decision: ReportDecision) => void;
}) {
  const { claim, reporter } = report;
  const unavailableId = `site-report-${report.id}-unavailable`;

  return (
    <li className="flex flex-col gap-4 rounded-[14px] border bg-card px-4 py-4 sm:px-[22px]">
      <div className="flex flex-col gap-1">
        <Link
          href={`/player/${claim.player.player_number}`}
          prefetch={false}
          className="self-start text-lg font-bold wrap-anywhere underline-offset-2 hover:underline"
        >
          {playerLabel(claim)}
        </Link>
        {claim.player.nickname && (
          <p className="text-sm text-muted-foreground wrap-anywhere">Nickname: {claim.player.nickname}</p>
        )}
      </div>

      <dl className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
        <AccountFacts title="Linked account" account={claim} verb="Claimed" at={claim.claimedAt} />
        <AccountFacts title="Reporter" account={reporter} verb="Reported" at={report.reportedAt} />
        <div className="min-w-0 sm:col-span-2">
          <dt className="text-xs text-muted-foreground">Reporter&apos;s note</dt>
          <dd className="pt-1.5 whitespace-pre-wrap wrap-anywhere">{report.note}</dd>
        </div>
        {others.length > 0 && (
          <div className="min-w-0 sm:col-span-2">
            <dt className="text-xs text-muted-foreground">Also reported by</dt>
            <dd className="pt-1.5 wrap-anywhere">{others.map((other) => accountLabel(other.reporter)).join(', ')}</dd>
          </div>
        )}
      </dl>

      <div className="flex flex-wrap items-center gap-2 border-t pt-3">
        <Button
          onClick={() => onDecide('move')}
          disabled={!reporter.accountAvailable}
          aria-label={`Move to reporter ${accountLabel(reporter)}, ${playerLabel(claim)}`}
          aria-describedby={reporter.accountAvailable ? undefined : unavailableId}
        >
          Move to reporter
        </Button>
        <Button
          variant="outline"
          onClick={() => onDecide('dismiss')}
          aria-label={`Dismiss report from ${accountLabel(reporter)} on ${playerLabel(claim)}`}
        >
          Dismiss
        </Button>
        {!reporter.accountAvailable && (
          <p id={unavailableId} className="text-sm text-muted-foreground">
            The reporter&apos;s account was deleted or banned, so the link can&apos;t move to it.
          </p>
        )}
      </div>
    </li>
  );
}

function AccountFacts({
  title,
  account,
  verb,
  at,
}: {
  title: string;
  account: SiteClaimAccount;
  verb: string;
  at: string;
}) {
  return (
    <div className="flex min-w-0 flex-col">
      <dt className="text-xs text-muted-foreground">{title}</dt>
      <dd className="min-w-0 font-medium wrap-anywhere">
        <TargetValue label={accountEmail(account)} id={account.userId} idLabel="account ID" />
      </dd>
      {!account.accountAvailable && (
        <dd className="pt-1.5">
          <StatusBadge tone="danger">Account unavailable</StatusBadge>
        </dd>
      )}
      <dd className="pt-1">{EMAIL_HINTS[account.emailMatch]}</dd>
      <dd className="pt-1 text-muted-foreground">
        {verb} <time dateTime={at}>{formatTimestamp(at)}</time>
      </dd>
    </div>
  );
}

const DIALOGS: Record<
  ReportDecision,
  { title: string; text: string; submit: string; done: string; reasons: ReasonOption<SiteReportDecision['reason']>[] }
> = {
  move: {
    title: 'Move this link?',
    text: 'The reporter is linked right away and the current account loses the link. The player and all results stay.',
    submit: 'Move to reporter',
    done: 'Link moved',
    reasons: REPORT_MOVE_REASONS,
  },
  dismiss: {
    title: 'Dismiss this report?',
    text: "The link stays as it is. The reporter sees that a site admin reviewed the report and didn't move the profile.",
    submit: 'Dismiss report',
    done: 'Report dismissed',
    reasons: REPORT_DISMISS_REASONS,
  },
};

export function ReportDecisionDialog({
  decision,
  report,
  onClose,
  onReload,
  onAccessLost,
}: {
  decision: ReportDecision;
  report: SitePlayerReport;
  onClose: () => void;
  onReload: () => void;
  onAccessLost: () => void;
}) {
  const { title, text, submit, done, reasons } = DIALOGS[decision];
  return (
    <ActionDialog
      idPrefix={`site-report-${decision}`}
      thing="report"
      title={title}
      description={text}
      submitLabel={submit}
      reasons={reasons}
      onClose={onClose}
      onDone={onReload}
      onReload={onReload}
      onAccessLost={onAccessLost}
      onSubmit={async ({ reason }) => {
        try {
          await siteAdminFetch(`/api/site-admin/player-reports/${encodeURIComponent(report.id)}`, {
            method: 'POST',
            json: { decision, claimId: report.claim.id, reason },
          });
        } catch (error) {
          // The list is out of date; refresh it behind the dialog, which keeps showing the reason.
          if (error instanceof SiteAdminApiError && error.status === 409) onReload();
          throw error;
        }
        return { title: done, description: playerLabel(report.claim) };
      }}
    >
      <dl className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-2 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Player</dt>
        <dd className="font-semibold wrap-anywhere">{playerLabel(report.claim)}</dd>
        <dt className="text-muted-foreground">Linked account</dt>
        <dd className="font-semibold wrap-anywhere">{accountLabel(report.claim)}</dd>
        <dt className="text-muted-foreground">Reporter</dt>
        <dd className="font-semibold wrap-anywhere">{accountLabel(report.reporter)}</dd>
      </dl>
      {decision === 'move' && (
        <p className="rounded-lg border border-warning/45 bg-warning/10 px-3 py-2 text-sm">
          An email match is a hint, not proof. Check who this is in person or through a contact you trust.
        </p>
      )}
    </ActionDialog>
  );
}
