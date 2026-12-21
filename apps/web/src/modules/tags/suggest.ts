import { eq } from 'drizzle-orm';
import type { Tx } from '@/db/tenant';
import { tags } from '@/db/schema';

export type TagRow = typeof tags.$inferSelect;

export function buildPathMap(nodes: TagRow[]): Map<string, string> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const map = new Map<string, string>();
  for (const node of nodes) {
    const parts: string[] = [];
    let cur: TagRow | undefined = node;
    const guard = new Set<string>();
    while (cur && !guard.has(cur.id)) {
      guard.add(cur.id);
      parts.unshift(cur.name);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
    map.set(parts.join('/').toLowerCase(), node.id);
  }
  return map;
}

export async function loadTagPathMap(tx: Tx, userId: string): Promise<Map<string, string>> {
  const rows = await tx.select().from(tags).where(eq(tags.userId, userId));
  return buildPathMap(rows);
}

export function resolvePaths(paths: string[][], map: Map<string, string>): string[] {
  const out: string[] = [];
  for (const path of paths) {
    const id = map.get(path.join('/').toLowerCase());
    if (id && !out.includes(id)) out.push(id);
  }
  return out;
}

const WORD_PATHS: Record<string, string[]> = {
  rigid: ['语言学习', '词汇', '词根词缀'],
  plateau: ['语言学习', '词汇', '常见搭配'],
  immersion: ['语言学习', '词汇', '词根词缀'],
  deliberate: ['语言学习', '词汇', '常见搭配'],
  retention: ['语言学习', '词汇', '同义/反义'],
  subtle: ['语言学习', '词汇', '词根词缀'],
  awkward: ['语言学习', '词汇', '同义/反义'],
  resilience: ['语言学习', '词汇', '词根词缀'],
  fluency: ['语言学习', '词汇', '常见搭配'],
  odds: ['语言学习', '词汇', '常见搭配'],
  compound: ['语言学习', '词汇', '词根词缀'],
  discouraged: ['语言学习', '词汇', '词根词缀'],
  foolish: ['语言学习', '词汇', '常见搭配'],
  acquisition: ['语言学习', '词汇', '词根词缀'],
  'new vocabulary': ['语言学习', '词汇', '常见搭配'],
  'hit a plateau': ['语言学习', '词汇', '常见搭配'],
  'sound foolish': ['语言学习', '词汇', '常见搭配'],
};

export function suggestWordTagPaths(text: string): string[][] {
  const key = text.replace(/\s+/g, ' ').trim().toLowerCase();
  if (WORD_PATHS[key]) return [WORD_PATHS[key]!];
  return [/\s/.test(key) ? ['语言学习', '词汇', '常见搭配'] : ['语言学习', '词汇', '词根词缀']];
}

export function suggestSentenceTagPaths(text: string): string[][] {
  const t = text.toLowerCase();
  const paths: string[][] = [];
  if (/it is\b.*\bthat\b/.test(t)) paths.push(['语言学习', '语法', '句型', '强调句']);
  if (/\b(which|who|whom|whose|where)\b/.test(t) && !/it is\b.*\bthat\b/.test(t)) {
    paths.push(['语言学习', '语法', '从句', '定语从句']);
  }
  if (/\b(say|says|think|thinks|believe|believes|know|knows|show|shows|suggest|suggests|found|expect|expects|understand|understands)\b.*\bthat\b/.test(t)) {
    paths.push(['语言学习', '语法', '从句', '宾语从句']);
  }
  if (/\b(because|although|though|whereas|unless|since)\b/.test(t)) {
    paths.push(['语言学习', '语法', '从句', '状语从句']);
  }
  if (/\b(being|having|doing|living|ordering|arguing|asking|recording|comparing|adjusting)\b/.test(t)) {
    paths.push(['语言学习', '语法', '非谓语']);
  }
  if (!paths.length) paths.push(['语言学习', '语法']);
  return paths;
}

export function suggestKnowledgeTagPaths(options: string[], context: string): string[][] {
  const paths: string[][] = [];
  const optionMap: Record<string, string[]> = {
    文化背景: ['小知识', '文化'],
    历史常识: ['小知识', '历史'],
    科学常识: ['小知识', '科学'],
    词汇延伸: ['小知识', '语言', '词汇延伸'],
    语言表达: ['小知识', '语言', '表达方式'],
  };
  for (const option of options) {
    const path = optionMap[option];
    if (path) paths.push(path);
  }
  const ctx = context.toLowerCase();
  if (/discourag|foolish|anxiety|motivation/.test(ctx)) paths.push(['小知识', '科学', '心理']);
  if (/plateau|vocabulary|word|language|grammar/.test(ctx)) paths.push(['小知识', '语言', '词汇延伸']);
  if (/paper cup|history|century|1850/.test(ctx)) paths.push(['小知识', '历史', '社会生活']);
  if (/library/.test(ctx)) paths.push(['小知识', '文化', '文学艺术']);
  return dedupePaths(paths);
}

export function suggestArticleTagPaths(title: string, body: string): string[][] {
  const text = `${title} ${body}`.toLowerCase();
  const paths: string[][] = [];
  if (/language|fluent|learning|grammar|vocab|sentence|word/.test(text)) {
    paths.push(['阅读题材', '教育/语言']);
    paths.push(['语言学习', '表达', '写作句型']);
  }
  if (/city|noise|quiet|environment|climate|weather|pollution|traffic/.test(text)) {
    paths.push(['阅读题材', '环境']);
  }
  if (/paper cup|history|century|museum|ancient|archaeolog/.test(text)) {
    paths.push(['阅读题材', '历史/考古']);
  }
  if (/library|community|neighbourhood|social|culture|festival/.test(text)) {
    paths.push(['阅读题材', '社会/文化']);
  }
  if (/tech|invention|machine|robot|algorithm|energy/.test(text)) {
    paths.push(['阅读题材', '科技/发明']);
  }
  if (!paths.length) paths.push(['阅读题材', '社会/文化']);
  return dedupePaths(paths);
}

function dedupePaths(paths: string[][]): string[][] {
  const seen = new Set<string>();
  return paths.filter((p) => {
    const key = p.join('/').toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
