export type AppEnv = 'demo' | 'production';

/**
 * Runtime environment mode:
 * - APP_ENV=demo       → demo workspace, demo seed / demo login hints allowed
 * - APP_ENV=production → production workspace, must start empty and never seed demo data
 *
 * If APP_ENV is omitted, production builds default to production (safe / blank);
 * local development defaults to demo for convenience.
 */
export function getAppEnv(): AppEnv {
  const explicit = (process.env.APP_ENV ?? '').trim().toLowerCase();
  if (explicit === 'demo' || explicit === 'production') return explicit;
  return process.env.NODE_ENV === 'production' ? 'production' : 'demo';
}

export function isDemoEnv(): boolean {
  return getAppEnv() === 'demo';
}
