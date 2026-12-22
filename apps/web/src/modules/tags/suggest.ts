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

export function suggestChunkTagPaths(text: string): string[][] {
  const paths: string[][] = [['语言学习', '表达']];
  if (/\b(that|which|who|whom|whose|where|when)\b/i.test(text)) {
    paths.push(['语言学习', '语法', '从句']);
  }
  return paths;
}

export function suggestCohesionTagPaths(text: string): string[][] {
  const paths: string[][] = [['语言学习', '语法']];
  if (/\b(and|but|or|so|yet|however|therefore|thus|meanwhile|moreover|furthermore|nevertheless|instead|otherwise)\b/i.test(text)) {
    paths.push(['语言学习', '表达']);
  }
  return paths;
}

export function suggestSegmentationTagPaths(text: string): string[][] {
  return suggestSentenceTagPaths(text);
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

function distinctHits(text: string, patterns: RegExp[]): number {
  return patterns.filter((re) => re.test(text)).length;
}

const NEWS_SUBCATEGORY_RULES: Array<{ name: string; re: RegExp }> = [
  { name: '时政/国际', re: /\b(politics|political|election|government|president|minister|parliament|diplomat|international|war|treaty|summit|border|congress|senate|policy)\b/ },
  { name: '经济/商业', re: /\b(economy|economic|inflation|market|markets|trade|business|company|startup|finance|bank|tax|investment|tariff|gdp|profit)\b/ },
  { name: '科技/发明', re: /\b(technology|tech|invention|inventor|robot|robots|algorithm|software|internet|smartphone|computer|digital|machine|artificial intelligence)\b/ },
  { name: '环境/气候', re: /\b(environment|environmental|climate|pollution|weather|noise|renewable|carbon|forest|ocean|conservation|waste|emissions?)\b/ },
  { name: '医疗/健康', re: /\b(health|medical|hospital|disease|vaccine|mental|diet|exercise|sleep|stress|patient|doctors?|nurses?)\b/ },
  { name: '教育/语言', re: /\b(language|learning|learner|learners|education|school|university|student|teaching|grammar|vocabulary|fluent|fluency|bilingual)\b/ },
  { name: '科学/探索', re: /\b(science|scientific|research|researchers|space|astronom\w*|physics|biology|chemistry|dna|fossil|experiment|discovery|species)\b/ },
  { name: '艺术/文化', re: /\b(art|arts|museum|museum|music|painting|literature|film|theatre|festival|architecture|poet|novel)\b/ },
  { name: '体育/娱乐', re: /\b(sport|sports|football|basketball|olympic|tennis|athlete|match|entertainment|celebrity|movie|concert)\b/ },
  { name: '历史/人物', re: /\b(history|historic|ancient|archaeolog\w*|biography|century|medieval|renaissance|empire)\b/ },
  { name: '生活/社会', re: /\b(community|neighbourhood|neighborhood|library|lifestyle|family|travel|food|housing|city|urban)\b/ },
];

const JOB_INDUSTRY_RULES: Array<{ name: string; re: RegExp }> = [
  { name: '医疗/健康', re: /\b(nurse|nursing|doctor|clinical|pharmacist|healthcare|medical|hospital|therapist|dentist|surgery|caregiver)\b/ },
  { name: '科技/互联网', re: /\b(software|developer|frontend|backend|full[- ]stack|devops|cloud|computer|programming|product manager|ux|ui designer|information technology|\bit\b)\b/ },
  { name: '教育/学术', re: /\b(teacher|lecturer|tutor|professor|university|school|education|teaching|postdoc|academic|research)\b/ },
  { name: '金融/商业', re: /\b(finance|accountant|accounting|banking|bank|audit|marketing|sales|business|consulting|insurance|investment|tax)\b/ },
  { name: '工程/制造', re: /\b(mechanical|electrical|civil|manufacturing|technician|plant|production|construction|engineer|engineering)\b/ },
  { name: '服务/零售', re: /\b(retail|hospitality|waiter|waitress|customer service|sales assistant|restaurant|hotel|cashier|shop assistant|store|barista)\b/ },
  { name: '公共部门/非营利', re: /\b(government|public sector|council|ngo|charity|non-?profit|nonprofit|civil service|administration)\b/ },
];

const PAPER_DISCIPLINE_RULES: Array<{ name: string; re: RegExp }> = [
  { name: '医学/健康', re: /\b(medical|clinical|patients?|disease|cancer|therapy|drug|surgery|epidemiology|nursing|psychiatry)\b/ },
  { name: '自然科学', re: /\b(physics|astronomy|quantum|chemistry|materials?|biology|ecology|cell|gene|genetic|species|geology|earth|ocean|molecular|evolution)\b/ },
  { name: '工程技术', re: /\b(computer|algorithm|machine learning|deep learning|neural|software|engineering|circuit|signal|telecommunication|robot|energy|mechanical|electrical|control systems?)\b/ },
  { name: '社会科学', re: /\b(economics|economic|management|psychology|education|sociology|politics|political|law|legal|policy|finance|marketing|anthropolog\w*)\b/ },
  { name: '人文艺术', re: /\b(history|philosophy|literature|literary|art|music|religion|linguistics|language|archaeology|classics|architecture)\b/ },
];

/**
 * AI (deterministic local fallback) recommendation for the content library's
 * multi-level category: 内容分类 → 内容类型 → 细分类别. Always returns a path
 * beginning with 内容分类; the second level is one of 新闻 / 招聘广告 / 学术论文.
 */
export function suggestContentCategoryPath(title: string, body: string): string[] {
  const text = `${title}\n${body}`.toLowerCase();

  const jobScore = distinctHits(text, [
    /\bwe(?:'re| are) hiring\b/,
    /\bnow hiring\b/,
    /\bjob description\b/,
    /\bjob title\b/,
    /\bresponsibilities\b/,
    /\b(?:key )?requirements\b/,
    /\bqualifications\b/,
    /\bapply now\b/,
    /\bhow to apply\b/,
    /\b(?:salary|compensation)\b/,
    /\bbenefits\b/,
    /\bvacanc(?:y|ies)\b/,
    /\b(full[- ]time|part[- ]time|permanent|contract) (?:position|role|job)\b/,
    /\bwe are looking for\b/,
  ]);
  const paperScore = distinctHits(text, [
    /\babstract\b/,
    /\bkeywords\b/,
    /\bdoi\b/,
    /\bet al\./,
    /\breferences\b/,
    /\bthis (?:paper|study|article)\b/,
    /\bwe (?:present|propose|introduce|investigate|examine)\b/,
    /\b(?:methodology|hypothesis|participants|findings|literature review)\b/,
    /\bpeer[- ]reviewed\b/,
    /\b(?:journal|proceedings|preprint)\b/,
  ]);

  if (jobScore >= 2 && jobScore >= paperScore) {
    const industry = JOB_INDUSTRY_RULES.find((r) => r.re.test(text));
    return ['内容分类', '招聘广告', ...(industry ? [industry.name] : [])];
  }
  if (paperScore >= 2) {
    const discipline = PAPER_DISCIPLINE_RULES.find((r) => r.re.test(text));
    return ['内容分类', '学术论文', ...(discipline ? [discipline.name] : [])];
  }
  const sub = NEWS_SUBCATEGORY_RULES.find((r) => r.re.test(text));
  return ['内容分类', '新闻', sub?.name ?? '社会/文化'];
}
