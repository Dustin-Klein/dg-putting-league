import { z } from 'zod';
import { deleteSiteEvent, updateSiteEvent } from '@/lib/services/site-admin';
import { siteEventDeleteSchema, siteEventUpdateSchema } from '@/lib/types/site-admin';
import { parseSiteBody, siteResponse } from '../../response';

type Context = { params: Promise<{ eventId: string }> };

export function PATCH(request: Request, { params }: Context) {
  return siteResponse(request, 'update-event', async () =>
    updateSiteEvent(z.uuid().toLowerCase().parse((await params).eventId),
      await parseSiteBody(request, siteEventUpdateSchema)));
}

export function DELETE(request: Request, { params }: Context) {
  return siteResponse(request, 'delete-event', async () =>
    deleteSiteEvent(z.uuid().toLowerCase().parse((await params).eventId),
      await parseSiteBody(request, siteEventDeleteSchema)));
}
