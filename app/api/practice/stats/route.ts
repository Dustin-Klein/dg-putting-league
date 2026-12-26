import { z } from 'zod';
import { practiceStats } from '@/lib/services/practice/stats';
import { practiceResponse } from '../response';

const query = z.strictObject({
  mode: z.enum(['free', 'ladder', 'pressure_18', 'all']).default('free'),
  period: z.enum(['30d', 'all']).default('30d'),
});

export function GET(request: Request) {
  return practiceResponse(request, async () => {
    const params = new URL(request.url).searchParams;
    return practiceStats(query.parse(Object.fromEntries(params)));
  });
}
