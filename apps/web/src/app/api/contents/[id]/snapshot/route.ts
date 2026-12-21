import { NextResponse } from 'next/server';
import { and, eq } from 'drizzle-orm';
import { withUserTx } from '@/db/tenant';
import { contents } from '@/db/schema';
import { getStorage } from '@/modules/storage';
import { apiUser } from '@/shared/api';

export const runtime = 'nodejs';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: RouteContext) {
  const user = await apiUser();
  if (!user) return NextResponse.json({ error: '请先登录' }, { status: 401 });
  try {
    const { id } = await context.params;
    const [row] = await withUserTx(user.id, (tx) =>
      tx
        .select({ snapshotKey: contents.snapshotKey })
        .from(contents)
        .where(and(eq(contents.id, id), eq(contents.userId, user.id)))
        .limit(1),
    );
    if (!row) return NextResponse.json({ error: '文章不存在' }, { status: 404 });
    if (!row.snapshotKey) return NextResponse.json({ error: '这篇文章没有保存原页快照' }, { status: 404 });
    const object = await getStorage().get(row.snapshotKey);
    if (!object) return NextResponse.json({ error: '快照文件不存在' }, { status: 404 });
    return new Response(new Uint8Array(object.body), {
      status: 200,
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, max-age=60',
        // The snapshot is rendered in a sandboxed iframe; scripts/forms are blocked twice.
        'Content-Security-Policy':
          "default-src 'none'; img-src http: https: data:; style-src 'unsafe-inline'; font-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
      },
    });
  } catch (error) {
    console.error('[snapshot]', error);
    return NextResponse.json({ error: '读取快照失败' }, { status: 500 });
  }
}
