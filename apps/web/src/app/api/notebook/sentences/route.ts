import { NextResponse } from 'next/server';
import { apiError, apiUser, unauthorized } from '@/shared/api';
import { listNotebookSentencePage } from '@/modules/annotations/service';

export async function GET(request: Request) {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    const { searchParams } = new URL(request.url);
    const page = Number(searchParams.get('page') ?? '1');
    const pageSize = Number(searchParams.get('pageSize') ?? '15');
    const result = await listNotebookSentencePage(user.id, {
      category: searchParams.get('category') ?? 'sentences',
      page,
      pageSize,
      query: searchParams.get('q') ?? '',
    });
    return NextResponse.json(result);
  } catch (error) {
    return apiError(error);
  }
}
