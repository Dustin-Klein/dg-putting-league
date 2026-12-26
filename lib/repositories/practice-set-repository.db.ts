import { and, eq } from 'drizzle-orm';
import { practice_sets as sets } from '@/lib/db/schema';
import type { Executor } from '@/lib/db/tx';
import type { PracticeSession, PracticeSet } from '@/lib/types/practice';

// The service supplies the owned session after locking it and reading its sets.
export async function appendSet(ex: Executor, session: PracticeSession, set: PracticeSet) {
  await ex.insert(sets).values({
    session_id: session.id, position: session.sets.length + 1,
    distance_ft: set.distanceFt, attempts: set.attempts, makes: set.makes,
  });
}

export async function undoSet(ex: Executor, session: PracticeSession) {
  await ex.delete(sets).where(and(eq(sets.session_id, session.id), eq(sets.position, session.sets.length)));
}
