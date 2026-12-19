import { z } from 'zod';
import { restoreDeleted } from '@/lib/services/site-admin';
import { siteRestoreSchema } from '@/lib/types/site-admin';
import { parseSiteBody, siteResponse } from '../../../response';

export const maxDuration = 60;

const copyId = z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(z.int32().positive());

export function POST(request: Request, { params }: { params: Promise<{ copyId: string }> }) {
  return siteResponse(request, 'restore', async () =>
    restoreDeleted(copyId.parse((await params).copyId), await parseSiteBody(request, siteRestoreSchema)));
}
