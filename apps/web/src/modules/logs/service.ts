import { desc, eq } from 'drizzle-orm';
import { runtimeLogs } from '@/db/schema';
import { withUserTx } from '@/db/tenant';

export type RuntimeLogLevel = 'info' | 'warn' | 'error';

export type RuntimeLogInput = {
  level?: RuntimeLogLevel;
  category: string;
  event: string;
  message: string;
  details?: Record<string, unknown>;
};

export type RuntimeLogDto = {
  id: string;
  level: string;
  category: string;
  event: string;
  message: string;
  details: Record<string, unknown>;
  createdAt: string;
};

const MAX_STRING_LENGTH = 1200;
const MAX_ARRAY_ITEMS = 50;
const MAX_OBJECT_KEYS = 50;
const MAX_DEPTH = 4;

function sanitizeValue(value: unknown, depth: number): unknown {
  if (typeof value === 'string') {
    return value.length > MAX_STRING_LENGTH ? `${value.slice(0, MAX_STRING_LENGTH)}…` : value;
  }
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) return value;
  if (value === undefined) return null;
  if (Array.isArray(value)) {
    return value.slice(0, MAX_ARRAY_ITEMS).map((item) => sanitizeValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    if (depth >= MAX_DEPTH) return '[nested object]';
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .slice(0, MAX_OBJECT_KEYS)
        .map(([key, item]) => [key, sanitizeValue(item, depth + 1)]),
    );
  }
  return String(value);
}

function sanitizeDetails(details: Record<string, unknown>): Record<string, unknown> {
  return sanitizeValue(details, 0) as Record<string, unknown>;
}

/**
 * Persists a tenant-private runtime log entry. Logging must never break the
 * caller's main operation, so database failures are only reported to the
 * server console.
 */
export async function writeRuntimeLog(userId: string, input: RuntimeLogInput): Promise<void> {
  try {
    const level: RuntimeLogLevel =
      input.level === 'error' || input.level === 'warn' || input.level === 'info' ? input.level : 'info';
    await withUserTx(userId, async (tx) => {
      await tx.insert(runtimeLogs).values({
        userId,
        level,
        category: input.category.slice(0, 60),
        event: input.event.slice(0, 100),
        message: input.message.slice(0, 1000),
        details: sanitizeDetails(input.details ?? {}),
      });
    });
  } catch (error) {
    console.error(
      '[runtime-log] failed to persist log:',
      error instanceof Error ? error.message : error,
    );
  }
}

export async function listRuntimeLogs(userId: string, limit = 100): Promise<RuntimeLogDto[]> {
  const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 200);
  return withUserTx(userId, async (tx) => {
    const rows = await tx
      .select()
      .from(runtimeLogs)
      .where(eq(runtimeLogs.userId, userId))
      .orderBy(desc(runtimeLogs.createdAt))
      .limit(safeLimit);
    return rows.map((row) => ({
      id: row.id,
      level: row.level,
      category: row.category,
      event: row.event,
      message: row.message,
      details: row.details ?? {},
      createdAt: row.createdAt.toISOString(),
    }));
  });
}
