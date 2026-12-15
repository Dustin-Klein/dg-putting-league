import { changeSiteAdmin, getSiteAdminDashboard } from '@/lib/services/site-admin';
import { siteAdminChangeSchema } from '@/lib/types/site-admin';
import { parseSiteBody, siteResponse } from './response';

export function GET(request: Request) {
  return siteResponse(request, 'dashboard', getSiteAdminDashboard);
}

export function POST(request: Request) {
  return siteResponse(request, 'change', async () =>
    changeSiteAdmin(await parseSiteBody(request, siteAdminChangeSchema)));
}
