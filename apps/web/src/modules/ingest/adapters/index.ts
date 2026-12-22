import { wordpressAdapter } from './wordpress';
import type { SiteAdapter } from './types';

// Host-specific adapters can be placed before the generic WordPress adapter.
// Generic adapters omit matches() and decide suitability inside extract().
const SITE_ADAPTERS: readonly SiteAdapter[] = [wordpressAdapter];

export function getSiteAdapters(hostname: string): SiteAdapter[] {
  return SITE_ADAPTERS.filter((adapter) => !adapter.matches || adapter.matches(hostname));
}
