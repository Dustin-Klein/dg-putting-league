import { z } from 'zod';
import { currentPractice, startPractice } from '@/lib/services/practice/current';
import { practiceResponse, readBody } from '../response';

const start = z.strictObject({ id: z.uuid(), mode: z.literal('free') });

export function GET(request: Request) {
  return practiceResponse(request, currentPractice);
}

export function POST(request: Request) {
  return practiceResponse(request, async () => startPractice(start.parse(await readBody(request))));
}
