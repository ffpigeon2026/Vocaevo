import { fetchHtmlWithBrowser } from '../browser-fetch';
import { flaresolverrEnabled, solveWithFlareSolverr } from './flaresolverr';
import type { ChallengeAdapter } from './types';

// Cloudflare 等站点人机验证页的典型特征。
const CHALLENGE_TITLE =
  /<title[^>]*>\s*(?:just a moment|attention required|please wait|请稍候|检查站点连接是否安全)/i;

export function looksLikeCloudflareChallengePage(html: string): boolean {
  return CHALLENGE_TITLE.test(html) || html.includes('/cdn-cgi/challenge-platform/');
}

export const cloudflareChallengeAdapter: ChallengeAdapter = {
  id: 'cloudflare',
  label: 'Cloudflare',
  matches({ headers, html }) {
    if (headers.get('cf-mitigated') === 'challenge') return true;
    // 有些挑战页以 200 或 503 返回，只能靠页面标题 / 挑战脚本特征识别。
    return looksLikeCloudflareChallengePage(html);
  },
  async solve(url) {
    const reasons: string[] = [];

    // 1) 配置了 FlareSolverr 时优先使用独立服务（适合无桌面的服务器环境）。
    if (flaresolverrEnabled()) {
      const result = await solveWithFlareSolverr(url);
      if (result.ok && !looksLikeCloudflareChallengePage(result.html)) return result;
      reasons.push(result.ok ? 'FlareSolverr 仍停留在人机验证页' : result.reason);
    }

    // 2) 退回本机已安装的 Edge / Chrome，用真实浏览器通过验证后取回 HTML。
    const browser = await fetchHtmlWithBrowser(url);
    if (browser.ok && !looksLikeCloudflareChallengePage(browser.html)) return browser;
    reasons.push(browser.ok ? '浏览器仍停留在人机验证页' : browser.reason);
    return { ok: false, reason: reasons.join('；') };
  },
};
