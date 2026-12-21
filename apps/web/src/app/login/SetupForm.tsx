'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { AppEnv } from '@/shared/env';
import { AuthShell } from './AuthShell';

export function SetupForm({ appEnv }: { appEnv: AppEnv }) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (password.length < 8) {
      setError('密码至少需要 8 位');
      return;
    }
    if (password !== confirm) {
      setError('两次输入的密码不一致');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, password }),
      });
      const payload = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(payload.error || '初始化失败');
      router.push('/home');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : '初始化失败');
      setLoading(false);
    }
  }

  return (
    <AuthShell appEnv={appEnv}>
      <h2>首次使用 · 创建管理员账号</h2>
      <p className="sub">当前数据库还是空的。创建第一个账号后即可开始使用；系统不会写入任何演示文章或演示数据。</p>
      <form className="col gap-12" onSubmit={submit}>
        <div className="field">
          <label htmlFor="setup-name">显示名</label>
          <input
            id="setup-name"
            className="input"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="例如：林知夏"
            autoComplete="name"
            required
          />
        </div>
        <div className="field">
          <label htmlFor="setup-email">邮箱</label>
          <input
            id="setup-email"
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
          <label htmlFor="setup-password">密码</label>
          <input
            id="setup-password"
            className="input"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="至少 8 位"
            autoComplete="new-password"
            minLength={8}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="setup-confirm">确认密码</label>
          <input
            id="setup-confirm"
            className="input"
            type="password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            placeholder="再输入一次密码"
            autoComplete="new-password"
            minLength={8}
            required
          />
        </div>
        {error ? <div className="field-error" role="alert">{error}</div> : null}
        <button className="btn btn-primary btn-lg w-full" type="submit" disabled={loading}>
          {loading ? '初始化中…' : '创建账号并进入'}
        </button>
      </form>
      <div className="demo-note">
        初始化只会创建管理员账号，系统保持空白；不会创建演示文章、词条、句子、小知识、阶段标签或标签。演示数据只存在于 <code>APP_ENV=demo</code> 环境。
      </div>
    </AuthShell>
  );
}
