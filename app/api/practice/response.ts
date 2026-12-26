import { NextResponse } from 'next/server';
import { BadRequestError, handleError } from '@/lib/errors';
import { withPracticeRateLimit } from '@/lib/middleware/rate-limit';

export async function practiceResponse(request: Request, action: () => Promise<unknown>) {
  let response;
  try {
    const limited = await withPracticeRateLimit(request);
    response = limited ?? NextResponse.json(await action());
  } catch (error) {
    response = await handleError(error);
  }
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}

export function readBody(request: Request) {
  return request.json().catch(() => { throw new BadRequestError('Invalid JSON.'); });
}
