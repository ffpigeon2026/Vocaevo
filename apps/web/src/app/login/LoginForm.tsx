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
        </div>
      ) : null}
    </AuthShell>
  );
}
