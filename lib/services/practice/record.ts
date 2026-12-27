import 'server-only';
import { withTransaction, type Executor, type Tx } from '@/lib/db/tx';
import { BadRequestError, ConflictError, NotFoundError } from '@/lib/errors';
import * as sessions from '@/lib/repositories/practice-session-repository.db';
import { appendSet, undoSet } from '@/lib/repositories/practice-set-repository.db';
import type { PracticeAction } from '@/lib/types/practice';
import { FREE_SET_LIMIT, gameProgress } from '@/lib/utils/practice-rules';
import { practiceAccount } from './account';

async function requireSession(ex: Executor, ownerId: string, id: string) {
  const session = await sessions.findSession(ex, ownerId, id);
  if (!session) throw new NotFoundError('Practice session not found.');
  return session;
}

export async function practiceDetail(id: string) {
  const { pg, ownerId } = await practiceAccount();
  return requireSession(pg, ownerId, id);
}

async function withRevision<T>(id: string, revision: number, write: (tx: Tx, ownerId: string) => Promise<T>) {
  const { pg, ownerId } = await practiceAccount();
  return withTransaction(pg, async tx => {
    const row = await sessions.lockSession(tx, ownerId, id);
    if (!row) throw new NotFoundError('Practice session not found.');
    if (row.revision !== revision) throw new ConflictError('Practice session changed. Reload before trying again.');
    return write(tx, ownerId);
  });
}

export function deletePractice(id: string, revision: number) {
  return withRevision(id, revision, async (tx, ownerId) => {
    await sessions.deleteSession(tx, ownerId, id);
    return null;
  });
}

export function recordPractice(id: string, change: PracticeAction & { revision: number }) {
  return withRevision(id, change.revision, async (tx, ownerId) => {
    const session = await requireSession(tx, ownerId, id);
    if (session.finishedAt) throw new ConflictError('This practice session has already finished.');
    const game = gameProgress(session);
    if (!game && (session.mode !== 'free' || session.rulesVersion !== 1)) {
      throw new ConflictError('Unsupported practice rules.');
    }
    if (change.action === 'append') {
      if (game && (!game.next || change.distanceFt !== game.next.distanceFt || change.attempts !== game.next.attempts)) {
        throw new BadRequestError('Record only the next scheduled station.');
      }
      if (!game && session.sets.length >= FREE_SET_LIMIT) throw new BadRequestError('This practice session is full.');
      await appendSet(tx, session, change);
    } else {
      if (!session.sets.length) throw new BadRequestError('Record a set first.');
      if (change.action === 'finish' && game?.next) throw new BadRequestError('Complete all game stations first.');
      if (change.action === 'undo') await undoSet(tx, session);
    }
    await sessions.updateSession(tx, ownerId, id, change.action === 'finish', game?.points ?? null);
    return requireSession(tx, ownerId, id);
  });
}
