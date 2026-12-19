'use client';

import { useState } from 'react';
import type { SiteEventRow } from '@/lib/types/site-admin';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatShortDate } from '@/lib/utils/date-utils';
import { siteAdminFetch } from './site-admin-api';
import { ActionDialog } from './oversight-shared';

interface EventDialogProps {
  event: SiteEventRow;
  onClose: () => void;
  onDone: () => Promise<void> | void;
  onReload: () => void;
  onAccessLost: () => void;
}

const eventUrl = (event: SiteEventRow) => `/api/site-admin/events/${encodeURIComponent(event.id)}`;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const LOCATION_MAX = 200;

export const EDITABLE_STATUSES: SiteEventRow['status'][] = ['created', 'pre-bracket'];

function eventLabel(event: SiteEventRow) {
  return `${event.leagueName} · ${formatShortDate(event.eventDate)}${event.linkType === 'second_chance' ? ' · Second chance' : ''}`;
}

export function EditEventDialog({ event: opened, onClose, onDone, onReload, onAccessLost }: EventDialogProps) {
  // The row as it was when the editor opened: a refresh landing meanwhile must not change the patch or `expected`.
  const [event] = useState(opened);
  const [date, setDate] = useState(event.eventDate);
  const [location, setLocation] = useState(event.location ?? '');

  const nextLocation = location.trim() || null;
  const dateChanged = date !== event.eventDate;
  const locationChanged = location !== (event.location ?? '') && nextLocation !== event.location;
  const dateError = dateChanged && !DATE_PATTERN.test(date) ? 'Enter a valid date.' : null;

  return (
    <ActionDialog
      idPrefix="site-event-edit"
      thing="event"
      title="Edit event"
      description={`${eventLabel(event)}. Only events that haven't started their bracket can be changed here.`}
      submitLabel="Save changes"
      valid={(dateChanged || locationChanged) && !dateError}
      onClose={onClose}
      onDone={onDone}
      onReload={onReload}
      onAccessLost={onAccessLost}
      onSubmit={async ({ reason }) => {
        await siteAdminFetch<SiteEventRow>(eventUrl(event), {
          method: 'PATCH',
          json: {
            ...(dateChanged && { event_date: date }),
            ...(locationChanged && { location: nextLocation }),
            expected: { event_date: event.eventDate, location: event.location },
            reason,
          },
        });
        return { title: 'Event updated' };
      }}
    >
      {(submitting) => (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="site-event-edit-date">Date</Label>
            <Input
              id="site-event-edit-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              disabled={submitting}
              aria-invalid={dateError ? true : undefined}
              aria-describedby={dateError ? 'site-event-edit-date-error' : undefined}
            />
            {dateError && (
              <p id="site-event-edit-date-error" className="text-sm text-destructive">
                {dateError}
              </p>
            )}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="site-event-edit-location">Location (optional)</Label>
            <Input
              id="site-event-edit-location"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              maxLength={LOCATION_MAX}
              autoComplete="off"
              disabled={submitting}
            />
          </div>
        </div>
      )}
    </ActionDialog>
  );
}

export function DeleteEventDialog({ event, onClose, onDone, onReload, onAccessLost }: EventDialogProps) {
  return (
    <ActionDialog
      idPrefix="site-event-delete"
      thing="event"
      title="Delete this event?"
      description={`${eventLabel(event)}. This removes the event and its players, matches, scores and results. A linked second chance that hasn't started is deleted with it. Only a site admin can recover it, and only in an emergency.`}
      submitLabel="Delete event"
      destructive
      confirmation={{ expected: event.eventDate, label: 'Event date' }}
      onClose={onClose}
      onDone={onDone}
      onReload={onReload}
      onAccessLost={onAccessLost}
      onSubmit={async ({ reason, confirmation }) => {
        await siteAdminFetch<{ deleted: true }>(eventUrl(event), {
          method: 'DELETE',
          json: { reason, confirmDate: confirmation },
        });
        return { title: 'Event deleted', description: eventLabel(event) };
      }}
    />
  );
}
