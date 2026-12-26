import { z } from 'zod';
import { practiceHistory } from '@/lib/services/practice/history';
import { practiceResponse } from '../response';

const cursor = z.string().max(64).transform(value => value.split('|'))
  .pipe(z.tuple([z.iso.datetime({ precision: 6 }).refine(value => !value.startsWith('0000')), z.uuid()]))
  .transform(([finishedAt, id]) => ({ finishedAt, id }));
const query = z.strictObject({ cursor: cursor.optional() });

export function GET(request: Request) {
  return practiceResponse(request, async () => {
    const params = new URL(request.url).searchParams;
    const input = query.parse(Object.fromEntries(params));
    return practiceHistory(input.cursor);
  });
}
