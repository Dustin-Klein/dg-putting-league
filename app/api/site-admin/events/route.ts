import { getSiteEvents } from '@/lib/services/site-admin';
import { siteEventFiltersSchema } from '@/lib/types/site-admin';
import { siteResponse } from '../response';

export function GET(request: Request) {
  return siteResponse(request, 'events', () => {
    const filters = Object.fromEntries(new URL(request.url).searchParams);
    return getSiteEvents(siteEventFiltersSchema.parse(filters));
  });
}
