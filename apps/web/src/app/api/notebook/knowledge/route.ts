import { NextResponse } from 'next/server';
import { apiError, apiUser, unauthorized } from '@/shared/api';
import { listNotebookKnowledgePage } from '@/modules/annotations/service';

export async function GET(request: Request) {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    const { searchParams } = new URL(request.url);
    const page = Number(searchParams.get('page') ?? '1');
    const pageSize = Number(searchParams.get('pageSize') ?? '15');
    const tagId = searchParams.get('tagId');
    const result = await listNotebookKnowledgePage(user.id, {
      page,
      pageSize,
      query: searchParams.get('q') ?? '',
      tagId: tagId && tagId !== 'all' ? tagId : undefined,
    });
    return NextResponse.json(result);
  } catch (error) {
    return apiError(error);
  }
}
