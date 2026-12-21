'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { clientFetch } from '@/components/client-fetch';
import { toast } from '@/components/toast';

export type DueCardDto = {
  cardId: string;
  lemma: string;
  phonetic: string | null;
  pos: string | null;
  definition: string | null;
  userDefinition: string | null;
  context: string | null;
  sourceTitle: string | null;
};

type KnowledgePreview = {
  id: string;
  content: string;
  supplement: string | null;
  source: string;
};

const RATINGS = [
  { value: 1, key: 'again', label: 'Again', sub: '想不起 / 想错 · 1 分钟' },
  { value: 2, key: 'hard', label: 'Hard', sub: '吃力 / 犹豫 / 猜对 · 6 分钟' },
  { value: 3, key: 'good', label: 'Good', sub: '正常想起 · 1 天' },
  { value: 4, key: 'easy', label: 'Easy', sub: '脱口而出 · 4 天' },
] as const;

export function ReviewClient({
  initialQueue,
  knowledge,
  userName,
}: {
  initialQueue: DueCardDto[];
  knowledge: KnowledgePreview[];
  userName: string;
}) {
  const [queue, setQueue] = useState(initialQueue);
  const [reviewed, setReviewed] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  const current = queue[0] ?? null;
  const total = initialQueue.length;

  async function rate(value: number) {
    if (!current || pending) return;
    setPending(true);
    setError('');
    try {
      await clientFetch('/api/reviews', {
        method: 'POST',
        body: JSON.stringify({ cardId: current.cardId, rating: value }),
      });
      setQueue((prev) => {
        const [head, ...rest] = prev;
        if (!head) return prev;
        return value === 1 ? [...rest, head] : rest;
      });
      if (value !== 1) setReviewed((v) => v + 1);
      setRevealed(false);
      toast(value === 1 ? '已记为 Again，卡片会回到队尾' : '已记录评分');
    } catch (e) {
      setError(e instanceof Error ? e.message : '评分失败，请重试');
    } finally {
      setPending(false);
    }
  }

  const toggleReveal = useCallback(() => setRevealed((v) => !v), []);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (!current || pending) return;
      if (e.code === 'Space') {
        e.preventDefault();
        toggleReveal();
        return;
      }
      if (['1', '2', '3', '4'].includes(e.key)) {
        e.preventDefault();
        void rate(Number(e.key));
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, pending, toggleReveal]);

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">复习 · FSRS</div>
          <h1>今天要记住的，交给复习节奏。</h1>
          <p className="lede">
            {userName}，卡片正面只给单词与原句语境，释义可按需点开查看，<strong>不必先看释义才能评分</strong>；直接按 1–4 或点击下方按钮选择 Again / Hard / Good / Easy，按空格可显示 / 收起释义。Again 会回到今日队尾。
          </p>
        </div>
      </div>

      <div className="review-layout" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 300px', gap: 24, alignItems: 'start' }}>
        <section className="review-main" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {current ? (
            <>
              <div className="review-card-head" style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
                <div className="tt" style={{ fontSize: 14, fontWeight: 650 }}>
                  本次复习 <small className="muted" style={{ fontWeight: 400 }}>剩余 {queue.length} 张 · 已完成 {reviewed} 张</small>
                </div>
                <span className="spacer" />
                <span className="small muted">本轮共 {total} 张</span>
              </div>

              <div className="flashcard" id="flashcard" aria-live="polite" onClick={() => { if (!revealed) setRevealed(true); }} style={{ cursor: revealed ? 'default' : 'pointer' }}>
                <div className="fc-tag">
                  <span className="badge badge-outline">词条 · 认词卡</span>
                  <span className="badge badge-ai">FSRS</span>
                </div>
                <div className="fc-word">{current.lemma}</div>
                <div className="fc-phon">{current.phonetic || '（短语无音标）'} {current.pos ? `· ${current.pos}` : ''}</div>
                {current.context ? (
                  <div className="fc-sentence">
                    {current.context}
                  </div>
                ) : null}
                {current.sourceTitle ? <div className="fc-source">来源：{current.sourceTitle}</div> : null}
                {revealed ? (
                  <div className="fc-back">
                    <div className="fc-block">
                      <div className="k">{current.userDefinition ? '我的释义' : 'AI 释义'}</div>
                      <div className="fc-def-row">
                        <span className="pos">{current.pos || '释义'}</span>
                        <span className="def">{current.userDefinition || current.definition || '暂无释义'}</span>
                      </div>
                    </div>
                    <button type="button" className="btn btn-soft btn-sm" onClick={(e) => { e.stopPropagation(); toggleReveal(); }}>
                      收起释义 <span className="small muted">空格</span>
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="fc-hint">可以直接选择下方评分；也可以按空格或点击下方按钮查看释义</div>
                    <button
                      type="button"
                      className="btn btn-soft fc-reveal"
                      onClick={(e) => { e.stopPropagation(); toggleReveal(); }}
                    >
                      显示释义 <span className="small muted">空格</span>
                    </button>
                  </>
                )}
              </div>

              <div className="rate-row" id="rate-row" style={{ marginTop: 4 }}>
                {RATINGS.map((r) => (
                  <button
                    key={r.value}
                    type="button"
                    className={`rate-btn ${r.key}`}
                    data-rating={r.value}
                    disabled={pending}
                    onClick={() => void rate(r.value)}
                  >
                    <span className="rt"><kbd>{r.value}</kbd> {r.label}</span>
                    <span className="rd">{r.sub}</span>
                  </button>
                ))}
              </div>
              <div className="small muted" id="review-hint" style={{ textAlign: 'center' }}>
                可直接评分：Again 想不起 · Hard 很吃力 · Good 正常想起 · Easy 脱口而出。
              </div>
              {error ? <div className="field-error" style={{ textAlign: 'center' }} role="alert">{error}</div> : null}
            </>
          ) : (
            <div className="card card-pad review-done">
              <div style={{ fontSize: 40 }}>✓</div>
              <h2>{total === 0 ? '今天没有到期的卡片' : '本轮复习完成'}</h2>
              <p>
                {total === 0
                  ? '可以去内容库读一篇文章、加入新词条，或者读一读小知识。'
                  : `已完成 ${reviewed} 张卡片；FSRS 已根据你的评分安排了下次到期时间。`}
              </p>
              <div className="row wrap gap-8" style={{ justifyContent: 'center', marginTop: 16 }}>
                <Link className="btn btn-primary" href="/library">去内容库阅读</Link>
                <Link className="btn btn-ghost" href="/notebook">去笔记本</Link>
              </div>
            </div>
          )}
        </section>

        <aside className="stack" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <section className="card card-pad">
            <div className="section-head" style={{ marginBottom: 8 }}>
              <h2>今日队列</h2>
              <span className="badge badge-outline">本地</span>
            </div>
            <div className="queue-box">
              <div className="q-item"><span>待复习（到期卡）</span><b>{current ? queue.length : 0}</b></div>
              <div className="q-item"><span>已复习（本次）</span><b>{reviewed}</b></div>
              <div className="q-item"><span>来源</span><b>词条卡片</b></div>
            </div>
          </section>

          <section className="card card-pad">
            <div className="card-title mb-8">评分怎么选？</div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}><span className="rg-key again">Again</span><div><b style={{ display: 'block', fontSize: 12 }}>想不起来 / 想错了</b><span className="xsmall muted">完全没印象或答错：重来，回到今日队尾。</span></div></div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}><span className="rg-key hard">Hard</span><div><b style={{ display: 'block', fontSize: 12 }}>想起来了，但很吃力</b><span className="xsmall muted">犹豫很久、需要提示或靠猜才答对：缩短间隔。</span></div></div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}><span className="rg-key good">Good</span><div><b style={{ display: 'block', fontSize: 12 }}>正常想起，答对了</b><span className="xsmall muted">没有提示，稍微思考后回忆正确：正常节奏。</span></div></div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}><span className="rg-key easy">Easy</span><div><b style={{ display: 'block', fontSize: 12 }}>几乎脱口而出</b><span className="xsmall muted">非常确定、毫不费力：拉长间隔。</span></div></div>
            </div>
            <div className="xsmall muted mt-12" style={{ lineHeight: 1.7 }}>
              按真实感受评分：别为了少复习而选 Easy，也别答对了还选 Again。按钮上的间隔为演示说明，实际间隔由 FSRS 按卡片历史计算。
            </div>
          </section>

          {knowledge.length ? (
            <section className="card card-pad">
              <div className="section-head" style={{ marginBottom: 8 }}>
                <h2>小知识 · 读一读</h2>
                <Link className="more" href="/notebook">笔记本</Link>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {knowledge.slice(0, 3).map((k) => (
                  <div key={k.id}>
                    <div className="small" style={{ lineHeight: 1.65 }}>{k.content.slice(0, 72)}{k.content.length > 72 ? '…' : ''}</div>
                    {k.supplement ? <div className="xsmall muted mt-8">我的补充：{k.supplement}</div> : null}
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </aside>
      </div>
    </>
  );
}
