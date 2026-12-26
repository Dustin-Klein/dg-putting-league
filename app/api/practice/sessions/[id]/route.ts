import { z } from 'zod';
import { deletePractice, practiceDetail, recordPractice } from '@/lib/services/practice/record';
import { practiceResponse, readBody } from '../../response';

type Context = { params: Promise<{ id: string }> };
const revision = z.int().nonnegative();
const remove = z.strictObject({ revision });
const change = z.discriminatedUnion('action', [
  z.strictObject({
    revision, action: z.literal('append'), distanceFt: z.int().min(1).max(100),
    attempts: z.int().min(1).max(20), makes: z.int().nonnegative(),
  }).refine(set => set.makes <= set.attempts),
  z.strictObject({ revision, action: z.literal('undo') }),
  z.strictObject({ revision, action: z.literal('finish') }),
]);

async function sessionId({ params }: Context) {
  return z.uuid().parse((await params).id);
}

export function GET(request: Request, context: Context) {
  return practiceResponse(request, async () => practiceDetail(await sessionId(context)));
}

export function PATCH(request: Request, context: Context) {
  return practiceResponse(request, async () =>
    recordPractice(await sessionId(context), change.parse(await readBody(request))));
}

export function DELETE(request: Request, context: Context) {
  return practiceResponse(request, async () =>
    deletePractice(await sessionId(context), remove.parse(await readBody(request)).revision));
}
