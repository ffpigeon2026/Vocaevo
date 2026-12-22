import type { ExtractedArticle } from '../types';

export interface SiteAdapter {
  /** Stable identifier used in diagnostics. */
  readonly id: string;
  /**
   * Host-specific adapters set matches(); generic adapters omit it and decide
   * suitability inside extract() before extracting.
   */
  matches?(hostname: string): boolean;
  /**
   * Site-specific extraction. Return null when this adapter is not suitable
   * for the URL or cannot extract it, so the caller falls back to the next
   * adapter or generic HTML + Readability.
   */
  extract(url: URL): Promise<ExtractedArticle | null>;
}
