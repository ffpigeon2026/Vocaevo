import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, apiUser, parseBody, unauthorized } from '@/shared/api';
import { updateContentParagraphTranslation } from '@/modules/contents/service';

const schema = z.object({
  paragraphIndex: z.number().int().min(0),
  translation: z.string().max(5000),
});
type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(request: Request, context: RouteContext) {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    const { id } = await context.params;
    const input = await parseBody(request, schema);
    const translation = await updateContentParagraphTranslation(
      user.id,
      id,
      input.paragraphIndex,
      input.translation,
    );
    return NextResponse.json({ ok: true, translation });
  } catch (error) {
    return apiError(error);
  }
}
