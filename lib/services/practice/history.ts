import 'server-only';
import { listCompleted } from '@/lib/repositories/practice-history-repository.db';
import type { PracticeCursor, PracticeHistoryPage } from '@/lib/types/practice';
import { practiceAccount } from './account';

const PAGE_SIZE = 20;

export async function practiceHistory(cursor?: PracticeCursor): Promise<PracticeHistoryPage> {
  const { pg, ownerId } = await practiceAccount();
  const rows = await listCompleted(pg, ownerId, cursor, PAGE_SIZE + 1);
  const sessions = rows.slice(0, PAGE_SIZE);
  const last = sessions.at(-1);
  return {
    sessions,
    nextCursor: last && rows.length > PAGE_SIZE ? `${last.finishedAt}|${last.id}` : null,
  };
}
