import { useEffect, useState } from 'react';

export const PARTNER_CODE_RETRY_MS = 30_000;

/** The code of the event sharing this one's lanes. Admin pages only. Reads nothing without a `partnerId`. */
export function usePartnerAccessCode(eventId: string | null, partnerId: string | null): string | null {
  const [answer, setAnswer] = useState<{ partnerId: string; code: string | null } | null>(null);

  useEffect(() => {
    if (!eventId || !partnerId) return;
    const controller = new AbortController();
    let retry: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      try {
        const response = await fetch(`/api/event/${eventId}/partner-access-code`, { signal: controller.signal });
        if (!response.ok) throw new Error('Failed to load the access code');
        const { access_code }: { access_code: string | null } = await response.json();
        if (!controller.signal.aborted) setAnswer({ partnerId, code: access_code });
      } catch {
        if (!controller.signal.aborted) retry = setTimeout(load, PARTNER_CODE_RETRY_MS);
      }
    };
    void load();
    return () => {
      controller.abort();
      clearTimeout(retry);
    };
  }, [eventId, partnerId]);

  return partnerId && answer?.partnerId === partnerId ? answer.code : null;
}
