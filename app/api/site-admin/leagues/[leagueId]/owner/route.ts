import { z } from 'zod';
import { transferSiteLeagueOwner } from '@/lib/services/site-admin';
import { siteOwnerTransferSchema } from '@/lib/types/site-admin';
import { parseSiteBody, siteResponse } from '../../../response';

export function POST(request: Request, { params }: { params: Promise<{ leagueId: string }> }) {
  return siteResponse(request, 'transfer-league-owner', async () =>
    transferSiteLeagueOwner(z.uuid().toLowerCase().parse((await params).leagueId),
      await parseSiteBody(request, siteOwnerTransferSchema)));
}
