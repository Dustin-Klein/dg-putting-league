import { normalizeAccessCode } from './access-code';
import { safeStorageGet, safeStorageRemove, safeStorageSet } from './safe-storage';

export interface ScoringSession {
  code: string;
  location: string | null;
  eventDate: string | null;
}

/** The code this tab scores with. Per tab, so two tabs can score two events. */
const TAB_CODE_KEY = 'scoring_access_code';
/** Code, event details and expiry, as JSON. In localStorage it is the device's last code. */
const SESSION_KEY = 'scoring_session';
export const SCORING_SESSION_TTL_MS = 12 * 60 * 60 * 1000;

// Reading window.localStorage or window.sessionStorage itself throws when site data is blocked.
function getStorage(name: 'localStorage' | 'sessionStorage'): Storage | null {
  try {
    return window[name];
  } catch {
    return null;
  }
}

const isSameCode = (a: string, b: string) => normalizeAccessCode(a) === normalizeAccessCode(b);
const stringOrNull = (value: unknown) => (typeof value === 'string' ? value : null);

function parseSession(raw: string): ScoringSession | null {
  try {
    const { code, location, eventDate, expiresAt } = JSON.parse(raw);
    if (typeof code !== 'string' || !code.trim()) return null;
    if (typeof expiresAt !== 'number' || expiresAt <= Date.now()) return null;
    const date = stringOrNull(eventDate);
    return {
      code,
      location: stringOrNull(location),
      eventDate: date && /^\d{4}-\d{2}-\d{2}$/.test(date) && !isNaN(Date.parse(date)) ? date : null,
    };
  } catch {
    return null;
  }
}

/** The stored session; an expired or malformed one is removed. */
function readStored(storage: Storage | null): ScoringSession | null {
  if (!storage) return null;
  const raw = safeStorageGet(storage, SESSION_KEY);
  if (raw === null) return null;
  const session = parseSession(raw);
  if (!session) safeStorageRemove(storage, SESSION_KEY);
  return session;
}

/** Makes this the tab's and the device's code, for another 12 hours on the device. */
export function rememberScoringSession(session: ScoringSession): void {
  const record = JSON.stringify({ ...session, expiresAt: Date.now() + SCORING_SESSION_TTL_MS });
  const tab = getStorage('sessionStorage');
  const device = getStorage('localStorage');
  if (tab) {
    safeStorageSet(tab, TAB_CODE_KEY, session.code);
    safeStorageSet(tab, SESSION_KEY, record);
  }
  if (device) safeStorageSet(device, SESSION_KEY, record);
}

/** The tab's own code, or else the device's last one, which then becomes the tab's. */
export function readScoringSession(): ScoringSession | null {
  const tab = getStorage('sessionStorage');
  const device = getStorage('localStorage');
  const tabCode = tab && safeStorageGet(tab, TAB_CODE_KEY);
  const deviceSession = readStored(device);

  if (tabCode) {
    const details = [readStored(tab), deviceSession].find((s) => s && isSameCode(s.code, tabCode));
    return { code: tabCode, location: details?.location ?? null, eventDate: details?.eventDate ?? null };
  }

  if (deviceSession && tab && device) {
    safeStorageSet(tab, TAB_CODE_KEY, deviceSession.code);
    const raw = safeStorageGet(device, SESSION_KEY);
    if (raw !== null) safeStorageSet(tab, SESSION_KEY, raw);
  }
  return deviceSession;
}

/** Forgets this code in the tab and on the device; another event's code stays. */
export function forgetScoringCode(code: string): void {
  const tab = getStorage('sessionStorage');
  const device = getStorage('localStorage');
  if (tab) {
    const tabCode = safeStorageGet(tab, TAB_CODE_KEY);
    if (tabCode && isSameCode(tabCode, code)) {
      safeStorageRemove(tab, TAB_CODE_KEY);
      safeStorageRemove(tab, SESSION_KEY);
    }
  }
  const deviceSession = readStored(device);
  if (device && deviceSession && isSameCode(deviceSession.code, code)) {
    safeStorageRemove(device, SESSION_KEY);
  }
}
