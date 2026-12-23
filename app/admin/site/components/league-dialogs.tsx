'use client';

import { useRef, useState } from 'react';
import { Loader2, UserMinus, UserPlus } from 'lucide-react';
import type { SiteAdminReason, SiteLeagueAdmin, SiteLeagueRow } from '@/lib/types/site-admin';
import { LEAGUE_NAME_ERROR, isValidLeagueName } from '@/lib/types/league';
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
import { siteAdminFetch } from './site-admin-api';
import {
  ActionDialog,
  EMAIL_PATTERN,
  ReasonSelect,
  WriteErrorNotice,
  plural,
  useAccessRecheck,
  useMountedRef,
  writeErrorOf,
  type WriteError,
  type WriteNotice,
} from './oversight-shared';

export interface LeagueDialogProps {
  league: SiteLeagueRow;
  onClose: () => void;
  /** Refetches the list from the server. */
  onDone: () => Promise<void> | void;
  onReload: () => void;
  onAccessLost: () => void;
}

export const leagueUrl = (league: SiteLeagueRow) => `/api/site-admin/leagues/${encodeURIComponent(league.id)}`;
const NAME_MAX = 255;
const CITY_MAX = 100;

/** Titles only: the typed confirmation still shows and requires the exact spacing. */
export function titleName(league: Pick<SiteLeagueRow, 'name'>) {
  return league.name.replace(/\s+/g, ' ').trim();
}

function accountLabel(admin: SiteLeagueAdmin) {
  return admin.email ?? 'Account without email';
}

export function EditLeagueDialog({ league: opened, onClose, onDone, onReload, onAccessLost }: LeagueDialogProps) {
  // The row as it was when the editor opened: a refresh landing meanwhile must not change the patch or `expected`.
  const [league] = useState(opened);
  const [name, setName] = useState(league.name);
  const [city, setCity] = useState(league.city ?? '');

  const nextName = name.trim();
  const nextCity = city.trim() || null;
  const nameChanged = name !== league.name && nextName !== league.name;
  const cityChanged = city !== (league.city ?? '') && nextCity !== league.city;
  const nameError = !nameChanged ? null
    : !nextName ? 'Name is required.'
    : !isValidLeagueName(nextName) ? LEAGUE_NAME_ERROR
    : null;

  return (
    <ActionDialog
      idPrefix="site-league-edit"
      thing="league"
      title={`Edit ${titleName(league)}`}
      description="Fix the league's name or city. Organizers see the change right away."
      submitLabel="Save changes"
      valid={(nameChanged || cityChanged) && !nameError}
      onClose={onClose}
      onDone={onDone}
      onReload={onReload}
      onAccessLost={onAccessLost}
      onSubmit={async ({ reason }) => {
        await siteAdminFetch<SiteLeagueRow>(leagueUrl(league), {
          method: 'PATCH',
          json: {
            ...(nameChanged && { name: nextName }),
            ...(cityChanged && { city: nextCity }),
            expected: { name: league.name, city: league.city },
            reason,
          },
        });
        return { title: 'League updated' };
      }}
    >
      {(submitting) => (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="site-league-edit-name">Name</Label>
            <Input
              id="site-league-edit-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={NAME_MAX}
              autoComplete="off"
              disabled={submitting}
              aria-invalid={nameError ? true : undefined}
              aria-describedby={nameError ? 'site-league-edit-name-error' : undefined}
            />
            {nameError && (
              <p id="site-league-edit-name-error" className="text-sm text-destructive">
                {nameError}
              </p>
            )}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="site-league-edit-city">City (optional)</Label>
            <Input
              id="site-league-edit-city"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              maxLength={CITY_MAX}
              autoComplete="off"
              disabled={submitting}
            />
          </div>
        </div>
      )}
    </ActionDialog>
  );
}

export function TransferOwnerDialog({ league, onClose, onDone, onReload, onAccessLost }: LeagueDialogProps) {
  const [email, setEmail] = useState('');
  const next = email.trim();
  const emailValid = EMAIL_PATTERN.test(next);
  const isCurrent = league.owner?.email != null && league.owner.email.toLowerCase() === next.toLowerCase();

  return (
    <ActionDialog
      idPrefix="site-league-owner"
      thing="league"
      lookup
      title={`Transfer ownership of ${titleName(league)}?`}
      description={
        league.owner
          ? `${accountLabel(league.owner)} becomes an admin and keeps access. ${league.subscribed ? "The current owner's subscription stays with them. The league stops using it. " : ''}The new owner must already have an account. You can't make yourself the owner. After the transfer, the new owner's plan decides whether nights can be added.`
          : "The new owner must already have an account. You can't make yourself the owner. After the transfer, the new owner's plan decides whether nights can be added."
      }
      submitLabel="Transfer ownership"
      confirmation={{ expected: league.name, label: 'League name' }}
      valid={emailValid && !isCurrent}
      onClose={onClose}
      onDone={onDone}
      onReload={onReload}
      onAccessLost={onAccessLost}
      onSubmit={async ({ reason, confirmation }) => {
        await siteAdminFetch<SiteLeagueRow>(`${leagueUrl(league)}/owner`, {
          method: 'POST',
          json: { email: next, reason, confirmName: confirmation },
        });
        return { title: 'Ownership transferred', description: league.name };
      }}
    >
      {(submitting) => (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="site-league-owner-email">New owner&apos;s email</Label>
          <Input
            id="site-league-owner-email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            disabled={submitting}
            aria-describedby={isCurrent ? 'site-league-owner-email-error' : undefined}
          />
          {isCurrent && (
            <p id="site-league-owner-email-error" className="text-sm text-destructive">
              That account already owns this league.
            </p>
          )}
        </div>
      )}
    </ActionDialog>
  );
}

export function DeleteLeagueDialog({ league, onClose, onDone, onReload, onAccessLost }: LeagueDialogProps) {
  return (
    <ActionDialog
      idPrefix="site-league-delete"
      thing="league"
      title={`Delete ${titleName(league)}?`}
      description={`This removes the league and its ${plural(league.eventCount, 'event')}, rosters, scores and results for its owner and every admin. You can restore it from Deleted.`}
      submitLabel="Delete league"
      destructive
      confirmation={{ expected: league.name, label: 'League name' }}
      onClose={onClose}
      onDone={onDone}
      onReload={onReload}
      onAccessLost={onAccessLost}
      onSubmit={async ({ reason, confirmation }) => {
        await siteAdminFetch<{ deleted: true }>(leagueUrl(league), {
          method: 'DELETE',
          json: { reason, confirmName: confirmation },
        });
        return { title: 'League deleted', description: league.name };
      }}
    />
  );
}

export const VERIFICATION_EXPLAINER =
  "Frames from verified leagues count toward pool seeding in other leagues when putted within 1 ft of that event's distance.";

export function VerifyLeagueDialog({
  league,
  onClose,
  onDone,
  onReload,
  onAccessLost,
  onUpdated,
}: LeagueDialogProps & { onUpdated: (league: SiteLeagueRow) => void }) {
  const verify = !league.historyVerified;
  return (
    <ActionDialog
      idPrefix="site-league-verify"
      thing="league"
      title={verify ? `Verify history of ${titleName(league)}?` : `Remove verification from ${titleName(league)}?`}
      description={
        verify
          ? `${VERIFICATION_EXPLAINER} The league's own pools are unaffected.`
          : "Its frames stop counting toward pool seeding in other leagues. The league's own pools are unaffected."
      }
      submitLabel={verify ? 'Verify history' : 'Remove verification'}
      onClose={onClose}
      onDone={onDone}
      onReload={onReload}
      onAccessLost={onAccessLost}
      onSubmit={async ({ reason }) => {
        const { league: updated } = await siteAdminFetch<{ success: true; league: SiteLeagueRow }>(
          `${leagueUrl(league)}/verification`,
          { method: 'PUT', json: { historyVerified: verify, reason } }
        );
        onUpdated(updated);
        return { title: verify ? 'League history verified' : 'League verification removed', description: league.name };
      }}
    />
  );
}

type AdminStep = { kind: 'list' } | { kind: 'remove'; admin: SiteLeagueAdmin };

/** Lists the league's admins; adding or removing one is its own audited write, so the dialog stays open. */
export function LeagueAdminsDialog({ league, onClose, onDone, onReload, onAccessLost }: LeagueDialogProps) {
  const recheck = useAccessRecheck();
  const { toast } = useToast();
  const mounted = useMountedRef();
  const [step, setStep] = useState<AdminStep>({ kind: 'list' });
  const [email, setEmail] = useState('');
  const [reason, setReason] = useState<SiteAdminReason | ''>('');
  const [error, setError] = useState<WriteError | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const next = email.trim();
  const emailValid = EMAIL_PATTERN.test(next);
  const already = league.admins.some((admin) => admin.email?.toLowerCase() === next.toLowerCase());

  const run = async (write: () => Promise<WriteNotice>, lookup = false) => {
    if (submittingRef.current || reason === '') return;
    submittingRef.current = true;
    setSubmitting(true);
    setError(null);
    try {
      const notice = await write();
      if (!mounted.current) return;
      toast(notice);
      setReason('');
      setStep({ kind: 'list' });
      await onDone();
    } catch (failure) {
      if (!mounted.current) return;
      if (await recheck(failure)) {
        onAccessLost();
        return;
      }
      if (!mounted.current) return;
      setError(writeErrorOf(failure, 'league', { lookup }));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const add = (event: React.FormEvent) => {
    event.preventDefault();
    if (!emailValid || already || reason === '') return;
    return run(async () => {
      await siteAdminFetch<SiteLeagueRow>(`${leagueUrl(league)}/admins`, {
        method: 'POST',
        json: { email: next, reason },
      });
      if (mounted.current) setEmail('');
      return { title: 'League admin added', description: league.name };
    }, true);
  };

  const remove = (admin: SiteLeagueAdmin) =>
    run(async () => {
      await siteAdminFetch<SiteLeagueRow>(`${leagueUrl(league)}/admins/${encodeURIComponent(admin.userId)}`, {
        method: 'DELETE',
        json: { reason },
      });
      return { title: 'League admin removed', description: league.name };
    });

  const changeStep = (nextStep: AdminStep) => {
    setStep(nextStep);
    setReason('');
    setError(null);
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !submittingRef.current) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Admins of {titleName(league)}</DialogTitle>
          <DialogDescription>
            Admins can run every event in this league. To change the owner, use Transfer.
          </DialogDescription>
        </DialogHeader>

        {step.kind === 'remove' ? (
          <form
            className="flex flex-col gap-4"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              void remove(step.admin);
            }}
          >
            <p className="text-sm">
              Remove <span className="font-semibold break-all">{accountLabel(step.admin)}</span> as an admin? They lose
              access to this league right away.
            </p>
            <ReasonSelect id="site-league-admin-remove-reason" value={reason} onChange={setReason} disabled={submitting} />
            <WriteErrorNotice error={error} disabled={submitting} onReload={() => { onClose(); onReload(); }} />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => changeStep({ kind: 'list' })} disabled={submitting}>
                Back
              </Button>
              <Button type="submit" variant="destructive" disabled={reason === '' || submitting}>
                {submitting && <Loader2 className="animate-spin" aria-hidden="true" />}
                Remove admin
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <div className="flex flex-col gap-4">
            <ul aria-label="League admins" className="flex flex-col divide-y rounded-lg border">
              {league.admins.length === 0 && <li className="px-3 py-2.5 text-sm text-muted-foreground">No admins</li>}
              {league.admins.map((admin) => (
                <li key={admin.userId} className="flex min-h-12 items-center gap-2 px-3 py-2">
                  <span className="min-w-0 flex-1 text-sm break-all">{accountLabel(admin)}</span>
                  {admin.role === 'owner' ? (
                    <StatusBadge tone="neutral" className="bg-foreground text-background">
                      Owner
                    </StatusBadge>
                  ) : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:text-destructive"
                      onClick={() => changeStep({ kind: 'remove', admin })}
                      disabled={submitting}
                      aria-label={`Remove ${accountLabel(admin)}`}
                    >
                      <UserMinus aria-hidden="true" />
                      Remove
                    </Button>
                  )}
                </li>
              ))}
            </ul>

            <form onSubmit={add} className="flex flex-col gap-3 border-t pt-4" noValidate aria-label="Add a league admin">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="site-league-admin-email">Add an admin by email</Label>
                <Input
                  id="site-league-admin-email"
                  type="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setError(null);
                  }}
                  placeholder="name@example.com"
                  autoComplete="off"
                  spellCheck={false}
                  disabled={submitting}
                  aria-describedby="site-league-admin-email-help"
                />
                <p id="site-league-admin-email-help" className="text-xs text-muted-foreground">
                  {already ? 'That account is already on this league.' : 'They need an existing account. You can’t add yourself.'}
                </p>
              </div>
              <ReasonSelect id="site-league-admin-add-reason" value={reason} onChange={setReason} disabled={submitting} />
              <WriteErrorNotice error={error} disabled={submitting} onReload={() => { onClose(); onReload(); }} />
              <DialogFooter>
                <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
                  Done
                </Button>
                <Button type="submit" disabled={!emailValid || already || reason === '' || submitting}>
                  {submitting ? <Loader2 className="animate-spin" aria-hidden="true" /> : <UserPlus aria-hidden="true" />}
                  Add admin
                </Button>
              </DialogFooter>
            </form>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
