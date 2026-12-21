'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { AppEnv } from '@/shared/env';
import { AuthShell } from './AuthShell';

export function LoginForm({ appEnv }: { appEnv: AppEnv }) {
  const router = useRouter();
  const demo = appEnv === 'demo';
  const [email, setEmail] = useState(demo ? 'demo@vocaevo.local' : '');
  const [password, setPassword] = useState(demo ? 'vocaevo-demo' : '');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const payload = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(payload.error || '登录失败');
      router.push('/home');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败');
      setLoading(false);
    }
  }

  return (
    <AuthShell appEnv={appEnv}>
      <h2>欢迎回来</h2>
      <p className="sub">使用账号登录你的 Vocaevo 学习空间。</p>
      <form className="col gap-12" onSubmit={submit}>
        <div className="field">
          <label htmlFor="login-email">邮箱</label>
          <input
            id="login-email"
            className="input"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            autoComplete="email"
            required
          />
        </div>
        <div className="field">
          <label htmlFor="login-password">密码</label>
          <input
            id="login-password"
            className="input"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="输入密码"
            autoComplete="current-password"
            required
          />
        </div>
        {error ? <div className="field-error" role="alert">{error}</div> : null}
        <button className="btn btn-primary btn-lg w-full" type="submit" disabled={loading}>
          {loading ? '登录中…' : '登录'}
        </button>
      </form>
      {demo ? (
        <div className="demo-note">
          <b>演示环境演示账号</b>：demo@vocaevo.local / vocaevo-demo
          <br />
          演示环境包含 4 篇示例文章、词条、句子、小知识和 49 个标签；生产环境为空系统，不提供演示账号。
        </div>
      ) : (
        <div className="demo-note">
          这是生产环境：系统初始为空，不包含演示文章与演示账号。首次部署时请由管理员在初始化页面创建第一个账号；之后账号由管理员创建或邀请。
        </div>
      )}
    </AuthShell>
  );
}
