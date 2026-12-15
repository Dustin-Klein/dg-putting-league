import { z } from 'zod';
import { correctSitePlayer, getSitePlayer } from '@/lib/services/site-admin';
import { siteAdminCorrectionSchema } from '@/lib/types/site-admin';
import { parseSiteBody, siteResponse } from '../response';

export function GET(request: Request) {
  return siteResponse(request, 'player', () =>
    getSitePlayer(z.uuid().parse(new URL(request.url).searchParams.get('playerId'))));
}

export function PATCH(request: Request) {
  return siteResponse(request, 'correct', async () =>
    correctSitePlayer(await parseSiteBody(request, siteAdminCorrectionSchema)));
}
