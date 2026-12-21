import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'Vocaevo · 阅读工作台',
  description: 'Vocaevo 终身英语学习平台 · 阅读版 M1',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>
        {children}
        <div id="toast-root" />
      </body>
    </html>
  );
}
