'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  BarChart3,
  Bell,
  BookOpen,
  FileText,
  Home,
  Library,
  LogOut,
  Plus,
  RotateCcw,
  Search,
  Tags,
  UserRound,
} from 'lucide-react';
import type { ReactNode } from 'react';
import type { AuthUser } from '@/shared/types';
import { AiBackfillNotifier } from './AiBackfillNotifier';

const NAV_GROUPS = [
  {
    label: '学习',
    items: [
      { href: '/home', label: '今日', icon: Home },
      { href: '/library', label: '内容库', icon: Library },
    ],
  },
  {
    label: '资产',
    items: [
      { href: '/review', label: '复习', icon: RotateCcw },
      { href: '/notebook', label: '笔记本', icon: BookOpen },
      { href: '/stats', label: '统计', icon: BarChart3 },
    ],
  },
  {
    label: '系统',
    items: [
      { href: '/tags', label: '标签管理', icon: Tags },
      { href: '/logs', label: '运行日志', icon: FileText },
    ],
  },
];

const TITLES: Array<{ match: RegExp; title: string; crumb: string }> = [
  { match: /^\/home/, title: '今日', crumb: '阅读闭环 · 今日任务' },
  { match: /^\/library/, title: '内容库', crumb: '文章与阅读材料' },
  { match: /^\/reader/, title: '阅读器', crumb: '精读 · 查词 · 标注' },
  { match: /^\/review/, title: '复习', crumb: 'FSRS · 认词卡' },
  { match: /^\/notebook/, title: '笔记本', crumb: '词条 · 句子 · 小知识' },
  { match: /^\/tags/, title: '标签管理', crumb: '统一标签树' },
  { match: /^\/logs/, title: '运行日志', crumb: '关键运行事件与失败原因' },
  { match: /^\/stats/, title: '统计', crumb: '阅读沉淀与标签分析' },
];

export function AppShell({ user, demo, children }: { user: AuthUser; demo: boolean; children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  }
  const meta = TITLES.find((t) => t.match.test(pathname)) ?? { title: 'Vocaevo', crumb: '阅读版' };
  return (
    <div className="app">
      <aside className="sidebar">
        <Link className="brand" href="/home">
          <svg className="brand-mark" viewBox="0 0 40 40" aria-hidden="true">
            <rect x="3" y="3" width="34" height="34" rx="11" fill="rgba(255,255,255,.12)" />
            <path d="M12 13.5c4.2-2.6 8.4-2.6 12.6 0V27c-4.2-2.5-8.4-2.5-12.6 0V13.5Z" fill="#f5e9d0" />
            <path d="M24.6 13.5c1.1-.7 2.2-1.1 3.4-1.3V26c-1.2.2-2.3.6-3.4 1.3V13.5Z" fill="#e7b965" />
          </svg>
          <div>
            <div className="brand-name">Vocaevo</div>
            <div className="brand-sub">Reading · {demo ? 'Demo 演示' : 'Production 生产'}</div>
          </div>
        </Link>

        {NAV_GROUPS.map((group) => (
          <div className="nav-group" key={group.label}>
            <div className="nav-label">{group.label}</div>
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link key={item.href} href={item.href} className={`nav-item${active ? ' active' : ''}`}>
                  <span className="nav-ico">
                    <Icon size={16} strokeWidth={1.8} />
                  </span>
                  {item.label}
                </Link>
              );
            })}
          </div>
        ))}

        <div className="sidebar-foot">
          <div className="user-card">
            <div className="avatar">{user.name.slice(0, 1) || '夏'}</div>
            <div style={{ minWidth: 0 }}>
              <div className="name">{user.name}</div>
              <div className="meta">{user.timezone}</div>
            </div>
          </div>
          <button type="button" className="nav-item" onClick={logout} style={{ width: '100%', border: 0, background: 'transparent', cursor: 'pointer' }}>
            <span className="nav-ico">
              <LogOut size={16} strokeWidth={1.8} />
            </span>
            退出登录
          </button>
          <div className="sidebar-note">
            {demo
              ? '演示环境：包含 seed 演示数据，仅用于体验；AI 未配置 Key 时使用本地回退。'
              : '生产环境：空系统启动，不包含演示数据；数据仅属于当前账号。'}
          </div>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div>
            <div className="tt" style={{ fontSize: 14, fontWeight: 650 }}>{meta.title}</div>
            <div className="xsmall muted">{meta.crumb}</div>
          </div>
          <div className="topbar-search">
            <Search size={14} />
            <input placeholder="搜索文章、词条…（即将支持）" aria-label="搜索" />
          </div>
          <span className={`badge ${demo ? 'badge-amber' : 'badge-green'}`}>{demo ? '演示环境' : '生产环境'}</span>
          <AiBackfillNotifier />
          <Link className="due-pill" href="/review">
            <Bell size={14} />
            今日待复习
          </Link>
          <div className="topbar-user">
            <UserRound size={15} />
            {user.name}
          </div>
        </header>
        <main className="content">{children}</main>
      </div>
    </div>
  );
}

export function EmptyState({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="lib-empty">
      <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--ink-2)' }}>{title}</div>
      {hint ? <div className="small muted" style={{ marginTop: 6 }}>{hint}</div> : null}
      {action ? <div style={{ marginTop: 14 }}>{action}</div> : null}
    </div>
  );
}

export const icons = { FileText, Plus };
