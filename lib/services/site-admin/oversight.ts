import 'server-only';
import { lockEvent, lockLeagueOwner, type Tx } from '@/lib/db/tx';
import { BadRequestError, ConflictError, NotFoundError } from '@/lib/errors';
import { deleteOwnerComp, getOwnerComp, saveOwnerComp } from '@/lib/repositories/billing-repository.db';
import { getBracketProgressRows } from '@/lib/repositories/bracket-repository.db';
import * as eventRepo from '@/lib/repositories/event-repository.db';
import * as leagueRepo from '@/lib/repositories/league-repository.db';
import { appendSiteAudit } from '@/lib/repositories/site-admin-repository.db';
import * as oversight from '@/lib/repositories/site-oversight-repository.db';
import { billingEnforced } from '@/lib/services/billing/entitlements';
import { deleteEventTx, eventLabel } from '@/lib/services/event';
import { deleteLeagueTx, lockLeagueForDelete, parseLeagueName, verifyLeagueAccountTx } from '@/lib/services/league';
import type {
  SiteAdminAdd, SiteAdminReason, SiteEventDelete, SiteEventFilters, SiteEventRow, SiteEventUpdate,
  SiteLeagueDelete, SiteLeagueUpdate, SiteLeagueVerification, SiteOwnerCoverageUpdate, SiteOwnerList, SiteOwnerTransfer, SiteRestore,
} from '@/lib/types/site-admin';
import { matchProgress } from '@/lib/utils/event-progress';
import { restoreCopyTx } from './restore';
import { siteRead, siteWrite } from './transaction';

export function getSiteLeagues() {
  return siteRead(async tx => ({ leagues: await oversight.listSiteLeagues(tx) }));
}

export function getSiteOwners(): Promise<SiteOwnerList> {
  return siteRead(async tx => ({ limitsOn: billingEnforced(), owners: await oversight.listSiteOwners(tx) }));
}

export function getDeletedItems() {
  return siteRead(async tx => ({ items: await oversight.listDeletedItems(tx) }));
}

async function updatedLeague(tx: Tx, leagueId: string) {
  const [row] = await oversight.listSiteLeagues(tx, leagueId);
  if (!row) throw new NotFoundError('League not found.');
  return row;
}

function confirmLeague(name: string, confirmName: string) {
  if (name !== confirmName || !confirmName.trim()) throw new BadRequestError('League name does not match.');
}

function violatesConstraint(error: unknown, code: string, constraint: string) {
  const cause = ((error as Error)?.cause ?? error) as { code?: string; constraint_name?: string };
  return cause?.code === code && cause.constraint_name === constraint;
}

export function setLeagueVerification(leagueId: string, input: SiteLeagueVerification) {
  return siteWrite(async (tx, actorId) => {
    const current = await leagueRepo.lockLeagueForWrite(tx, leagueId);
    if (current.historyVerified !== input.historyVerified) {
      await oversight.updateSiteLeague(tx, leagueId, { history_verified: input.historyVerified });
      await appendSiteAudit(tx, {
        actorId, targetId: leagueId, targetLabel: current.name, subjectId: null,
        action: input.historyVerified ? 'verify_league_history' : 'unverify_league_history',
        reason: input.reason, changedFields: ['history_verified'],
      });
    }
    return { success: true, league: await updatedLeague(tx, leagueId) };
  });
}

export function setSiteOwnerCoverage(ownerId: string, { coverage, reason }: SiteOwnerCoverageUpdate) {
  return siteWrite(async (tx, actorId) => {
    if (!await leagueRepo.ownsAnyLeague(tx, ownerId)) throw new NotFoundError('This account no longer owns a league.');
    const current = await getOwnerComp(tx, ownerId);
    const changed = coverage ? !current || current.through !== coverage.through : current !== null;
    if (changed) {
      if (coverage) await saveOwnerComp(tx, ownerId, coverage, actorId);
      else await deleteOwnerComp(tx, ownerId);
      await appendSiteAudit(tx, {
        actorId, targetId: ownerId, targetLabel: null, subjectId: null,
        action: coverage ? 'set_owner_coverage' : 'remove_owner_coverage', reason, changedFields: ['coverage'],
      });
    }
    return { coverage };
  });
}

export function updateSiteLeague(leagueId: string, input: SiteLeagueUpdate) {
  return siteWrite(async (tx, actorId) => {
    const current = await leagueRepo.lockLeagueForWrite(tx, leagueId);
    const fields = ['name', 'city'] as const;
    if (fields.some(field => current[field] !== input.expected[field])) {
      throw new ConflictError('League details changed. Reload the league before saving.');
    }
    const patch = {
      name: input.name === undefined ? undefined : parseLeagueName(input.name),
      city: input.city,
    };
    const changedFields = fields.filter(field => patch[field] !== undefined && current[field] !== patch[field]);
    if (!changedFields.length) throw new BadRequestError('No changes to save.');
    try {
      await oversight.updateSiteLeague(tx, leagueId, patch);
    } catch (error) {
      if (violatesConstraint(error, '23505', 'leagues_name_city_key')) {
        throw new ConflictError('A league with this name and city already exists.');
      }
      throw error;
    }
    await appendSiteAudit(tx, {
      actorId, targetId: leagueId, targetLabel: current.name, subjectId: null,
      action: 'update_league', reason: input.reason, changedFields,
    });
    return updatedLeague(tx, leagueId);
  });
}

function assignLeagueRole(
  leagueId: string,
  input: (SiteAdminAdd & { role: 'admin' }) | (SiteOwnerTransfer & { role: 'owner' })
) {
  return siteWrite(async (tx, actorId) => {
    const league = await leagueRepo.lockLeagueForWrite(tx, leagueId);
    const transfer = input.role === 'owner';
    if (transfer) confirmLeague(league.name, input.confirmName);
    const subjectId = await leagueRepo.getUserIdByEmail(tx, input.email);
    if (!subjectId) throw new NotFoundError('No eligible account found with that email.');
    if (subjectId === actorId) throw new BadRequestError('You cannot assign yourself a league role.');

    const role = await leagueRepo.getLeagueAdminRole(tx, leagueId, subjectId);
    if (role === 'owner') throw new ConflictError('This account already owns the league.');
    if (role && !transfer) throw new ConflictError('This account already administers the league.');
    try {
      if (transfer) {
        await lockLeagueOwner(tx, leagueId);
        await oversight.setLeagueOwner(tx, leagueId, subjectId);
      } else {
        await leagueRepo.insertLeagueAdmin(tx, leagueId, subjectId, 'admin');
      }
    } catch (error) {
      if (violatesConstraint(error, '23503', 'league_admins_user_id_fkey')) {
        throw new NotFoundError('Account no longer exists.');
      }
      throw error;
    }
    await verifyLeagueAccountTx(tx, subjectId, input.email);
    await appendSiteAudit(tx, {
      actorId, targetId: leagueId, targetLabel: league.name, subjectId, reason: input.reason,
      action: transfer ? 'transfer_league_owner' : 'add_league_admin',
      changedFields: transfer ? ['owner'] : ['admins'],
    });
    return updatedLeague(tx, leagueId);
  });
}

export function transferSiteLeagueOwner(leagueId: string, input: SiteOwnerTransfer) {
  return assignLeagueRole(leagueId, { ...input, role: 'owner' });
}

export function addSiteLeagueAdmin(leagueId: string, input: SiteAdminAdd) {
  return assignLeagueRole(leagueId, { ...input, role: 'admin' });
}

export function removeSiteLeagueAdmin(leagueId: string, userId: string, reason: SiteAdminReason) {
  return siteWrite(async (tx, actorId) => {
    const subjectId = userId.toLowerCase();
    if (subjectId === actorId) throw new BadRequestError('You cannot remove yourself.');
    const league = await leagueRepo.lockLeagueForWrite(tx, leagueId);
    if (await leagueRepo.getLeagueAdminRole(tx, leagueId, subjectId) === 'owner') {
      throw new BadRequestError('Transfer ownership before removing the owner.');
    }
    if (!await leagueRepo.deleteLeagueAdmin(tx, leagueId, subjectId)) {
      throw new NotFoundError('League administrator not found.');
    }
    await appendSiteAudit(tx, {
      actorId, targetId: leagueId, targetLabel: league.name, subjectId, action: 'remove_league_admin', reason, changedFields: ['admins'],
    });
    return updatedLeague(tx, leagueId);
  });
}

export function deleteSiteLeague(leagueId: string, { confirmName, reason }: SiteLeagueDelete) {
  return siteWrite(async (tx, actorId) => {
    const league = await lockLeagueForDelete(tx, leagueId);
    confirmLeague(league.name, confirmName);
    await deleteLeagueTx(tx, league, actorId);
    await appendSiteAudit(tx, {
      actorId, targetId: league.leagueId, targetLabel: league.name, subjectId: null, action: 'delete_league', reason, changedFields: [],
    });
    return { deleted: true };
  });
}

async function eventRows(tx: Tx, filters: SiteEventFilters, eventId?: string): Promise<SiteEventRow[]> {
  const rows = await oversight.listSiteEvents(tx, filters, eventId);
  const progress = await getBracketProgressRows(tx, rows.map(row => row.id));
  return rows.map(({ doubleGrandFinal, ...event }) => {
    const bracket = progress.get(event.id);
    const counts = bracket ? matchProgress(bracket, doubleGrandFinal) : null;
    return { ...event, matchCount: counts?.total ?? 0, completedMatchCount: counts?.played ?? 0 };
  });
}

export function getSiteEvents(filters: SiteEventFilters = {}) {
  return siteRead(async tx => ({ events: await eventRows(tx, filters) }));
}

export function updateSiteEvent(eventId: string, input: SiteEventUpdate) {
  return siteWrite(async (tx, actorId) => {
    await lockEvent(tx, eventId);
    const [current] = await eventRepo.lockEventRows(tx, [eventId]);
    if (!current) throw new NotFoundError('Event not found.');
    if (current.status !== 'created' && current.status !== 'pre-bracket') {
      throw new ConflictError('Only events before bracket play can be edited.');
    }
    const fields = ['event_date', 'location'] as const;
    if (fields.some(field => current[field] !== input.expected[field])) {
      throw new ConflictError('Event details changed. Reload the event before saving.');
    }
    const changedFields = fields.filter(field => input[field] !== undefined && current[field] !== input[field]);
    if (!changedFields.length) throw new BadRequestError('No changes to save.');
    await eventRepo.updateEvent(tx, eventId, { event_date: input.event_date, location: input.location });
    await appendSiteAudit(tx, {
      actorId, targetId: eventId, targetLabel: await eventLabel(tx, current), subjectId: null,
      action: 'update_event', reason: input.reason, changedFields,
    });
    const [row] = await eventRows(tx, {}, eventId);
    if (!row) throw new NotFoundError('Event not found.');
    return row;
  });
}

export function deleteSiteEvent(eventId: string, { confirmDate, reason }: SiteEventDelete) {
  return siteWrite(async (tx, actorId) => {
    const targetLabel = await deleteEventTx(tx, eventId, actorId, { confirmDate });
    await appendSiteAudit(tx, {
      actorId, targetId: eventId, targetLabel, subjectId: null,
      action: 'delete_event', reason, changedFields: [],
    });
    return { deleted: true };
  });
}

async function requireLatestCopy(tx: Tx, copyId: number) {
  if (await oversight.hasNewerCopy(tx, copyId)) {
    throw new ConflictError('A newer copy exists. Reload the list before restoring.');
  }
}

export function restoreDeleted(copyId: number, { reason, leagueName, accessCodes }: SiteRestore) {
  return siteWrite(async (tx, actorId) => {
    await requireLatestCopy(tx, copyId);
    const { kind, targetId, label, adminsSkipped, ownerless, lendLanes, changedFields } =
      await restoreCopyTx(tx, copyId, {
        leagueName: leagueName === undefined ? undefined : parseLeagueName(leagueName),
        accessCodes,
      }).catch(async (error: unknown) => {
        // Only detailed conflicts come from validation. A database error may have aborted the transaction.
        if (error instanceof ConflictError && error.details !== undefined) await requireLatestCopy(tx, copyId);
        throw error;
      });
    // A coordinator may have deleted the item again while we waited for its locks.
    await requireLatestCopy(tx, copyId);
    await appendSiteAudit(tx, {
      actorId, targetId, targetLabel: label, subjectId: null, reason, changedFields,
      action: kind === 'event' ? 'restore_event' : 'restore_league',
    });
    return { kind, targetId, label, adminsSkipped, ownerless, lendLanes };
  });
}
