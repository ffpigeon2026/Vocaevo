import { NextResponse } from 'next/server';
import { apiError, apiUser, unauthorized } from '@/shared/api';
import { listNotebookWordsPage } from '@/modules/annotations/service';

export async function GET(request: Request) {
  const user = await apiUser();
  if (!user) return unauthorized();
  try {
    const { searchParams } = new URL(request.url);
    const page = Number(searchParams.get('page') ?? '1');
    const pageSize = Number(searchParams.get('pageSize') ?? '15');
    const result = await listNotebookWordsPage(user.id, {
      page,
      pageSize,
      status: searchParams.get('status') ?? 'all',
      query: searchParams.get('q') ?? '',
    });
    return NextResponse.json(result);
  } catch (error) {
    return apiError(error);
  }
}
