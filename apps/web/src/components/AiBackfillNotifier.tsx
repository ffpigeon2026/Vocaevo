'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { toast } from './toast';

type Pending = { words: number; sentences: number; contents: number; paragraphs: number };
type Processed = Pending;
type StatusPayload = { configured: boolean; pending: Pending; total: number };
type BatchPayload = StatusPayload & {
  busy?: boolean;
  failed?: boolean;
  processed?: Processed;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function describe(items: Pending): string {
  const parts: string[] = [];
  if (items.words > 0) parts.push(`${items.words} 个词条`);
  if (items.sentences > 0) parts.push(`${items.sentences} 个句子`);
  if (items.contents > 0) parts.push(`${items.contents} 篇文章（${items.paragraphs} 段）`);
  return parts.join('、');
}

export function AiBackfillNotifier() {
  const router = useRouter();
  const [state, setState] = useState<'idle' | 'running' | 'done' | 'error'>('idle');
  const [summary, setSummary] = useState<Processed | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function run() {
      try {
        const statusResponse = await fetch('/api/ai/backfill', { cache: 'no-store' });
        if (!statusResponse.ok) return;
        const status = (await statusResponse.json()) as StatusPayload;
        if (cancelled || !status.configured || status.total === 0) return;

        setState('running');
        toast(`检测到 ${describe(status.pending)}待 AI 补全，正在自动处理…`, 'ok', 4500);

        const totals: Processed = { words: 0, sentences: 0, contents: 0, paragraphs: 0 };
        let remaining = status.total;
        let stalledRounds = 0;

        for (let round = 0; round < 200 && remaining > 0 && !cancelled; round++) {
          const response = await fetch('/api/ai/backfill', { method: 'POST' });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const batch = (await response.json()) as BatchPayload;
          if (batch.busy) {
            await sleep(800);
            continue;
          }
          if (batch.processed) {
            totals.words += batch.processed.words;
            totals.sentences += batch.processed.sentences;
            totals.contents += batch.processed.contents;
            totals.paragraphs += batch.processed.paragraphs;
          }
          remaining = batch.total;
          if (remaining === 0) break;
          const progressed =
            (batch.processed?.words ?? 0) +
            (batch.processed?.sentences ?? 0) +
            (batch.processed?.contents ?? 0);
          if (progressed === 0) {
            stalledRounds++;
            if (stalledRounds >= 2) break;
            await sleep(1200);
          } else {
            stalledRounds = 0;
          }
        }

        if (cancelled) return;
        const completed = totals.words + totals.sentences + totals.contents;
        if (completed > 0) {
          setSummary(totals);
          setState('done');
          router.refresh();
          toast(`AI 自动补全完成：${describe(totals)}`, 'ok', 6000);
        }
        if (remaining > 0) {
          setState('error');
          toast(`仍有 ${remaining} 项待 AI 补全未完成，失败原因已记录到「运行日志」`, 'warn', 6500);
        }
      } catch {
        if (cancelled) return;
        setState('error');
        toast('AI 自动补全暂时失败，详情已记录到「运行日志」，稍后刷新页面会继续重试', 'warn', 6500);
      }
    }
    void run();
    return () => {
      cancelled = true;
    };
  }, [router]);

  if (state === 'running') {
    return (
      <span
        className="badge badge-ai"
        title="正在自动补全待 AI 处理的词条、句子译文和文章段落译文"
      >
        AI 自动补全中…
      </span>
    );
  }
  if (state === 'done' && summary) {
    const completed = summary.words + summary.sentences + summary.contents;
    return (
      <span className="badge badge-green" title={`已自动补全：${describe(summary)}`}>
        AI 已补全 {completed} 项
      </span>
    );
  }
  if (state === 'error') {
    return (
      <Link className="badge badge-amber" href="/logs" title="部分内容尚未补全，点击查看失败原因">
        AI 补全待重试 · 查看日志
      </Link>
    );
  }
  return null;
}
