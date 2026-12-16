import { getSiteLeagues } from '@/lib/services/site-admin';
import { siteResponse } from '../response';

export function GET(request: Request) {
  return siteResponse(request, 'leagues', getSiteLeagues);
}
