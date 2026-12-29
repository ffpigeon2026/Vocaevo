import { NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { withUserTx } from '@/db/tenant';
import { contents } from '@/db/schema';
import { getStorage } from '@/modules/storage';
import { apiUser } from '@/shared/api';

type RouteContext = { params: Promise<{ id: string; index: string }> };

export async function GET(_request: Request, context: RouteContext) {
  const user = await apiUser();
  if (!user) return NextResponse.json({ error: '请先登录' }, { status: 401 });
  try {
    const { id, index } = await context.params;
    if (!/^\d+$/.test(index)) return NextResponse.json({ error: '图片不存在' }, { status: 404 });
    const imageIndex = Number.parseInt(index, 10);
    const [row] = await withUserTx(user.id, (tx) =>
      tx
        .select({ images: contents.images })
        .from(contents)
        .where(and(eq(contents.id, id), eq(contents.userId, user.id)))
        .limit(1),
    );
    if (!row) return NextResponse.json({ error: '文章不存在' }, { status: 404 });
    const image = row.images?.[imageIndex];
    if (!image?.storageKey) return NextResponse.json({ error: '图片不存在' }, { status: 404 });
    const object = await getStorage().get(image.storageKey);
    if (!object) return NextResponse.json({ error: '图片文件不存在' }, { status: 404 });
    return new Response(new Uint8Array(object.body), {
      status: 200,
      headers: {
        'Content-Type': image.contentType || object.contentType || 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, max-age=3600',
      },
    });
  } catch (error) {
    console.error('[content-image]', error);
    return NextResponse.json({ error: '读取图片失败' }, { status: 500 });
  }
}
