import { z } from 'zod';
import { practiceUsual } from '@/lib/services/practice/usual';
import { practiceResponse } from '../../../response';

export function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return practiceResponse(request, async () => practiceUsual(z.uuid().parse((await params).id)));
}
