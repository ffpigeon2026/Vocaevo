import Link from 'next/link';
import { requireUser } from '@/shared/auth';
import { getOverview, getTagUsage } from '@/modules/stats/service';

export const dynamic = 'force-dynamic';

export default async function StatsPage() {
  const user = await requireUser();
  const [overview, tagUsage] = await Promise.all([getOverview(user.id), getTagUsage(user.id)]);
  const top = tagUsage.slice(0, 12);

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">统计 · Stats</div>
          <h1>看见自己的积累。</h1>
          <p className="lede">统计按本地数据库实时汇总；多维度标签分析基于统一标签树与四类原始材料的标签分配。</p>
        </div>
        <Link className="btn btn-ghost" href="/tags">去标签管理</Link>
      </div>

      <div className="stat-row mb-16" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
        <div className="stat"><div className="label">累计文章</div><div className="value">{overview.contents} <small>篇</small></div><div className="delta">内容库中的原始材料</div></div>
        <div className="stat"><div className="label">累计词条</div><div className="value">{overview.words} <small>条</small></div><div className="delta">已掌握 {overview.masteredWords} 条</div></div>
        <div className="stat"><div className="label">累计复习</div><div className="value">{overview.reviewsCompleted} <small>次</small></div><div className="delta">已复习 {overview.reviewedCards} 张卡</div></div>
        <div className="stat"><div className="label">标签总数</div><div className="value">{overview.tags} <small>个</small></div><div className="delta">统一标签树</div></div>
      </div>

      <div className="grid grid-2" style={{ gap: 18, alignItems: 'start' }}>
        <section className="card card-pad">
          <div className="section-head">
            <h2>原始材料概览</h2>
          </div>
          <div className="stat-row" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', marginBottom: 0 }}>
            <div className="stat"><div className="label">文章</div><div className="value">{overview.contents}</div></div>
            <div className="stat"><div className="label">词条</div><div className="value">{overview.words}</div></div>
            <div className="stat"><div className="label">句子</div><div className="value">{overview.sentences}</div></div>
            <div className="stat"><div className="label">小知识</div><div className="value">{overview.knowledge}</div></div>
          </div>
        </section>
        <section className="card card-pad">
          <div className="section-head">
            <h2>词条状态</h2>
          </div>
          <div className="queue-box">
            {([
              ['new', '新词'],
              ['learning', '学习中'],
              ['mastered', '已掌握'],
              ['ignored', '已忽略'],
            ] as const).map(([key, label]) => (
              <div className="q-item" key={key}>
                <span>{label}</span>
                <b>{overview.wordsByStatus[key] ?? 0}</b>
              </div>
            ))}
          </div>
          <div className="small muted mt-12" style={{ lineHeight: 1.7 }}>
            今日待复习 {overview.dueCards} 张。复习页可直接评分，不强制先显示释义。
          </div>
        </section>
      </div>

      <section className="card card-pad mt-16">
        <div className="section-head">
          <div>
            <h2>多维度标签分析</h2>
            <div className="card-sub">按统一标签汇总文章 / 词条 / 句子 / 小知识的标签引用次数</div>
          </div>
          <span className="badge badge-outline">SQL 实时聚合</span>
        </div>
        <div className="row wrap gap-8">
          {top.length ? (
            top.map((tag) => (
              <span key={tag.tagId} className="chip" style={{ cursor: 'default' }} title={tag.materialTypes.join(' / ')}>
                <span className="tag-pill">{tag.name}</span>
                <span className="xsmall muted">{tag.usage} 次</span>
              </span>
            ))
          ) : (
            <span className="small muted">暂无标签数据</span>
          )}
        </div>
        <div className="xsmall muted mt-12" style={{ lineHeight: 1.7 }}>
          当前为本地演示数据；后续可继续按标签、材料类型与时间窗口做交叉分析，并增加物化视图与内部看板。
        </div>
      </section>
    </>
  );
}
