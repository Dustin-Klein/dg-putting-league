import { lockEvent, lockEvents, lockLeagueHandicap, lockLeagueOwner, withTransaction } from '@/lib/db/tx';
import { BadRequestError, ConflictError, ForbiddenError } from '@/lib/errors';
import * as events from '@/lib/repositories/event-repository.db';
import * as leagues from '@/lib/repositories/league-repository.db';
import { appendSiteAudit, isSiteAdmin, lockSiteAdministration } from '@/lib/repositories/site-admin-repository.db';
import * as oversight from '@/lib/repositories/site-oversight-repository.db';
import { authorizeSiteAdmin } from '@/lib/services/auth';
import { deleteEventTx } from '@/lib/services/event';
import {
  addSiteLeagueAdmin, deleteSiteEvent, deleteSiteLeague, getDeletedItems, getSiteEvents, getSiteLeagues, getSiteOwners, removeSiteLeagueAdmin,
  setLeagueVerification, setSiteOwnerCoverage, transferSiteLeagueOwner, updateSiteEvent, updateSiteLeague,
} from '@/lib/services/site-admin';

jest.mock('@/lib/services/auth', () => ({ authorizeSiteAdmin: jest.fn() }));
jest.mock('@/lib/services/event', () => ({ deleteEventTx: jest.fn(), eventLabel: jest.fn() }));
jest.mock('@/lib/db/tx', () => ({
  withTransaction: jest.fn(async (pg, fn) => fn(pg)), lockEvent: jest.fn(),
  lockEvents: jest.fn(), lockLeagueHandicap: jest.fn(), lockLeagueOwner: jest.fn(),
}));
jest.mock('@/lib/repositories/site-admin-repository.db', () => ({
  isSiteAdmin: jest.fn(), lockSiteAdministration: jest.fn(), appendSiteAudit: jest.fn(),
}));
jest.mock('@/lib/repositories/site-oversight-repository.db', () => ({
  listSiteLeagues: jest.fn(), listSiteOwners: jest.fn(), listSiteEvents: jest.fn(), listDeletedItems: jest.fn(), updateSiteLeague: jest.fn(), setLeagueOwner: jest.fn(),
}));
jest.mock('@/lib/repositories/event-repository.db', () => ({
  lockEventRows: jest.fn(), updateEvent: jest.fn(), listLeagueEventIds: jest.fn(), lockEventMatchesAndLanes: jest.fn(),
}));
jest.mock('@/lib/repositories/league-repository.db', () => ({
  lockLeagueForWrite: jest.fn(), ownsAnyLeague: jest.fn(), deleteLeague: jest.fn(), getUserIdByEmail: jest.fn(),
  getLeagueAdminRole: jest.fn(), insertLeagueAdmin: jest.fn(), deleteLeagueAdmin: jest.fn(),
}));

const pg = {};
const actorId = 'actor';
const leagueId = 'league';
const eventId = 'event';
const expected = { name: 'Original', city: null };
const reason = 'correction';
const admin = { email: 'admin@example.test', reason } as const;
const transfer = { ...admin, confirmName: expected.name };
const event = { event_date: '2031-01-01', location: null };

beforeEach(() => {
  jest.clearAllMocks();
  (authorizeSiteAdmin as jest.Mock).mockResolvedValue({ user: { id: actorId }, pg });
  jest.mocked(isSiteAdmin).mockResolvedValue(true);
  jest.mocked(leagues.lockLeagueForWrite).mockResolvedValue({ ...expected, historyVerified: false });
  jest.mocked(leagues.getUserIdByEmail).mockResolvedValue('member');
  jest.mocked(leagues.getLeagueAdminRole).mockResolvedValue('admin');
  jest.mocked(events.listLeagueEventIds).mockResolvedValue([eventId]);
  jest.mocked(events.lockEventRows).mockResolvedValue([
    { ...event, id: eventId, status: 'created', league_id: leagueId, parent_event_id: null, link_type: null },
  ]);
  (oversight.listSiteLeagues as jest.Mock).mockResolvedValue([{ id: leagueId }]);
});

it.each([getSiteLeagues, getSiteOwners, getSiteEvents, getDeletedItems])('checks membership inside each read snapshot', async read => {
  jest.mocked(isSiteAdmin).mockResolvedValue(false);
  await expect(read()).rejects.toThrow(ForbiddenError);
  expect(withTransaction).toHaveBeenCalledWith(pg, expect.any(Function), {
    isolationLevel: 'repeatable read', accessMode: 'read only',
  });
  expect(oversight.listSiteLeagues).not.toHaveBeenCalled();
  expect(oversight.listSiteOwners).not.toHaveBeenCalled();
  expect(oversight.listSiteEvents).not.toHaveBeenCalled();
});

it.each([
  ['verify', () => setLeagueVerification(leagueId, { historyVerified: true, reason })],
  ['set coverage', () => setSiteOwnerCoverage('owner', { coverage: { through: null }, reason })],
  ['update league', () => updateSiteLeague(leagueId, { expected, name: 'After', reason })],
  ['transfer', () => transferSiteLeagueOwner(leagueId, transfer)],
  ['add', () => addSiteLeagueAdmin(leagueId, admin)],
  ['remove', () => removeSiteLeagueAdmin(leagueId, 'member', reason)],
  ['delete league', () => deleteSiteLeague(leagueId, transfer)],
  ['update event', () => updateSiteEvent(eventId, { expected: event, location: 'After', reason })],
  ['delete event', () => deleteSiteEvent(eventId, { confirmDate: event.event_date, reason })],
] as const)('refuses %s after revocation while waiting for the site lock', async (_name, run) => {
  jest.mocked(isSiteAdmin).mockResolvedValue(false);
  await expect(run()).rejects.toThrow(ForbiddenError);
  expect(withTransaction).toHaveBeenCalledTimes(1);
  expect(jest.mocked(lockSiteAdministration).mock.invocationCallOrder[0])
    .toBeLessThan(jest.mocked(isSiteAdmin).mock.invocationCallOrder[0]);
  expect(leagues.lockLeagueForWrite).not.toHaveBeenCalled();
  expect(leagues.ownsAnyLeague).not.toHaveBeenCalled();
  expect(lockEvent).not.toHaveBeenCalled();
  expect(lockEvents).not.toHaveBeenCalled();
  expect(deleteEventTx).not.toHaveBeenCalled();
  expect(appendSiteAudit).not.toHaveBeenCalled();
});

it('promotes an eligible existing admin without inserting another membership', async () => {
  await transferSiteLeagueOwner(leagueId, transfer);
  expect(leagues.getUserIdByEmail).toHaveBeenCalledWith(pg, admin.email);
  expect(lockLeagueOwner).toHaveBeenCalledWith(pg, leagueId);
  const ownerLock = jest.mocked(lockLeagueOwner).mock.invocationCallOrder[0];
  expect(jest.mocked(leagues.lockLeagueForWrite).mock.invocationCallOrder[0]).toBeLessThan(ownerLock);
  expect(ownerLock).toBeLessThan(jest.mocked(oversight.setLeagueOwner).mock.invocationCallOrder[0]);
  expect(oversight.setLeagueOwner).toHaveBeenCalledWith(pg, leagueId, 'member');
  expect(leagues.insertLeagueAdmin).not.toHaveBeenCalled();
  expect(appendSiteAudit).toHaveBeenCalledTimes(1);
  expect(appendSiteAudit).toHaveBeenCalledWith(pg, {
    actorId, targetId: leagueId, targetLabel: expected.name, subjectId: 'member', reason,
    action: 'transfer_league_owner', changedFields: ['owner'],
  });
});

it('rejects a different account reusing the same email after promotion', async () => {
  jest.mocked(leagues.getUserIdByEmail).mockResolvedValueOnce('member').mockResolvedValueOnce('other');
  await expect(transferSiteLeagueOwner(leagueId, transfer)).rejects.toThrow(ConflictError);
  expect(jest.mocked(leagues.getUserIdByEmail).mock.invocationCallOrder[1])
    .toBeGreaterThan(jest.mocked(oversight.setLeagueOwner).mock.invocationCallOrder[0]);
  expect(appendSiteAudit).not.toHaveBeenCalled();
});

it.each(['Night\nLeague', 'Night\tLeague', 'Night\u0085League', 'Night\u2028League', 'Night\u2029League'])(
  'rejects a control character in the proposed league name %j without writing or auditing', async name => {
    const error = await updateSiteLeague(leagueId, { expected, name, reason }).catch(e => e);
    expect(error).toBeInstanceOf(BadRequestError);
    expect(error.message).toBe('League name must be 1–255 characters without control characters.');
    expect(oversight.updateSiteLeague).not.toHaveBeenCalled();
    expect(appendSiteAudit).not.toHaveBeenCalled();
  }
);

it('rejects stale omitted fields and no-op edits without writing or auditing', async () => {
  await expect(updateSiteLeague(leagueId, { expected: { ...expected, city: 'Old' }, name: 'New', reason }))
    .rejects.toThrow(ConflictError);
  await expect(updateSiteLeague(leagueId, { expected, city: null, reason })).rejects.toThrow(BadRequestError);
  await expect(updateSiteLeague(leagueId, { expected, name: ' Original ', reason })).rejects.toThrow(BadRequestError);
  await expect(updateSiteEvent(eventId, { expected: { ...event, location: 'Old' }, event_date: '2031-01-02', reason }))
    .rejects.toThrow(ConflictError);
  await expect(updateSiteEvent(eventId, { expected: event, reason })).rejects.toThrow(BadRequestError);
  expect(events.updateEvent).not.toHaveBeenCalled();
  expect(oversight.updateSiteLeague).not.toHaveBeenCalled();
  expect(appendSiteAudit).not.toHaveBeenCalled();
});

it('refuses a league cascade onto a newly created event without its lock', async () => {
  jest.mocked(events.listLeagueEventIds).mockResolvedValueOnce([eventId]).mockResolvedValueOnce([eventId, 'new']);
  await expect(deleteSiteLeague(leagueId, transfer)).rejects.toThrow(ConflictError);
  const calls = [lockSiteAdministration, lockEvents, leagues.lockLeagueForWrite, events.lockEventRows, events.lockEventMatchesAndLanes, lockLeagueHandicap]
    .map(fn => (fn as jest.Mock).mock.invocationCallOrder[0]);
  expect(calls).toEqual([...calls].sort((a, b) => a - b));
  expect(leagues.lockLeagueForWrite).toHaveBeenLastCalledWith(pg, leagueId, 'update');
  expect(jest.mocked(leagues.lockLeagueForWrite).mock.invocationCallOrder[1])
    .toBeGreaterThan(jest.mocked(lockLeagueHandicap).mock.invocationCallOrder[0]);
  expect(leagues.deleteLeague).not.toHaveBeenCalled();
  expect(appendSiteAudit).not.toHaveBeenCalled();
});

it('records the league and changed field for verification', async () => {
  await setLeagueVerification(leagueId, { historyVerified: true, reason });
  expect(oversight.updateSiteLeague).toHaveBeenCalledWith(pg, leagueId, { history_verified: true });
  expect(appendSiteAudit).toHaveBeenCalledWith(pg, {
    actorId, targetId: leagueId, targetLabel: expected.name, subjectId: null,
    action: 'verify_league_history', reason, changedFields: ['history_verified'],
  });
});
