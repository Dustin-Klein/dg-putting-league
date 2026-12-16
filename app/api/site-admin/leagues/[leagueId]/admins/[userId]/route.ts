import { z } from 'zod';
import { removeSiteLeagueAdmin } from '@/lib/services/site-admin';
import { siteAdminRemoveSchema } from '@/lib/types/site-admin';
import { parseSiteBody, siteResponse } from '../../../../response';

type Context = { params: Promise<{ leagueId: string; userId: string }> };

export function DELETE(request: Request, { params }: Context) {
  return siteResponse(request, 'remove-league-admin', async () => {
    const { leagueId, userId } = await params;
    const { reason } = await parseSiteBody(request, siteAdminRemoveSchema);
    return removeSiteLeagueAdmin(z.uuid().toLowerCase().parse(leagueId), z.uuid().toLowerCase().parse(userId), reason);
  });
}
