import { z } from 'zod';
import { addSiteLeagueAdmin } from '@/lib/services/site-admin';
import { siteAdminAddSchema } from '@/lib/types/site-admin';
import { parseSiteBody, siteResponse } from '../../../response';

export function POST(request: Request, { params }: { params: Promise<{ leagueId: string }> }) {
  return siteResponse(request, 'add-league-admin', async () =>
    addSiteLeagueAdmin(z.uuid().toLowerCase().parse((await params).leagueId),
      await parseSiteBody(request, siteAdminAddSchema)));
}
