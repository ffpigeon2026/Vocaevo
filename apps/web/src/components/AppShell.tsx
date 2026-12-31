'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  BarChart3,
  Bell,
  BookOpen,
  BookMarked,
  FileText,
  Home,
  Library,
  LogOut,
  MessageSquareText,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RotateCcw,
  Search,
  Tags,
  UserRound,
} from 'lucide-react';
import { useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
import type { AuthUser } from '@/shared/types';
import { AiBackfillNotifier } from './AiBackfillNotifier';
import { RouteScrollMemory } from './RouteScrollMemory';

const SIDEBAR_STORAGE_KEY = 'vocaevo:sidebar-collapsed';
const sidebarListeners = new Set<() => void>();
let sidebarCollapsed: boolean | null = null;

function readSidebarCollapsed() {
  if (sidebarCollapsed === null) {
    try {
      sidebarCollapsed = window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
    } catch {
      sidebarCollapsed = false;
    }
  }
  return sidebarCollapsed;
}

function subscribeSidebar(listener: () => void) {
  sidebarListeners.add(listener);
  function onStorage(event: StorageEvent) {
    if (event.key !== null && event.key !== SIDEBAR_STORAGE_KEY) return;
    sidebarCollapsed = event.newValue === '1';
    listener();
  }
  window.addEventListener('storage', onStorage);
  return () => {
    sidebarListeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

function getServerSidebarCollapsed() {
  return false;
}

function setSidebarCollapsed(next: boolean) {
  sidebarCollapsed = next;
  try {
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? '1' : '0');
  } catch {
    // Storage may be unavailable (private mode, etc.); the in-memory state still updates.
  }
  for (const listener of sidebarListeners) listener();
}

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
      { href: '/prompts', label: '提示词管理', icon: MessageSquareText },
      { href: '/dictionaries', label: '字典管理', icon: BookMarked },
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
  { match: /^\/notebook/, title: '笔记本', crumb: '词条 · 句子（语篇衔接 / 断句 / 时态分析 / 语块） · 小知识' },
  { match: /^\/prompts/, title: '提示词管理', crumb: '统一维护各功能的 AI 提示词' },
  { match: /^\/dictionaries/, title: '字典管理', crumb: '统一维护系统字典与语块细分类' },
  { match: /^\/tags/, title: '标签管理', crumb: '统一标签树' },
  { match: /^\/logs/, title: '运行日志', crumb: '关键运行事件与失败原因' },
  { match: /^\/stats/, title: '统计', crumb: '阅读沉淀与标签分析' },
];

const SECTION_STORAGE_KEY = 'vocaevo:section-routes';
const READER_SECTION_ROOTS = ['/home', '/library'] as const;

type SectionRoutes = Record<string, string>;
const EMPTY_SECTION_ROUTES: SectionRoutes = {};
const sectionListeners = new Set<() => void>();
let sectionRoutesCache: SectionRoutes | null = null;

function getServerSectionRoutes(): SectionRoutes {
  return EMPTY_SECTION_ROUTES;
}

function readSectionRoutes(): SectionRoutes {
  if (typeof window === 'undefined') return EMPTY_SECTION_ROUTES;
  if (sectionRoutesCache) return sectionRoutesCache;
  try {
    const raw = window.sessionStorage.getItem(SECTION_STORAGE_KEY);
    const result: SectionRoutes = {};
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      for (const root of READER_SECTION_ROOTS) {
        const value = parsed[root];
        if (typeof value === 'string' && (value === root || value.startsWith('/reader/'))) {
          result[root] = value;
        }
      }
    }
    sectionRoutesCache = result;
    return result;
  } catch {
    sectionRoutesCache = {};
    return sectionRoutesCache;
  }
}

function subscribeSectionRoutes(listener: () => void) {
  sectionListeners.add(listener);
  function onStorage(event: StorageEvent) {
    if (event.key !== null && event.key !== SECTION_STORAGE_KEY) return;
    sectionRoutesCache = null;
    listener();
  }
  window.addEventListener('storage', onStorage);
  return () => {
    sectionListeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

function recordSectionRoute(root: string, pathname: string) {
  const current = readSectionRoutes();
  const next: SectionRoutes = { ...current };
  for (const item of READER_SECTION_ROOTS) {
    if (item !== root && next[item] === pathname) next[item] = item;
  }
  if (next[root] === pathname) return;
  next[root] = pathname;
  sectionRoutesCache = next;
  try {
    window.sessionStorage.setItem(SECTION_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage may be unavailable; in-memory state still works for this SPA session.
  }
  for (const listener of sectionListeners) listener();
}

function sectionForReaderOrigin(pathname: string | null): string | null {
  if (!pathname) return null;
  for (const root of READER_SECTION_ROOTS) {
    if (pathname === root || pathname.startsWith(`${root}/`)) return root;
  }
  return null;
}

export function AppShell({ user, demo, children }: { user: AuthUser; demo: boolean; children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const collapsed = useSyncExternalStore(subscribeSidebar, readSidebarCollapsed, getServerSidebarCollapsed);
  const sectionRoutes = useSyncExternalStore(
    subscribeSectionRoutes,
    readSectionRoutes,
    getServerSectionRoutes,
  );
  const previousPathRef = useRef<string | null>(null);

  useEffect(() => {
    const previous = previousPathRef.current;
    previousPathRef.current = pathname;

    if (pathname === '/home' || pathname === '/library') {
      recordSectionRoute(pathname, pathname);
    } else if (pathname.startsWith('/reader/')) {
      const targetRoot = sectionForReaderOrigin(previous);
      if (targetRoot) recordSectionRoute(targetRoot, pathname);
    }
  }, [pathname]);

  const activeSection = pathname.startsWith('/reader/')
    ? (READER_SECTION_ROOTS.find((root) => sectionRoutes[root] === pathname) ?? null)
    : null;

  function navHref(root: string) {
    if (!(READER_SECTION_ROOTS as readonly string[]).includes(root)) return root;
    const currentSection = activeSection ?? (pathname === root ? root : null);
    if (currentSection === root) return root;
    const remembered = sectionRoutes[root];
    return remembered && remembered !== root ? remembered : root;
  }

  function toggleSidebar() {
    setSidebarCollapsed(!collapsed);
  }

  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  }
  const meta = TITLES.find((t) => t.match.test(pathname)) ?? { title: 'Vocaevo', crumb: '阅读版' };
  return (
    <div className={`app${collapsed ? ' sidebar-collapsed' : ''}`}>
      <RouteScrollMemory />
      <aside className="sidebar" id="app-sidebar">
        <Link className="brand" href="/home" aria-label="Vocaevo 首页">
          <svg className="brand-mark" viewBox="0 0 40 40" aria-hidden="true">
            <rect x="3" y="3" width="34" height="34" rx="11" fill="rgba(255,255,255,.12)" />
            <path d="M12 13.5c4.2-2.6 8.4-2.6 12.6 0V27c-4.2-2.5-8.4-2.5-12.6 0V13.5Z" fill="#f5e9d0" />
            <path d="M24.6 13.5c1.1-.7 2.2-1.1 3.4-1.3V26c-1.2.2-2.3.6-3.4 1.3V13.5Z" fill="#e7b965" />
          </svg>
          <div className="brand-copy">
            <div className="brand-name">Vocaevo</div>
            <div className="brand-sub">Reading · {demo ? 'Demo 演示' : 'Production 生产'}</div>
          </div>
        </Link>

        {NAV_GROUPS.map((group) => (
          <div className="nav-group" key={group.label}>
            <div className="nav-label">{group.label}</div>
            {group.items.map((item) => {
              const Icon = item.icon;
              const active =
                activeSection === item.href ||
                pathname === item.href ||
                pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={navHref(item.href)}
                  className={`nav-item${active ? ' active' : ''}`}
                  title={collapsed ? item.label : undefined}
                  aria-label={collapsed ? item.label : undefined}
                >
                  <span className="nav-ico">
                    <Icon size={16} strokeWidth={1.8} />
                  </span>
                  <span className="nav-text">{item.label}</span>
                </Link>
              );
            })}
          </div>
        ))}

        <div className="sidebar-foot">
          <div className="user-card" title={collapsed ? `${user.name} · ${user.timezone}` : undefined}>
            <div className="avatar">{user.name.slice(0, 1) || '夏'}</div>
            <div className="user-card-copy" style={{ minWidth: 0 }}>
              <div className="name">{user.name}</div>
              <div className="meta">{user.timezone}</div>
            </div>
          </div>
          <button
            type="button"
            className="nav-item nav-logout"
            onClick={logout}
            title={collapsed ? '退出登录' : undefined}
            aria-label={collapsed ? '退出登录' : undefined}
          >
            <span className="nav-ico">
              <LogOut size={16} strokeWidth={1.8} />
            </span>
            <span className="nav-text">退出登录</span>
          </button>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <button
            type="button"
            className="sidebar-toggle"
            onClick={toggleSidebar}
            title={collapsed ? '展开侧边栏' : '收起侧边栏'}
            aria-label={collapsed ? '展开侧边栏' : '收起侧边栏'}
            aria-expanded={!collapsed}
            aria-controls="app-sidebar"
          >
            {collapsed ? <PanelLeftOpen size={18} strokeWidth={1.8} /> : <PanelLeftClose size={18} strokeWidth={1.8} />}
          </button>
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
