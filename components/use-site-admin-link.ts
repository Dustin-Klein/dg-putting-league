"use client";

import { useEffect, useState } from "react";
import type { SiteAdminAccess } from "@/lib/types/site-admin";

export const SITE_ADMIN_HREF = "/admin/site";

interface AccessCheck {
  promise: Promise<boolean>;
  controller: AbortController;
  subscribers: number;
}

// Only in-flight requests are shared; entries are removed on settle so nothing is cached.
const inFlight = new Map<string, AccessCheck>();

function joinAccessCheck(userId: string): { promise: Promise<boolean>; leave: () => void } {
  let check = inFlight.get(userId);
  if (!check) {
    const controller = new AbortController();
    const created: AccessCheck = {
      controller,
      subscribers: 0,
      promise: fetch("/api/site-admin/access", { cache: "no-store", signal: controller.signal })
        .then((response) => (response.ok ? (response.json() as Promise<SiteAdminAccess>) : null))
        .then((access) => access?.isSiteAdmin === true)
        // Aborted or offline: keep the link hidden.
        .catch(() => false)
        .finally(() => {
          if (inFlight.get(userId) === created) inFlight.delete(userId);
        }),
    };
    inFlight.set(userId, created);
    check = created;
  }
  const joined = check;
  joined.subscribers += 1;
  let left = false;
  return {
    promise: joined.promise,
    leave: () => {
      if (left) return;
      left = true;
      joined.subscribers -= 1;
      if (joined.subscribers === 0 && inFlight.get(userId) === joined) {
        inFlight.delete(userId);
        joined.controller.abort();
      }
    },
  };
}

/**
 * Whether to show the Site admin link for the signed-in user. Anonymous visitors never
 * call the endpoint, concurrent callers for the same user share one request, and the
 * answer is keyed to the user id so it can't carry over to another account in the same tab.
 */
export function useSiteAdminLink(userId: string | null | undefined): boolean {
  const [result, setResult] = useState<{ userId: string; show: boolean } | null>(null);

  useEffect(() => {
    if (!userId) return;
    let active = true;
    const { promise, leave } = joinAccessCheck(userId);
    promise.then((show) => {
      if (active) setResult({ userId, show });
    });
    return () => {
      active = false;
      leave();
    };
  }, [userId]);

  return Boolean(userId) && result !== null && result.userId === userId && result.show;
}
