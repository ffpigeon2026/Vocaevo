import { fetchHtmlWithBrowser } from '../browser-fetch';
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
    const result = await fetchHtmlWithBrowser(url);
    if (!result.ok) return result;
    if (looksLikeCloudflareChallengePage(result.html)) {
      return { ok: false, reason: '浏览器仍停留在人机验证页' };
    }
    return result;
  },
};
