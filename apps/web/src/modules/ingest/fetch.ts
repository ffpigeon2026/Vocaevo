import { findChallengeAdapter } from './challenges';
import type { ChallengeAdapter, ChallengeInput } from './challenges/types';
import { ingestFetch } from './http';

const DEFAULT_HEADERS = {
  'User-Agent': 'VocaevoBot/0.1 (+https://vocaevo.local; reading prototype)',
  Accept: 'text/html,application/xhtml+xml',
};

const DIRECT_FETCH_TIMEOUT_MS = 15_000;

type DirectFetchResult = { html: string; challenge: ChallengeAdapter | null };

async function fetchDirect(url: URL): Promise<DirectFetchResult> {
  let response: Response;
  try {
    response = await ingestFetch(url, {
      headers: DEFAULT_HEADERS,
      redirect: 'follow',
      signal: AbortSignal.timeout(DIRECT_FETCH_TIMEOUT_MS),
    });
  } catch (error) {
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      throw new Error('抓取超时（15 秒），请稍后重试或改用手动粘贴');
    }
    const cause =
      error instanceof Error && error.cause instanceof Error
        ? `：${error.cause.message}`
        : '';
    throw new Error(`抓取失败（网络连接失败${cause}），请检查网络或代理设置，或改用手动粘贴`);
  }
  const html = (await response.text()).slice(0, 2_500_000);
  const input: ChallengeInput = {
    url,
    status: response.status,
    headers: response.headers,
    html,
  };
  const challenge = findChallengeAdapter(input);
  if (challenge) return { html, challenge };
  if (!response.ok) throw new Error(`抓取失败（HTTP ${response.status}），请改用手动粘贴`);
  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('html') && !contentType.includes('text')) {
    throw new Error('该链接不是可提取的网页内容，请改用手动粘贴');
  }
  return { html, challenge: null };
}

/**
 * 抓取页面 HTML：先直连抓取；若被 Cloudflare 等 JS 人机验证拦截，
 * 交给对应的 challenge 适配器兜底（当前为用本机浏览器通过验证后再取回 HTML）。
 */
export async function fetchPageHtml(url: URL): Promise<string> {
  const page = await fetchDirect(url);
  if (!page.challenge) return page.html;

  const solved = await page.challenge.solve(url);
  if (!solved.ok) {
    throw new Error(
      `该网站开启了人机验证（${page.challenge.label}），服务端抓取被拦截，自动兜底未通过（${solved.reason}）；请稍后重试或改用手动粘贴`,
    );
  }
  return solved.html;
}
