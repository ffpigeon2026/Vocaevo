import Link from 'next/link';
import { ArrowRight, BookOpen, RotateCcw, Sparkles, Tags } from 'lucide-react';
import { requireUser } from '@/shared/auth';
import { getOverview, getRecentContents } from '@/modules/stats/service';
import { getDueQueue } from '@/modules/srs/service';
import { getContentListItem } from '@/modules/contents/service';
import { isContentDimensionRootKey } from '@/modules/tags/default-tree';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const user = await requireUser();
  const [overview, recent, due] = await Promise.all([
    getOverview(user.id),
    getRecentContents(user.id, 4),
    getDueQueue(user.id),
  ]);
  const latest = recent[0] ? await getContentListItem(user.id, recent[0].id) : null;

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">今日 · Reading first</div>
          <h1>你好，{user.name}。今天也留下一点积累。</h1>
          <p className="lede">读一篇短文、查几个词，再让 FSRS 决定什么时候该复习；所有标签与原始材料都留在你自己的学习空间里。</p>
        </div>
        <Link className="btn btn-primary" href={due.length ? '/review' : '/library'}>
          {due.length ? `开始复习（${due.length} 张）` : '去内容库读一篇'}
          <ArrowRight size={15} />
        </Link>
      </div>

      <div className="stat-row mb-16" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
        <div className="stat">
          <div className="label">文章</div>
          <div className="value">{overview.contents} <small>篇</small></div>
          <div className="delta">内容库中的原始材料</div>
        </div>
        <div className="stat">
          <div className="label">词条</div>
          <div className="value">{overview.words} <small>条</small></div>
          <div className="delta">已掌握 {overview.masteredWords} 条</div>
        </div>
        <div className="stat">
          <div className="label">今日待复习</div>
          <div className="value">{overview.dueCards} <small>张</small></div>
          <div className="delta">可直接评分，无需先看释义</div>
        </div>
        <div className="stat">
          <div className="label">累计复习</div>
          <div className="value">{overview.reviewsCompleted} <small>次</small></div>
          <div className="delta">已复习 {overview.reviewedCards} 张卡</div>
        </div>
      </div>

      <div className="grid grid-2" style={{ gap: 18, alignItems: 'start' }}>
        <section className="card card-pad">
          <div className="section-head">
            <h2>继续阅读</h2>
            <Link className="more" href="/library">
              全部内容 <ArrowRight size={13} style={{ display: 'inline' }} />
            </Link>
          </div>
          {latest ? (
            <div className="quick-read">
              <div className="q-k">{latest.source} · {latest.publishedDate}</div>
              <div className="q-t">{latest.title}</div>
              <div className="q-d">
                分类：{latest.category ?? '未分类'} · 进度 {latest.progress}% · {latest.wordCount} 词
              </div>
              <div className="row wrap gap-6 mt-12">
                {latest.tags
                  .filter((tag) => !isContentDimensionRootKey(tag.rootKey))
                  .map((tag) => (
                  <span key={tag.id} className="tag-pill" title={tag.path}>
                    {tag.name}
                  </span>
                  ))}
              </div>
              <div className="row wrap gap-8 mt-16">
                <Link className="btn btn-primary" href={`/reader/${latest.id}`}>
                  <BookOpen size={15} /> 继续精读
                </Link>
                <span className="small muted">
                  {overview.sentences} 句 · {overview.knowledge} 条小知识
                </span>
              </div>
            </div>
          ) : (
            <div className="lib-empty">
              还没有文章。去 <Link className="link" href="/library">内容库</Link> 导入第一篇吧。
            </div>
          )}
        </section>

        <div className="stack" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <section className="card card-pad">
            <div className="section-head">
              <h2>最近的内容</h2>
              <Link className="more" href="/library">内容库</Link>
            </div>
            <div>
              {recent.map((item) => (
                <Link key={item.id} href={`/reader/${item.id}`} className="content-row" style={{ textDecoration: 'none' }}>
                  <div className="thumb g1">读</div>
                  <div className="grow">
                    <div className="t">{item.title}</div>
                    <div className="m">
                      <span>{item.source}</span>
                      <span>{item.publishedDate}</span>
                    </div>
                  </div>
                  <div className="right small muted">{item.progress}%</div>
                </Link>
              ))}
            </div>
          </section>
          <section className="card card-pad">
            <div className="section-head">
              <h2>快捷入口</h2>
            </div>
            <div className="row wrap gap-8">
              <Link className="btn btn-soft" href="/notebook">
                <Sparkles size={15} /> 笔记本
              </Link>
              <Link className="btn btn-soft" href="/tags">
                <Tags size={15} /> 标签管理
              </Link>
              <Link className="btn btn-soft" href="/review">
                <RotateCcw size={15} /> 复习
              </Link>
            </div>
            <div className="small muted mt-12" style={{ lineHeight: 1.7 }}>
              词条 {overview.words} 条 · 句子 {overview.sentences} 句 · 小知识 {overview.knowledge} 条 · 标签 {overview.tags} 个
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
