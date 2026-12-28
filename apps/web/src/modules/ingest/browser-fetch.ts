import { mkdir } from 'node:fs/promises';
import path from 'node:path';

export type BrowserFetchResult = { ok: true; html: string } | { ok: false; reason: string };

// 站点用 Cloudflare 一类 JS 人机验证拦截服务端请求时，用本机已安装的
// Edge / Chrome（通过 Playwright channel 启动，不下载额外浏览器）真实打开
// 页面完成验证，再取回渲染后的 HTML。验证 Cookie 保存在独立 profile 中复用，
// 第一次导入需要可见窗口（目前无头模式会被识别为自动化浏览器而无法通过），
// 之后通常数秒内即可复用已有验证结果。
const DEFAULT_CHANNELS = ['msedge', 'chrome', 'chromium'] as const;
const DEFAULT_CHALLENGE_TIMEOUT_MS = 30_000;
const NAVIGATION_TIMEOUT_MS = 25_000;
const READY_TEXT_LENGTH = 400;

let queue: Promise<unknown> = Promise.resolve();

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task);
  queue = run.catch(() => undefined);
  return run;
}

function positiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt((value ?? '').trim(), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function isChallengeTitle(title: string): boolean {
  return /^(just a moment|please wait|attention required|请稍候|检查站点连接是否安全)/i.test(title.trim());
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function tryChannel(
  url: URL,
  options: { channel: string; headless: boolean; timeoutMs: number; profileDir: string },
): Promise<BrowserFetchResult> {
  const { chromium } = await import('playwright-core');
  await mkdir(options.profileDir, { recursive: true });
  const context = await chromium.launchPersistentContext(options.profileDir, {
    channel: options.channel,
    headless: options.headless,
    viewport: { width: 1366, height: 900 },
    locale: 'en-US',
    timezoneId: 'Asia/Shanghai',
    args: ['--disable-blink-features=AutomationControlled'],
    ignoreDefaultArgs: ['--enable-automation'],
  });
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    await page
      .goto(url.toString(), { waitUntil: 'domcontentloaded', timeout: NAVIGATION_TIMEOUT_MS })
      .catch(() => undefined);
    // 人机验证页会在脚本执行后自动刷新为正文页，轮询直到标题和正文都不再是验证页。
    const deadline = Date.now() + options.timeoutMs;
    let ready = false;
    while (Date.now() < deadline) {
      const state = await page
        .evaluate(() => ({
          title: document.title || '',
          textLength: document.body ? document.body.innerText.length : 0,
        }))
        .catch(() => null);
      if (state && !isChallengeTitle(state.title) && state.textLength > READY_TEXT_LENGTH) {
        ready = true;
        break;
      }
      await sleep(500);
    }
    if (!ready) return { ok: false, reason: '等待人机验证通过超时' };
    const html = await page.content();
    return { ok: true, html: html.slice(0, 2_500_000) };
  } finally {
    await context.close().catch(() => undefined);
  }
}

async function doFetch(url: URL): Promise<BrowserFetchResult> {
  const headless = /^(1|true|yes)$/i.test((process.env.INGEST_BROWSER_HEADLESS ?? '').trim());
  const timeoutMs = positiveInt(process.env.INGEST_BROWSER_TIMEOUT_MS, DEFAULT_CHALLENGE_TIMEOUT_MS);
  const profileDir =
    process.env.INGEST_BROWSER_PROFILE_DIR?.trim() ||
    path.join(process.cwd(), '.data', 'ingest-browser-profile');
  const configuredChannel = process.env.INGEST_BROWSER_CHANNEL?.trim();
  const channels: readonly string[] = configuredChannel ? [configuredChannel] : DEFAULT_CHANNELS;

  let lastReason = '未找到可用的本机浏览器（需要 Edge 或 Chrome）';
  for (const channel of channels) {
    try {
      const result = await tryChannel(url, { channel, headless, timeoutMs, profileDir });
      // 浏览器已成功启动：无论是否通过验证都不再换下一个浏览器重试。
      return result;
    } catch (error) {
      lastReason = error instanceof Error ? error.message : String(error);
      console.warn(`[ingest] browser fallback via "${channel}" failed:`, lastReason);
    }
  }
  return { ok: false, reason: lastReason.slice(0, 200) };
}

/**
 * 用本机浏览器打开目标页面并通过人机验证后取回 HTML。
 * 同一时间只运行一个浏览器实例，避免多个导入并发争抢同一个 profile 目录。
 */
export function fetchHtmlWithBrowser(url: URL): Promise<BrowserFetchResult> {
  return enqueue(() => doFetch(url));
}
