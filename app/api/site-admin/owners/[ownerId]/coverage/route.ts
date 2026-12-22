import { z } from 'zod';
import { setSiteOwnerCoverage } from '@/lib/services/site-admin';
import { siteOwnerCoverageSchema } from '@/lib/types/site-admin';
import { parseSiteBody, siteResponse } from '../../../response';

type Context = { params: Promise<{ ownerId: string }> };

export function PUT(request: Request, { params }: Context) {
  return siteResponse(request, 'set-owner-coverage', async () =>
    setSiteOwnerCoverage(z.uuid().toLowerCase().parse((await params).ownerId),
      await parseSiteBody(request, siteOwnerCoverageSchema)));
}
