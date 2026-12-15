import { NextResponse } from 'next/server';
import type { z } from 'zod';
import { BadRequestError, handleError } from '@/lib/errors';
import { withRateLimit, withStrictRateLimit } from '@/lib/middleware/rate-limit';

export async function parseSiteBody<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  const body = await request.json().catch(() => { throw new BadRequestError('Invalid JSON.'); });
  const result = schema.safeParse(body);
  if (!result.success) throw new BadRequestError('Invalid request.');
  return result.data;
}

export async function siteResponse(request: Request, key: string, action: () => Promise<unknown>) {
  const limit = request.method === 'GET' ? withRateLimit : withStrictRateLimit;
  let response;
  try {
    const limited = await limit(request, 'site-admin:' + key);
    response = limited ?? NextResponse.json(await action());
  } catch (error) {
    response = await handleError(error);
  }
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}
