import 'server-only';
import { v5 as uuidv5 } from 'uuid';
import { withTransaction } from '@/lib/db/tx';
import { ConflictError } from '@/lib/errors';
import { findSession, insertDraft } from '@/lib/repositories/practice-session-repository.db';
import type { PracticeMode } from '@/lib/types/practice';
import { PRACTICE_RULES_VERSION } from '@/lib/utils/practice-rules';
import { practiceAccount } from './account';

export async function currentPractice() {
  const { pg, ownerId } = await practiceAccount();
  return findSession(pg, ownerId);
}

export async function startPractice({ id: requestId, mode }: { id: string; mode: PracticeMode }) {
  const { pg, ownerId } = await practiceAccount();
  // The client id only identifies a retry for this account. Return the derived
  // session id for subsequent reads and writes so other owners cannot probe it.
  const id = uuidv5(`practice:${requestId.toLowerCase()}`, ownerId);
  return withTransaction(pg, async tx => {
    await insertDraft(tx, ownerId, id, mode, PRACTICE_RULES_VERSION);
    const session = await findSession(tx, ownerId, id);
    if (!session || session.mode !== mode) {
      throw new ConflictError('Could not start practice. Resume or discard any existing session first.');
    }
    return session;
  });
}
