import { afterEach, describe, expect, it } from 'vitest';
import { getAppEnv, isDemoEnv } from '@/shared/env';

const originalAppEnv = process.env.APP_ENV;
const originalNodeEnv = process.env.NODE_ENV;
const env = process.env as unknown as Record<string, string | undefined>;

function restore() {
  if (originalAppEnv === undefined) delete env.APP_ENV;
  else env.APP_ENV = originalAppEnv;
  if (originalNodeEnv === undefined) delete env.NODE_ENV;
  else env.NODE_ENV = originalNodeEnv;
}

afterEach(restore);

describe('APP_ENV separation (demo vs production)', () => {
  it('honours explicit APP_ENV=demo / production', () => {
    env.APP_ENV = 'demo';
    expect(getAppEnv()).toBe('demo');
    expect(isDemoEnv()).toBe(true);
    env.APP_ENV = 'production';
    expect(getAppEnv()).toBe('production');
    expect(isDemoEnv()).toBe(false);
  });

  it('is case-insensitive and trims whitespace', () => {
    env.APP_ENV = '  Production ';
    expect(getAppEnv()).toBe('production');
    env.APP_ENV = ' DEMO ';
    expect(getAppEnv()).toBe('demo');
  });

  it('defaults to production when APP_ENV is missing in a production build', () => {
    delete env.APP_ENV;
    env.NODE_ENV = 'production';
    expect(getAppEnv()).toBe('production');
    expect(isDemoEnv()).toBe(false);
  });

  it('defaults to demo only for local development without explicit APP_ENV', () => {
    delete env.APP_ENV;
    env.NODE_ENV = 'development';
    expect(getAppEnv()).toBe('demo');
    expect(isDemoEnv()).toBe(true);
  });

  it('ignores unknown APP_ENV values via the safe fallback', () => {
    env.APP_ENV = 'staging';
    env.NODE_ENV = 'production';
    expect(getAppEnv()).toBe('production');
    env.NODE_ENV = 'development';
    expect(getAppEnv()).toBe('demo');
  });
});
