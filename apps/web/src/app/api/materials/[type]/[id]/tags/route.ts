import { NextResponse } from 'next/server';
import { z } from 'zod';
import { apiError, apiUser, parseBody, unauthorized } from '@/shared/api';
import { getMaterialTags, setMaterialTags } from '@/modules/tags/service';
import type { MaterialType } from '@/shared/types';

export const runtime = 'nodejs';

const MATERIAL_TYPES: MaterialType[] = [
  'content',
  'word',
  'sentence',
  'knowledge',
  'chunk',
  'cohesion',
  'segmentation',
];
const schema = z.object({ tagIds: z.array(z.string().uuid()) });
type RouteContext = { params: Promise<{ type: string; id: string }> };

function parseType(value: string): MaterialType {
  if (!MATERIAL_TYPES.includes(value as MaterialType)) throw new Error('原始材料类型不正确');
  return value as MaterialType;
}

export async function GET(_request: Request, context: RouteContext) {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    const { type, id } = await context.params;
    const result = await getMaterialTags(user.id, parseType(type), id);
    return NextResponse.json(result);
  } catch (error) {
    return apiError(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    const { type, id } = await context.params;
    const input = await parseBody(request, schema);
    const result = await setMaterialTags(user.id, parseType(type), id, input.tagIds, 'user');
    return NextResponse.json(result);
  } catch (error) {
    return apiError(error);
  }
}
