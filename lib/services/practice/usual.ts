import 'server-only';
import { BadRequestError, NotFoundError } from '@/lib/errors';
import { aggregateUsual } from '@/lib/repositories/practice-stats-repository.db';
import type { PracticeUsual } from '@/lib/types/practice';
import { practiceAccount } from './account';

export async function practiceUsual(id: string): Promise<PracticeUsual> {
  const { pg, ownerId } = await practiceAccount();
  const rows = await aggregateUsual(pg, ownerId, id);
  if (!rows.length) throw new NotFoundError('Practice session not found.');
  if (!rows[0].finishedAt) throw new BadRequestError('This practice session is unfinished.');
  return {
    distances: rows.flatMap(({ distanceFt, attempts, makes }) =>
      distanceFt === null ? [] : [{ distanceFt, attempts, makes }]),
  };
}
