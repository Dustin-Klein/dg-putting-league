'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, RefreshCw } from 'lucide-react';
import type { SiteAdminAccess, SiteAdminReason } from '@/lib/types/site-admin';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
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
  OVERSIGHT_REASONS,
  SELECT_CLASS,
  SiteAdminApiError,
  errorMessage,
  isAccessFailure,
  siteAdminFetch,
} from './site-admin-api';

/**
 * After a 401/403, rechecks role and MFA. When either is gone it sends the browser back to the
 * gate and returns true, so the caller drops its privileged data instead of showing an error.
 */
export function useAccessRecheck() {
  const router = useRouter();
  return useCallback(
    async (error: unknown): Promise<boolean> => {
      if (!isAccessFailure(error)) return false;
      try {
        const access = await siteAdminFetch<SiteAdminAccess>('/api/site-admin/access');
        if (access.isSiteAdmin && access.aal2) return false;
      } catch {
        // Can't confirm access: the gate decides.
      }
      router.replace('/admin/site');
      return true;
    },
    [router]
  );
}

/** False once unmounted, e.g. when the session boundary drops the page mid-write. */
export function useMountedRef() {
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  return mounted;
}

/** Success message for the global toaster. Never put account emails here. */
export interface WriteNotice {
  title: string;
  description?: string;
}

export interface WriteError {
  message: string;
  /** The page's copy may be out of date; offer a reload. */
  stale: boolean;
}

/** `lookup` marks writes that resolve an account by email, where a 404 means no such account. */
export function writeErrorOf(error: unknown, thing: string, { lookup = false }: { lookup?: boolean } = {}): WriteError {
  if (error instanceof SiteAdminApiError) {
    if (error.status === 400) {
      return {
        message: error.message === 'Invalid request' || error.message === 'Invalid request.' ? 'Check the form and try again.' : error.message,
        stale: false,
      };
    }
    if (error.status === 403) return { message: "You don't have permission to make this change.", stale: false };
    if (error.status === 404) {
      return { message: error.message || `This ${thing} no longer exists.`, stale: !lookup };
    }
    // Details describe what to fix in place; a reload would lose what was entered.
    if (error.status === 409) return { message: error.message, stale: !error.details };
    if (error.status === 429) return { message: 'Too many requests. Wait a minute and try again.', stale: false };
  }
  return { message: errorMessage(error), stale: false };
}

export interface ReasonOption<R extends string> {
  value: R;
  label: string;
}

export function ReasonSelect<R extends string = SiteAdminReason>({
  id,
  value,
  onChange,
  disabled,
  reasons = OVERSIGHT_REASONS as unknown as ReasonOption<R>[],
}: {
  id: string;
  value: R | '';
  onChange: (value: R | '') => void;
  /** Defaults to the league and event reasons. */
  reasons?: ReasonOption<R>[];
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>Reason</Label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value as R | '')}
        className={SELECT_CLASS}
        disabled={disabled}
        required
      >
        <option value="">Choose a reason</option>
        {reasons.map((r) => (
          <option key={r.value} value={r.value}>
            {r.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function WriteErrorNotice({
  error,
  onReload,
  disabled,
}: {
  error: WriteError | null;
  onReload?: () => void;
  disabled?: boolean;
}) {
  if (!error) return null;
  return (
    <div className="flex flex-col items-start gap-2">
      <p role="alert" className="text-sm text-destructive">
        {error.message}
      </p>
      {error.stale && onReload && (
        <Button type="button" variant="outline" size="sm" onClick={onReload} disabled={disabled}>
          <RefreshCw aria-hidden="true" />
          Reload
        </Button>
      )}
    </div>
  );
}

/** Legacy names can carry spaces that are invisible when rendered but must be typed. */
export function whitespaceNote(value: string): string | null {
  const notes = [
    /^\s/.test(value) && 'leading',
    /\s$/.test(value) && 'trailing',
    /\S\s{2,}\S/.test(value) && 'double',
  ].filter(Boolean);
  if (notes.length === 0) return null;
  const list = notes.length === 1 ? notes[0] : `${notes.slice(0, -1).join(', ')} and ${notes.at(-1)}`;
  return `It includes ${list} spaces, shown inside the quotes.`;
}

export interface Confirmation {
  /** What the person must type, shown in the label. */
  expected: string;
  label: string;
}

/**
 * One audited write: a reason, an optional typed confirmation, and server errors in place.
 * Mount it with a key per target so each opening starts clean.
 */
export function ActionDialog<R extends string = SiteAdminReason>({
  idPrefix,
  title,
  description,
  thing,
  lookup,
  submitLabel,
  destructive = false,
  confirmation,
  reasons,
  valid = true,
  blocked,
  children,
  onSubmit,
  onDone,
  onClose,
  onReload,
  onAccessLost,
}: {
  idPrefix: string;
  title: string;
  description: React.ReactNode;
  /** What the write acts on, such as "league", for error messages. */
  thing: string;
  lookup?: boolean;
  submitLabel: string;
  destructive?: boolean;
  confirmation?: Confirmation;
  /** Defaults to the league and event reasons. */
  reasons?: ReasonOption<R>[];
  /** False while the dialog's own fields are incomplete or invalid. */
  valid?: boolean;
  /** Why saving is off until the dialog is reopened. Ignored mid-save, when the page may already show the result. */
  blocked?: string | null;
  children?: React.ReactNode | ((submitting: boolean) => React.ReactNode);
  onSubmit: (input: { reason: R; confirmation: string | undefined }) => Promise<WriteNotice | void>;
  /** After a successful write, with the dialog already closing. */
  onDone: () => void;
  onClose: () => void;
  onReload: () => void;
  /** The recheck found role or MFA gone: the page must drop its data now. */
  onAccessLost: () => void;
}) {
  const recheck = useAccessRecheck();
  const { toast } = useToast();
  const mounted = useMountedRef();
  const [reason, setReason] = useState<R | ''>('');
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<WriteError | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  // Radix returns focus only to a DialogTrigger, and this dialog is opened without one.
  const [opener] = useState(() => document.activeElement as HTMLElement | null);

  // Exact match, no trimming: the server compares the typed value as sent.
  const confirmed = !confirmation || (typed !== '' && typed === confirmation.expected);
  const stopped = submitting ? null : blocked;
  const canSubmit = valid && !stopped && reason !== '' && confirmed;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canSubmit || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setError(null);
    try {
      const notice = await onSubmit({ reason, confirmation: confirmation ? typed : undefined });
      if (!mounted.current) return;
      if (notice) toast(notice);
      onClose();
      onDone();
    } catch (failure) {
      if (!mounted.current) return;
      if (await recheck(failure)) {
        onAccessLost();
        return;
      }
      if (!mounted.current) return;
      setError(writeErrorOf(failure, thing, { lookup }));
      // Only a failure allows another submit: after a success the dialog can outlive this call by a render.
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next && !submittingRef.current) onClose();
      }}
    >
      <DialogContent
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          opener?.focus();
        }}
      >
        <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
          <DialogHeader>
            <DialogTitle className="wrap-anywhere">{title}</DialogTitle>
            <DialogDescription className="wrap-anywhere">{description}</DialogDescription>
          </DialogHeader>
          {typeof children === 'function' ? children(submitting) : children}
          <ReasonSelect id={`${idPrefix}-reason`} value={reason} onChange={setReason} reasons={reasons} disabled={submitting} />
          {confirmation && (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${idPrefix}-confirm`}>{confirmation.label}</Label>
              <p id={`${idPrefix}-confirm-value`} className="text-sm text-muted-foreground">
                Type{' '}
                <span className="font-mono font-semibold break-all whitespace-pre-wrap text-foreground">
                  &ldquo;{confirmation.expected}&rdquo;
                </span>{' '}
                exactly to confirm.
                {whitespaceNote(confirmation.expected) && <> {whitespaceNote(confirmation.expected)}</>}
              </p>
              <Input
                id={`${idPrefix}-confirm`}
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                autoComplete="off"
                spellCheck={false}
                disabled={submitting}
                aria-describedby={`${idPrefix}-confirm-value`}
              />
            </div>
          )}
          <WriteErrorNotice
            error={error}
            disabled={submitting}
            onReload={() => {
              onClose();
              onReload();
            }}
          />
          {stopped && (
            <p role="alert" className="text-sm text-destructive">
              {stopped}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant={destructive ? 'destructive' : 'default'}
              disabled={!canSubmit}
              // Not `disabled`, which would drop focus out of the dialog; submit ignores repeats.
              aria-disabled={submitting}
              className="aria-disabled:opacity-50"
            >
              {submitting && <Loader2 className="animate-spin" aria-hidden="true" />}
              {submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function plural(count: number, word: string) {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}
