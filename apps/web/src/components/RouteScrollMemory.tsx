'use client';

import { useEffect, useLayoutEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';

const STORAGE_KEY = 'vocaevo:route-scroll';
const positions = new Map<string, number>();
let loaded = false;
let persistTimer: number | null = null;

function loadPositions() {
  if (loaded || typeof window === 'undefined') return;
  loaded = true;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
        positions.set(key, value);
      }
    }
  } catch {
    // sessionStorage / JSON unavailable; in-memory positions still work for this SPA session.
  }
}

function flushPositions() {
  if (typeof window === 'undefined') return;
  if (persistTimer !== null) {
    window.clearTimeout(persistTimer);
    persistTimer = null;
  }
  try {
    const data: Record<string, number> = {};
    for (const [key, value] of positions) data[key] = Math.round(value);
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota / privacy mode failures.
  }
}

function schedulePersist() {
  if (typeof window === 'undefined' || persistTimer !== null) return;
  persistTimer = window.setTimeout(() => {
    persistTimer = null;
    flushPositions();
  }, 120);
}

/**
 * Remember window scroll position per pathname. The route-cache (React Activity)
 * keeps the page DOM and component state alive; this restores the visual scroll
 * offset both for Activity hits and for routes that had to be re-rendered.
 */
export function RouteScrollMemory() {
  const pathname = usePathname();
  const currentPathRef = useRef(pathname);
  const restoringRef = useRef(false);

  useEffect(() => {
    loadPositions();
    const onPageHide = () => flushPositions();
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('pagehide', onPageHide);
      flushPositions();
    };
  }, []);

  useLayoutEffect(() => {
    loadPositions();
    const previousPath = currentPathRef.current;
    currentPathRef.current = pathname;
    if (previousPath === pathname) return;
    const saved = positions.get(pathname);
    if (saved === undefined || saved <= 0) {
      restoringRef.current = false;
      return;
    }

    let cancelled = false;
    restoringRef.current = true;
    let secondFrame = 0;
    const firstFrame = window.requestAnimationFrame(() => {
      if (cancelled) return;
      // Wait until Next.js' own route scroll handling and the new layout have finished.
      secondFrame = window.requestAnimationFrame(() => {
        if (cancelled) return;
        window.scrollTo({ top: saved, left: 0, behavior: 'instant' });
        window.requestAnimationFrame(() => {
          if (!cancelled) restoringRef.current = false;
        });
      });
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(firstFrame);
      window.cancelAnimationFrame(secondFrame);
    };
  }, [pathname]);

  useEffect(() => {
    function onScroll() {
      if (restoringRef.current) return;
      const current = window.scrollY;
      if (positions.get(currentPathRef.current) === current) return;
      positions.set(currentPathRef.current, current);
      schedulePersist();
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return null;
}
