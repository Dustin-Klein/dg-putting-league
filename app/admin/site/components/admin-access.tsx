'use client';

import { useRef, useState } from 'react';
import { Loader2, UserMinus, UserPlus } from 'lucide-react';
import type { SiteAdminChange, SiteAdminDashboard } from '@/lib/types/site-admin';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { StatusBadge } from '@/components/status-badge';
import { useToast } from '@/components/ui/use-toast';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  ACCESS_REASONS,
  SELECT_CLASS,
  SiteAdminApiError,
  UUID_PATTERN,
  errorMessage,
  formatTimestamp,
  siteAdminFetch,
} from './site-admin-api';
import { UuidText } from './uuid-text';

type Pending = { action: SiteAdminChange['action']; userId: string };

export function AdminAccess({
  dashboard,
  onChanged,
  onAccessFailure,
}: {
  dashboard: SiteAdminDashboard;
  onChanged: () => Promise<void>;
  onAccessFailure: (error: unknown) => Promise<boolean>;
}) {
  const { toast } = useToast();
  const [grantId, setGrantId] = useState('');
  const [grantError, setGrantError] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [reason, setReason] = useState<SiteAdminChange['reason'] | ''>('');
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const open = (next: Pending) => {
    setPending(next);
    setReason('');
    setDialogError(null);
  };

  const requestGrant = (event: React.FormEvent) => {
    event.preventDefault();
    const userId = grantId.trim().toLowerCase();
    if (!UUID_PATTERN.test(userId)) {
      setGrantError('Enter the full 36-character account UUID.');
      return;
    }
    if (dashboard.admins.some((admin) => admin.userId.toLowerCase() === userId)) {
      setGrantError('That account is already a site admin.');
      return;
    }
    setGrantError(null);
    open({ action: 'grant', userId });
  };

  const confirm = async () => {
    if (!pending || reason === '' || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setDialogError(null);
    try {
      await siteAdminFetch<{ success: true }>('/api/site-admin', {
        method: 'POST',
        json: { action: pending.action, userId: pending.userId, reason } satisfies SiteAdminChange,
      });
      toast({ title: pending.action === 'grant' ? 'Site admin access granted' : 'Site admin access removed' });
      if (pending.action === 'grant') setGrantId('');
      setPending(null);
      await onChanged();
    } catch (error) {
      if (await onAccessFailure(error)) {
        setPending(null);
        return;
      }
      setDialogError(errorMessage(error));
      // The list was out of date (already added or already removed elsewhere).
      if (error instanceof SiteAdminApiError && (error.status === 409 || error.status === 404)) void onChanged();
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const granting = pending?.action === 'grant';

  return (
    <section aria-labelledby="site-admins-title" className="flex flex-col gap-4 rounded-2xl border bg-card p-5">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="site-admins-title" className="text-lg font-bold">
          Site admins
        </h2>
        <span className="text-sm text-muted-foreground">{dashboard.admins.length}</span>
      </div>

      <ul aria-label="Site admin accounts" className="flex flex-col divide-y">
        {dashboard.admins.map((admin) => {
          const self = admin.userId === dashboard.userId;
          return (
            <li key={admin.userId} className="flex items-start gap-2 py-3 first:pt-0">
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <UuidText value={admin.userId} label="account ID" />
                <span className="text-xs text-muted-foreground">Since {formatTimestamp(admin.grantedAt)}</span>
              </div>
              {self ? (
                <StatusBadge tone="neutral" className="mt-1">
                  You
                </StatusBadge>
              ) : (
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={() => open({ action: 'revoke', userId: admin.userId })}
                  disabled={submitting}
                >
                  <UserMinus aria-hidden="true" />
                  Remove
                </Button>
              )}
            </li>
          );
        })}
      </ul>

      <form onSubmit={requestGrant} className="flex flex-col gap-2 border-t pt-4" noValidate>
        <Label htmlFor="site-admin-grant-id">Add by account ID</Label>
        <p id="site-admin-grant-help" className="text-xs text-muted-foreground">
          The exact Auth user UUID. Verify the recipient live and match it to their signed-in account in the
          project&apos;s Auth users yourself. A UUID someone sends you is not proof.
        </p>
        <Input
          id="site-admin-grant-id"
          value={grantId}
          onChange={(e) => {
            setGrantId(e.target.value);
            setGrantError(null);
          }}
          placeholder="Paste account UUID"
          autoComplete="off"
          spellCheck={false}
          maxLength={36}
          className="font-mono text-sm md:pointer-fine:text-sm"
          aria-invalid={grantError ? true : undefined}
          aria-describedby={grantError ? 'site-admin-grant-help site-admin-grant-error' : 'site-admin-grant-help'}
        />
        {grantError && (
          <p id="site-admin-grant-error" role="alert" className="text-sm text-destructive">
            {grantError}
          </p>
        )}
        <Button type="submit" variant="outline" className="self-start" disabled={!grantId.trim() || submitting}>
          <UserPlus aria-hidden="true" />
          Grant access…
        </Button>
      </form>

      <Dialog
        open={pending !== null}
        onOpenChange={(next) => {
          if (!next && !submittingRef.current) setPending(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{granting ? 'Grant site admin access?' : 'Remove site admin access?'}</DialogTitle>
            <DialogDescription>
              {granting
                ? "Grant only after you've matched this UUID to the recipient's active signed-in Auth account yourself. Stay with them while they set up their first authenticator. It will be able to correct any player name, manage site admins, and manage every league and event, including adding league admins and deleting leagues. Its own league memberships are not changed."
                : "This account will lose site admin access right away, including access to every league and event it doesn't own or admin directly. Its own league memberships are kept."}
            </DialogDescription>
          </DialogHeader>
          {pending && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-1 rounded-lg bg-muted px-3 py-2">
                <span className="text-xs text-muted-foreground">Account ID</span>
                <UuidText value={pending.userId} label="account ID" />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="site-admin-access-reason">Reason</Label>
                <select
                  id="site-admin-access-reason"
                  value={reason}
                  onChange={(e) => setReason(e.target.value as SiteAdminChange['reason'] | '')}
                  className={SELECT_CLASS}
                  disabled={submitting}
                  required
                >
                  <option value="">Choose a reason</option>
                  {ACCESS_REASONS.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>
              {dialogError && (
                <p role="alert" className="text-sm text-destructive">
                  {dialogError}
                </p>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPending(null)} disabled={submitting}>
              Cancel
            </Button>
            <Button variant={granting ? 'default' : 'destructive'} onClick={confirm} disabled={reason === '' || submitting}>
              {submitting && <Loader2 className="animate-spin" aria-hidden="true" />}
              {granting ? 'Grant access' : 'Remove access'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
