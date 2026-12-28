import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Next.js 16 Cache Components 会在客户端导航时用 React <Activity>
  // 保留最近访问过的路由（组件状态、DOM、滚动位置），实现一级路由缓存。
  cacheComponents: true,
  partialPrefetching: true,
};

export default nextConfig;
