import 'server-only';
import type { User } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { _getDb, type Db } from '@/lib/db/client';
import { UnauthorizedError, ForbiddenError, NotFoundError, InvalidAccessCodeError } from '@/lib/errors';
import { getLeagueAdminRole, getLeagueById, isAnyLeagueAdmin } from '@/lib/repositories/league-repository.db';
import {
  getEventAccess,
  getEventByAccessCode,
  type AccessCodeEvent,
  type EventAccess,
} from '@/lib/repositories/event-repository.db';
import { normalizeAccessCode } from '@/lib/utils/access-code';
import { isUuid } from '@/lib/utils/uuid';
import { isSiteAdmin as hasSiteGrant } from '@/lib/repositories/site-admin-repository.db';
import type { SiteAdminAccess } from '@/lib/types/site-admin';
import { isPubliclyVisible, type EventVisibilityScope } from './visibility';

export type { Db } from '@/lib/db/client';
export type { AccessCodeEvent, EventAccess } from '@/lib/repositories/event-repository.db';

export async function requireAuthenticatedUser() {
    const supabase = await createClient();

    const {
        data: { user },
        error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
        throw new UnauthorizedError('Authentication required');
    }

    return user;
}

/** A viewer's effective site access is server-derived and never taken from metadata. */
export async function getViewer() {
    const session = await viewerSession();
    return session ? { id: session.user.id, isSiteAdmin: session.isSiteAdmin } : null;
}

/** A UI session boundary only. Never use this identity to authorize data. */
export async function getAdminSessionIdentity(): Promise<{ userId: string; sessionId: string } | null> {
    const { auth } = await createClient();
    const { data, error } = await auth.getClaims();
    const claims = data?.claims;
    if (error || !claims || claims.is_anonymous || !isUuid(claims.sub) || !isUuid(claims.session_id)) return null;
    return { userId: claims.sub, sessionId: claims.session_id };
}

export async function requireLeagueAdmin(leagueId: string) {
    const { user, isSiteAdmin } = await authorizeLeagueAdmin(leagueId);
    return { user, isAdmin: true, isSiteAdmin };
}

// ---------------------------------------------------------------------------
// Authorization → direct Postgres connection. These are the only way services
// obtain a Db, which bypasses RLS, after the relevant authorization check.
// ---------------------------------------------------------------------------

async function authorizeLeagueAccess(leagueId: string, ownerOnly: boolean, forbiddenMessage: string) {
    const session = await authorizeAuthenticated();
    const { pg, user, isSiteAdmin } = session;
    if (!isUuid(leagueId)) throw new ForbiddenError(forbiddenMessage);
    if (isSiteAdmin) {
        // Site access has no league FK to prove the target actually exists.
        if (!await getLeagueById(pg, leagueId)) throw new NotFoundError('League not found');
    } else {
        const role = await getLeagueAdminRole(pg, leagueId, user.id);
        if (!role || (ownerOnly && role !== 'owner')) throw new ForbiddenError(forbiddenMessage);
    }
    return session;
}

export function authorizeLeagueAdmin(leagueId: string) {
    return authorizeLeagueAccess(leagueId, false, 'Insufficient permissions');
}

/** Owner-level permissions, including site access. Never fabricates an owner role. */
export function authorizeLeagueOwner(
    leagueId: string,
    forbiddenMessage = 'Only a league owner or site administrator can perform this action'
) {
    return authorizeLeagueAccess(leagueId, true, forbiddenMessage);
}

export async function authorizeEventAdmin(
    eventId: string
): Promise<{ user: User; event: EventAccess; pg: Db }> {
    const { user, pg, isSiteAdmin } = await authorizeAuthenticated();
    const event = isUuid(eventId) ? await getEventAccess(pg, eventId, user.id) : null;
    if (!event) throw new ForbiddenError('Event not found');
    if (!event.admin_role && !isSiteAdmin) throw new ForbiddenError('Insufficient permissions');
    return { user, event, pg };
}

/** Shared operations such as player creation also work before the first league exists. */
export async function authorizeAnyLeagueAdmin(): Promise<{ user: User; pg: Db }> {
    const { user, pg, isSiteAdmin } = await authorizeAuthenticated();
    if (!isSiteAdmin && !(await isAnyLeagueAdmin(pg, user.id))) {
        throw new ForbiddenError('Only league admins can perform this action');
    }
    return { user, pg };
}

/**
 * Require an authenticated user who may create a new league.
 * Today any signed-in user may create a league (they become its owner).
 */
export async function authorizeLeagueCreation(): Promise<{ user: User; pg: Db }> {
    const user = await requireAuthenticatedUser();
    return { user, pg: _getDb() };
}

/** Scope reads to the user's own records unless verified site access permits more. */
export async function authorizeAuthenticated() {
    const session = await viewerSession();
    if (!session) throw new UnauthorizedError('Authentication required');
    return { user: session.user, pg: session.pg, isSiteAdmin: session.isSiteAdmin };
}

/**
 * Database access for reads that anyone may make. `pg` bypasses RLS: before
 * returning event-scoped data, check it with `lib/services/auth/visibility.ts`
 * (or use `authorizeEventView`). Only data that is public for every row
 * (leagues, players without email, placements) may be returned unchecked.
 */
export function authorizePublicRead(): { pg: Db } {
    return { pg: _getDb() };
}

/**
 * Site admins and the local league admins may read all phases. Other viewers
 * need a publicly visible `scope` (see visibility.ts).
 * Throws NotFoundError otherwise, so private events don't reveal they exist.
 */
export async function authorizeEventView(
    eventId: string,
    scope: EventVisibilityScope = 'event'
): Promise<{ user: User | null; event: EventAccess; isAdmin: boolean; pg: Db }> {
    const pg = _getDb();
    if (!isUuid(eventId)) {
        throw new NotFoundError('Event not found');
    }

    const session = await viewerSession();
    const user = session?.user ?? null;
    const event = await getEventAccess(pg, eventId, user?.id ?? null);
    if (!event) {
        throw new NotFoundError('Event not found');
    }

    const isAdmin = event.admin_role !== null || session?.isSiteAdmin === true;
    if (!isAdmin && !isPubliclyVisible(event, scope)) {
        throw new NotFoundError('Event not found');
    }

    return { user, event, isAdmin, pg };
}

export type AccessCodeMode = 'bracket' | 'qualification';

function eventAcceptsMode(event: AccessCodeEvent, mode: AccessCodeMode): boolean {
    if (mode === 'bracket') {
        return event.status === 'bracket';
    }
    return event.status === 'pre-bracket' && event.qualification_round_enabled;
}

/**
 * Authorize a public scorer by event access code.
 *
 * The code is normalized and matched exactly (never with LIKE). When `mode` is
 * given, the event must currently accept that kind of scoring.
 */
export async function authorizeAccessCode(
    accessCode: string,
    opts: { mode?: AccessCodeMode } = {}
): Promise<{ event: AccessCodeEvent; pg: Db }> {
    const notFoundMessage =
        opts.mode === 'bracket'
            ? 'Invalid access code or event is not in bracket play'
            : opts.mode === 'qualification'
                ? 'Invalid access code or event is not accepting qualification scores'
                : 'Invalid access code';

    const normalized = normalizeAccessCode(accessCode);
    if (!normalized) {
        throw new InvalidAccessCodeError(notFoundMessage);
    }

    const pg = _getDb();
    const event = await getEventByAccessCode(pg, normalized);

    if (!event) {
        throw new InvalidAccessCodeError(notFoundMessage);
    }

    // A real code for an event in the wrong state: same message, but not counted
    // as a failed guess by the rate limiter.
    if (opts.mode && !eventAcceptsMode(event, opts.mode)) {
        throw new NotFoundError(notFoundMessage);
    }

    return { event, pg };
}

/**
 * Use a single Supabase client for the live user and the verified claims. Only
 * the setup screen needs to know about an unverified grant. Ordinary users
 * without a TOTP factor incur no extra claims or membership queries.
 */
async function viewerSession(includeEnrollment = false) {
    const { auth } = await createClient();
    const { data: { user }, error } = await auth.getUser();
    if (error || !user) return null;

    const pg = _getDb();
    let verified = false;
    if (!user.is_anonymous && user.factors?.some(f => f.factor_type === 'totp' && f.status === 'verified')) {
        const { data, error: claimsError } = await auth.getClaims();
        const claims = data?.claims;
        verified = !claimsError && claims?.sub === user.id && claims.aal === 'aal2'
            && Array.isArray(claims.amr) && claims.amr.some(entry => {
                const method = typeof entry === 'string' ? entry : entry?.method;
                return method === 'totp' || method === 'mfa/totp';
            });
    }
    // Always resolve the grant from Postgres after verification. Revocation
    // takes effect on the next operation even when the JWT is still valid.
    const member = !user.is_anonymous && (verified || includeEnrollment) && await hasSiteGrant(pg, user.id);
    return { user, pg, member, isSiteAdmin: member && verified };
}

/** For navigation and MFA setup only. Never expose a Db or another account here. */
export async function getSiteAdminAccess(): Promise<SiteAdminAccess> {
    const session = await viewerSession(true);
    return { isSiteAdmin: session?.member ?? false, aal2: session?.isSiteAdmin ?? false };
}

export async function authorizeSiteAdmin(): Promise<{ user: User; pg: Db }> {
    const { user, pg, isSiteAdmin } = await authorizeAuthenticated();
    if (!isSiteAdmin) throw new ForbiddenError();
    return { user, pg };
}
