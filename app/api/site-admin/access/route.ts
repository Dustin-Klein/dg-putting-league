import { getSiteAdminAccess } from '@/lib/services/auth';
import { siteResponse } from '../response';

export function GET(request: Request) {
  return siteResponse(request, 'access', getSiteAdminAccess);
}
