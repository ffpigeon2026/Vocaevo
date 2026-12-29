import type { ChallengeSolveResult } from './types';

// FlareSolverr 是独立运行的 Cloudflare 人机验证代理服务（Docker 服务见
// docker-compose.yml 的 `ingest` profile）：应用向 POST {base}/v1 发送
// request.get，由它启动无头浏览器打开页面、通过 JS 人机验证后返回渲染后的
// HTML。适合没有桌面浏览器的服务器环境；未配置 INGEST_FLARESOLVERR_URL 时
// 完全不启用，仍走本机 Edge/Chrome 兜底。
const DEFAULT_MAX_TIMEOUT_MS = 60_000;
const MIN_MAX_TIMEOUT_MS = 1_000;
const MAX_MAX_TIMEOUT_MS = 60_000;
// FlareSolverr 自身会等到 maxTimeout 才返回，HTTP 传输层再留出余量。
const TRANSPORT_GRACE_MS = 15_000;
const MAX_HTML_LENGTH = 2_500_000;

type FlareSolverrPayload = {
  status?: unknown;
  message?: unknown;
  solution?: {
    status?: unknown;
    response?: unknown;
  };
};

function positiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt((value ?? '').trim(), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function resolveEndpoint(raw: string): URL | null {
  const value = raw.trim().replace(/\/+$/, '');
  if (!value) return null;
  try {
    const endpoint = new URL(value.endsWith('/v1') ? value : `${value}/v1`);
    if (endpoint.protocol !== 'http:' && endpoint.protocol !== 'https:') return null;
    return endpoint;
  } catch {
    return null;
  }
}

/** 是否配置了 FlareSolverr（配置无效时仍返回 true，由 solve 给出明确失败原因）。 */
export function flaresolverrEnabled(): boolean {
  return (process.env.INGEST_FLARESOLVERR_URL ?? '').trim().length > 0;
}

/**
 * 调用 FlareSolverr 打开目标页面并通过人机验证，返回渲染后的 HTML。
 * 不直接校验结果是否为挑战页：由调用方用页面特征做二次确认，避免
 * FlareSolverr 误报成功时把挑战页当成正文。
 */
export async function solveWithFlareSolverr(url: URL): Promise<ChallengeSolveResult> {
  const endpoint = resolveEndpoint(process.env.INGEST_FLARESOLVERR_URL ?? '');
  if (!endpoint) {
    return { ok: false, reason: 'FlareSolverr 地址（INGEST_FLARESOLVERR_URL）配置无效' };
  }
  const maxTimeoutMs = Math.min(
    MAX_MAX_TIMEOUT_MS,
    Math.max(
      MIN_MAX_TIMEOUT_MS,
      positiveInt(process.env.INGEST_FLARESOLVERR_TIMEOUT_MS, DEFAULT_MAX_TIMEOUT_MS),
    ),
  );

  let response: Response;
  try {
    // 走全局 fetch 而不是 ingestFetch：FlareSolverr 是本地/内网服务，
    // 不应被抓取层的代理配置转发出去。
    response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ cmd: 'request.get', url: url.toString(), maxTimeout: maxTimeoutMs }),
      signal: AbortSignal.timeout(maxTimeoutMs + TRANSPORT_GRACE_MS),
    });
  } catch (error) {
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      return { ok: false, reason: 'FlareSolverr 处理超时' };
    }
    return { ok: false, reason: '无法连接 FlareSolverr 服务' };
  }

  let payload: FlareSolverrPayload;
  try {
    payload = (await response.json()) as FlareSolverrPayload;
  } catch {
    return { ok: false, reason: `FlareSolverr 返回了无法解析的响应（HTTP ${response.status}）` };
  }

  if (!response.ok || payload.status !== 'ok') {
    const message =
      typeof payload.message === 'string' && payload.message.trim()
        ? payload.message.trim()
        : `HTTP ${response.status}`;
    return { ok: false, reason: `FlareSolverr 失败：${message.slice(0, 160)}` };
  }

  const html = typeof payload.solution?.response === 'string' ? payload.solution.response : '';
  if (!html) return { ok: false, reason: 'FlareSolverr 未返回页面内容' };
  const status = typeof payload.solution?.status === 'number' ? payload.solution.status : 0;
  if (status > 0 && (status < 200 || status >= 400)) {
    return { ok: false, reason: `FlareSolverr 取回页面失败（HTTP ${status}）` };
  }
  return { ok: true, html: html.slice(0, MAX_HTML_LENGTH) };
}
