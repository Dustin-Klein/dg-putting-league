import { z } from 'zod';
import { setLeagueVerification } from '@/lib/services/site-admin';
import { siteLeagueVerificationSchema } from '@/lib/types/site-admin';
import { parseSiteBody, siteResponse } from '../../../response';

type Context = { params: Promise<{ leagueId: string }> };

export function PUT(request: Request, { params }: Context) {
  return siteResponse(request, 'verify-league', async () =>
    setLeagueVerification(z.uuid().toLowerCase().parse((await params).leagueId),
      await parseSiteBody(request, siteLeagueVerificationSchema)));
}
