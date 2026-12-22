'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { RefreshCw } from 'lucide-react';
import type { RuntimeLogDto } from '@/modules/logs/service';

const LEVEL_FILTERS = [
  { key: 'all', label: '全部' },
  { key: 'error', label: '错误' },
  { key: 'warn', label: '警告' },
  { key: 'info', label: '信息' },
] as const;

type LevelFilter = (typeof LEVEL_FILTERS)[number]['key'];

function levelMeta(level: string): { label: string; cls: string } {
  if (level === 'error') return { label: '错误', cls: 'badge-red' };
  if (level === 'warn') return { label: '警告', cls: 'badge-amber' };
  return { label: '信息', cls: 'badge-blue' };
}

function formatDetails(details: Record<string, unknown>): string {
  try {
    return JSON.stringify(details, null, 2);
  } catch {
    return String(details);
  }
}

export function LogsClient({ initialLogs, timezone }: { initialLogs: RuntimeLogDto[]; timezone: string }) {
  const router = useRouter();
  const [filter, setFilter] = useState<LevelFilter>('all');
  const logs = initialLogs;

  const counts = useMemo(() => {
    const result = { all: logs.length, error: 0, warn: 0, info: 0 };
    for (const log of logs) {
      if (log.level === 'error') result.error++;
      else if (log.level === 'warn') result.warn++;
      else result.info++;
    }
    return result;
  }, [logs]);

  const filtered = useMemo(
    () => (filter === 'all' ? logs : logs.filter((log) => log.level === filter)),
    [logs, filter],
  );

  const timeFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat('zh-CN', {
        timeZone: timezone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false,
      }),
    [timezone],
  );

  return (
    <>
      <div className="page-head">
        <div>
          <div className="eyebrow">运行日志 · Logs</div>
          <h1>关键运行事件，随时可查。</h1>
          <p className="lede">
            记录 AI 自动补全、翻译、抓取等关键流程的失败原因和结果。日志仅当前账号可见，最多展示最近 100 条。
          </p>
        </div>
        <button className="btn btn-soft" type="button" onClick={() => router.refresh()}>
          <RefreshCw size={14} /> 刷新日志
        </button>
      </div>

      <div className="stat-row mb-16" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}>
        <div className="stat"><div className="label">日志总数</div><div className="value">{counts.all} <small>条</small></div><div className="delta">最近 100 条</div></div>
        <div className="stat"><div className="label">错误</div><div className="value">{counts.error} <small>条</small></div><div className="delta">需要关注的失败</div></div>
        <div className="stat"><div className="label">警告</div><div className="value">{counts.warn} <small>条</small></div><div className="delta">已降级 / 部分成功</div></div>
        <div className="stat"><div className="label">信息</div><div className="value">{counts.info} <small>条</small></div><div className="delta">关键流程节点</div></div>
      </div>

      <div className="lib-toolbar">
        <div className="row wrap gap-6">
          {LEVEL_FILTERS.map((item) => (
            <button
              key={item.key}
              type="button"
              className={`chip${filter === item.key ? ' active' : ''}`}
              onClick={() => setFilter(item.key)}
            >
              {item.label} {counts[item.key]}
            </button>
          ))}
        </div>
        <span className="small muted">当前显示 {filtered.length} 条</span>
      </div>

      <section className="card" style={{ overflow: 'hidden' }}>
        {filtered.length === 0 ? (
          <div className="lib-empty">
            {logs.length === 0
              ? '暂无运行日志。发生 AI 补全失败、翻译降级或抓取异常等关键事件时，会记录在这里。'
              : '该级别下暂无日志，换个筛选条件试试。'}
          </div>
        ) : (
          filtered.map((log) => {
            const meta = levelMeta(log.level);
            const detailText = formatDetails(log.details);
            const hasDetails = Object.keys(log.details ?? {}).length > 0;
            return (
              <div className="log-row" key={log.id}>
                <div className="log-head">
                  <span className={`badge ${meta.cls}`}>{meta.label}</span>
                  <span className="log-category">{log.category}</span>
                  <span className="log-event">{log.event}</span>
                  <span className="log-time">{timeFormatter.format(new Date(log.createdAt))}</span>
                </div>
                <div className="log-message">{log.message}</div>
                {hasDetails ? (
                  <details className="log-details">
                    <summary>查看详情</summary>
                    <pre>{detailText}</pre>
                  </details>
                ) : null}
              </div>
            );
          })
        )}
      </section>
    </>
  );
}
