import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ProxyAgent } from 'undici';

const execFileAsync = promisify(execFile);

// Node 的 fetch 默认不使用操作系统代理（Windows「Internet 选项」里的代理），
// 在一些需要代理才能访问境外站点的网络里会直接连接超时。抓取层在这里
// 按 环境变量（HTTPS_PROXY / HTTP_PROXY / ALL_PROXY / NO_PROXY）优先，
// 未配置时回退到 Windows 系统代理，仅给抓取请求注入 undici ProxyAgent。
const PROXY_CACHE_TTL_MS = 60_000;

type ProxySettings = {
  http: string | null;
  https: string | null;
  noProxy: string | null;
  expiresAt: number;
};

let cachedSettings: ProxySettings | null = null;
let cachedAgent: { proxyUrl: string; agent: ProxyAgent } | null = null;

function normalizeProxyUrl(raw: string | undefined): string | null {
  const value = (raw ?? '').trim();
  if (!value) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `http://${value}`;
  try {
    const parsed = new URL(withScheme);
    if (!parsed.hostname) return null;
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function envProxy(scheme: 'http:' | 'https:'): string | null {
  const keys =
    scheme === 'https:'
      ? ['HTTPS_PROXY', 'https_proxy', 'ALL_PROXY', 'all_proxy']
      : ['HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'all_proxy'];
  for (const key of keys) {
    const proxy = normalizeProxyUrl(process.env[key]);
    if (proxy) return proxy;
  }
  return null;
}

async function readWindowsRegistryProxy(): Promise<{ server: string; override: string } | null> {
  if (process.platform !== 'win32') return null;
  try {
    const { stdout } = await execFileAsync(
      'reg',
      ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'],
      { timeout: 3_000, windowsHide: true },
    );
    if (!/ProxyEnable\s+REG_DWORD\s+0x1\b/i.test(stdout)) return null;
    const server = stdout.match(/ProxyServer\s+REG_SZ\s+([^\r\n]+)/i)?.[1]?.trim();
    if (!server) return null;
    const override = stdout.match(/ProxyOverride\s+REG_SZ\s+([^\r\n]+)/i)?.[1]?.trim() ?? '';
    return { server, override };
  } catch {
    return null;
  }
}

/** Windows ProxyServer 可以是 "host:port" 或 "http=host:port;https=host:port"。 */
export function parseWindowsProxyServer(server: string, scheme: 'http:' | 'https:'): string | null {
  const trimmed = server.trim();
  if (!trimmed) return null;
  if (!trimmed.includes('=')) return normalizeProxyUrl(trimmed);
  const schemeName = scheme.slice(0, -1);
  let fallback: string | null = null;
  for (const part of trimmed.split(';')) {
    const index = part.indexOf('=');
    if (index <= 0) continue;
    const key = part.slice(0, index).trim().toLowerCase();
    const value = part.slice(index + 1).trim();
    if (key === schemeName) return normalizeProxyUrl(value);
    if (key === 'http' && !fallback) fallback = normalizeProxyUrl(value);
  }
  return fallback;
}

export function matchesNoProxy(hostname: string, noProxy: string | null): boolean {
  if (!noProxy) return false;
  const host = hostname.toLowerCase();
  return noProxy.split(/[;,]/).some((entry) => {
    const pattern = entry
      .trim()
      .toLowerCase()
      .replace(/:\d+$/, '');
    if (!pattern || pattern === '<local>') return false;
    if (pattern === '*') return true;
    const bare = pattern.replace(/^\.+/, '');
    return bare !== '' && (host === bare || host.endsWith(`.${bare}`));
  });
}

async function loadProxySettings(): Promise<ProxySettings> {
  const now = Date.now();
  if (cachedSettings && cachedSettings.expiresAt > now) return cachedSettings;

  const settings: ProxySettings = {
    http: envProxy('http:'),
    https: envProxy('https:'),
    noProxy: process.env.NO_PROXY ?? process.env.no_proxy ?? null,
    expiresAt: now + PROXY_CACHE_TTL_MS,
  };
  if (!settings.http && !settings.https) {
    const windows = await readWindowsRegistryProxy();
    if (windows) {
      settings.http = parseWindowsProxyServer(windows.server, 'http:');
      settings.https = parseWindowsProxyServer(windows.server, 'https:');
      if (!settings.noProxy && windows.override) settings.noProxy = windows.override;
    }
  }
  cachedSettings = settings;
  return settings;
}

/** 供测试清空代理配置缓存。 */
export function clearIngestProxyCache(): void {
  cachedSettings = null;
  cachedAgent = null;
}

/**
 * 抓取层出站 HTTP 请求：命中代理配置（且未被 NO_PROXY 排除）时，
 * 通过 undici ProxyAgent 发出；否则等同普通 fetch。
 */
export async function ingestFetch(url: URL, init: RequestInit = {}): Promise<Response> {
  const settings = await loadProxySettings();
  if (matchesNoProxy(url.hostname, settings.noProxy)) {
    return fetch(url.toString(), init);
  }
  const proxyUrl =
    url.protocol === 'https:' ? settings.https : url.protocol === 'http:' ? settings.http : null;
  if (!proxyUrl) return fetch(url.toString(), init);

  if (!cachedAgent || cachedAgent.proxyUrl !== proxyUrl) {
    cachedAgent = { proxyUrl, agent: new ProxyAgent(proxyUrl) };
  }
  const initWithDispatcher: RequestInit & { dispatcher: ProxyAgent } = {
    ...init,
    dispatcher: cachedAgent.agent,
  };
  return fetch(url.toString(), initWithDispatcher);
}
