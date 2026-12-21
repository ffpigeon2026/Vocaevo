import type { ReactNode } from 'react';
import type { AppEnv } from '@/shared/env';

export function AuthShell({ appEnv, children }: { appEnv: AppEnv; children: ReactNode }) {
  const demo = appEnv === 'demo';
  return (
    <div className="auth-page">
      <aside className="auth-aside">
        <div>
          <div className="brand" style={{ padding: 0 }}>
            <svg className="brand-mark" viewBox="0 0 40 40" width="38" height="38" aria-hidden="true">
              <circle cx="13.5" cy="13.5" r="9" fill="#7cc7a4" opacity="0.92" />
              <circle cx="26.5" cy="13.5" r="9" fill="#f0c067" opacity="0.95" />
              <circle cx="13.5" cy="26.5" r="9" fill="#5da5d8" opacity="0.9" />
              <circle cx="26.5" cy="26.5" r="11" fill="#dd8aa0" opacity="0.92" />
              <circle cx="20" cy="20" r="4.2" fill="#0f3328" />
              <circle cx="20" cy="20" r="1.7" fill="#fff" />
            </svg>
            <div>
              <div className="brand-name">Vocaevo</div>
              <div className="brand-sub">{demo ? 'Lifelong English · Demo 演示环境' : 'Lifelong English · Production 生产环境'}</div>
            </div>
          </div>
        </div>
        <div>
          <h1>
            每个月的积累，
            <br />
            都在同一条时间线上。
          </h1>
          <p>读文章、查词、记句子与小知识、用 FSRS 复习：把每一次遇见留在同一条时间线上，以时间为轴回看自己的成长。</p>
          <div className="feature-list">
            <div className="auth-feature">
              <div className="ico">读</div>
              <div>
                <div className="t">阅读闭环 · 第一个可用纵向</div>
                <div className="d">导入文章 → 查词 → 加入笔记本 → FSRS 复习</div>
              </div>
            </div>
            <div className="auth-feature">
              <div className="ico">签</div>
              <div>
                <div className="t">统一标签树</div>
                <div className="d">文章、词条、句子、小知识共用多维标签，AI 推荐可调</div>
              </div>
            </div>
            <div className="auth-feature">
              <div className="ico">隔</div>
              <div>
                <div className="t">多用户强隔离</div>
                <div className="d">你的内容、生词、句子与复习记录只有你能看到</div>
              </div>
            </div>
          </div>
        </div>
      </aside>
      <main className="auth-main">
        <div className="auth-card">
          <div className="row gap-8" style={{ marginBottom: 10 }}>
            <span className={`badge ${demo ? 'badge-amber' : 'badge-green'}`}>{demo ? '演示环境' : '生产环境'}</span>
            <span className="xsmall muted">{demo ? '包含演示数据，仅用于体验' : '空系统启动，首次使用需先创建管理员账号'}</span>
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}
