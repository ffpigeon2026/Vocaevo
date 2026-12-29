import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // 抓取层使用 undici 的 ProxyAgent 走系统/环境变量代理，保持为 Node 外部依赖。
  serverExternalPackages: ['undici'],
  // Next.js 16 Cache Components 会在客户端导航时用 React <Activity>
  // 保留最近访问过的路由（组件状态、DOM、滚动位置），实现一级路由缓存。
  cacheComponents: true,
  partialPrefetching: true,
};

export default nextConfig;
