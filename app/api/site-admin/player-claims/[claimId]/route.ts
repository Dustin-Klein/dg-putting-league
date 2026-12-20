import { z } from 'zod';
import { changeSitePlayerClaim } from '@/lib/services/site-admin';
import { playerClaimDecisionSchema, playerLinkRemovalSchema } from '@/lib/types/player-claim';
import { parseSiteBody, siteResponse } from '../../response';

type Context = { params: Promise<{ claimId: string }> };

export function POST(request: Request, { params }: Context) {
  return siteResponse(request, 'decide-claim', async () =>
    changeSitePlayerClaim(z.uuid().parse((await params).claimId),
      await parseSiteBody(request, playerClaimDecisionSchema)));
}

export function DELETE(request: Request, { params }: Context) {
  return siteResponse(request, 'remove-link', async () =>
    changeSitePlayerClaim(z.uuid().parse((await params).claimId),
      { decision: 'remove', ...await parseSiteBody(request, playerLinkRemovalSchema) }));
}
