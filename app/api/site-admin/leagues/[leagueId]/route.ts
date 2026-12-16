import { z } from 'zod';
import { deleteSiteLeague, updateSiteLeague } from '@/lib/services/site-admin';
import { siteLeagueDeleteSchema, siteLeagueUpdateSchema } from '@/lib/types/site-admin';
import { parseSiteBody, siteResponse } from '../../response';

type Context = { params: Promise<{ leagueId: string }> };

export function PATCH(request: Request, { params }: Context) {
  return siteResponse(request, 'update-league', async () =>
    updateSiteLeague(z.uuid().toLowerCase().parse((await params).leagueId),
      await parseSiteBody(request, siteLeagueUpdateSchema)));
}

export function DELETE(request: Request, { params }: Context) {
  return siteResponse(request, 'delete-league', async () =>
    deleteSiteLeague(z.uuid().toLowerCase().parse((await params).leagueId),
      await parseSiteBody(request, siteLeagueDeleteSchema)));
}
