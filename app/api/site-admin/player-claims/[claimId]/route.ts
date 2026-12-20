import { z } from 'zod';
import { removeSitePlayerLink } from '@/lib/services/site-admin';
import { playerLinkRemovalSchema } from '@/lib/types/player-claim';
import { parseSiteBody, siteResponse } from '../../response';

type Context = { params: Promise<{ claimId: string }> };

export function DELETE(request: Request, { params }: Context) {
  return siteResponse(request, 'remove-link', async () =>
    removeSitePlayerLink(z.uuid().parse((await params).claimId),
      await parseSiteBody(request, playerLinkRemovalSchema)));
}
