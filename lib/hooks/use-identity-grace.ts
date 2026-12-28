import { useEffect, useState } from 'react';

export const IDENTITY_GRACE_MS = 500;

/**
 * Whether a page can stop holding `load` back for the viewer's identity: `useMyPlayer` has
 * settled, or 500 ms have passed since the load arrived. Pass a new object for each load. This
 * can turn false again when identity reloads, so act on the first true per load.
 */
export function useIdentityGrace(load: object | null, identityLoading: boolean): boolean {
  const [expired, setExpired] = useState<object | null>(null);

  useEffect(() => {
    if (!load) return;
    const timer = setTimeout(() => setExpired(load), IDENTITY_GRACE_MS);
    return () => clearTimeout(timer);
  }, [load]);

  return load !== null && (!identityLoading || expired === load);
}
