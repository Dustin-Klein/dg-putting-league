'use client';

import { Loader2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';

const NOTE_LIMIT = 500;

interface ReportDialogProps {
  open: boolean;
  busy: boolean;
  error: ReactNode;
  email?: string;
  /** The other player this account already reported; sending replaces that report. */
  replaces?: string;
  note: string;
  onNoteChange: (note: string) => void;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus: (event: Event) => void;
  onSend: () => void;
}

export function ReportDialog({
  open,
  busy,
  error,
  email,
  replaces,
  note,
  onNoteChange,
  onOpenChange,
  onCloseAutoFocus,
  onSend,
}: ReportDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <DialogHeader>
          <DialogTitle>Is this you?</DialogTitle>
          <DialogDescription>
            This profile is already claimed. If it&apos;s yours, send a report and a site admin will review it.
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-w-0 flex-col gap-2">
          <Label htmlFor="report-note">How can we tell it&apos;s you?</Label>
          <Textarea
            id="report-note"
            aria-describedby="report-note-visibility"
            rows={4}
            maxLength={NOTE_LIMIT}
            value={note}
            onChange={(event) => onNoteChange(event.target.value)}
            readOnly={busy}
          />
          <div className="flex items-start justify-between gap-3 text-sm text-muted-foreground">
            <p id="report-note-visibility" className="min-w-0 wrap-anywhere">
              A site admin will see this note and your account email{email && ` (${email})`}.
            </p>
            <span className="shrink-0 tabular-nums">
              {note.length}/{NOTE_LIMIT}
            </span>
          </div>
        </div>
        {replaces && <p className="min-w-0 text-sm wrap-anywhere">This replaces your report for {replaces}.</p>}
        {error}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button
            onClick={onSend}
            disabled={!note.trim()}
            // Not `disabled`, which would drop focus out of the dialog; the caller ignores repeats.
            aria-disabled={busy}
            className="aria-disabled:opacity-50"
          >
            {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
            Send report
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
