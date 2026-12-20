import { z } from 'zod';
import { resolveSitePlayerReport } from '@/lib/services/site-admin';
import { siteReportDecisionSchema } from '@/lib/types/player-claim';
import { parseSiteBody, siteResponse } from '../../response';

type Context = { params: Promise<{ reportId: string }> };

export function POST(request: Request, { params }: Context) {
  return siteResponse(request, 'resolve-report', async () =>
    resolveSitePlayerReport(z.uuid().parse((await params).reportId),
      await parseSiteBody(request, siteReportDecisionSchema)));
}
