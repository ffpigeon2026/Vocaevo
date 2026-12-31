import { randomUUID } from 'node:crypto';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as schema from '@/db/schema';
import {
  contents,
  sentenceItems,
  understandingItems,
  users,
} from '@/db/schema';
import { withUserTx } from '@/db/tenant';
import {
  addSentence,
  analyzeSentenceSegmentation,
  deleteSentence,
  deleteTenseAnalysis,
  deleteUnderstanding,
  listNotebook,
  listSentenceNotesForContent,
  saveTenseAnalysis,
  updateUnderstanding,
  updateSentence,
  updateTenseAnalysis,
} from '@/modules/annotations/service';
import { getReaderData } from '@/modules/contents/service';
import {
  deriveSentenceFromContext,
  findContainingSentence,
} from '@/modules/contents/sentences';
import { initializeDefaultTagTree } from '@/modules/tags/init';

const ownerSql = postgres(
  process.env.MIGRATION_DATABASE_URL ?? 'postgres://vocaevo:vocaevo_owner_pass@localhost:5432/vocaevo',
  { max: 1, prepare: false },
);
const ownerDb = drizzle(ownerSql, { schema });

const userA = randomUUID();
const userB = randomUUID();
const contentA = randomUUID();
const contentB = randomUUID();
const runId = randomUUID().slice(0, 8);

const FIRST =
  'Over time, the agents’ creative wishes took prominence and their exchanges became “personal”, before they eventually began prioritising self-selected goals, the company said.';
const SECOND =
  'The company said its systems were breached in an incident that raised serious concerns about security.';
const paragraph = `${FIRST} ${SECOND}`;
const body = `${paragraph}\n\nA separate paragraph stays readable.`;

describe('containing sentence extraction', () => {
  it('finds the sentence around a selection using punctuation boundaries', () => {
    const before = paragraph.indexOf('before');
    expect(findContainingSentence(paragraph, before, before + 'before'.length).text).toBe(FIRST);

    const incident = paragraph.indexOf('incident');
    expect(
      findContainingSentence(paragraph, incident, incident + 'incident'.length).text,
    ).toBe(SECOND);

    const quote = FIRST.indexOf('“personal”');
    expect(
      findContainingSentence(paragraph, quote, quote + '“personal”'.length).text,
    ).toBe(FIRST);
  });

  it('returns the covering range when a selection spans sentences and handles whitespace', () => {
    const start = paragraph.indexOf('before');
    const end = paragraph.indexOf('security.') + 'security.'.length;
    expect(findContainingSentence(paragraph, start, end).text).toBe(paragraph);
    expect(findContainingSentence('   ', 0, 1)).toEqual({ start: 0, end: 0, text: '' });
  });

  it('derives the parent sentence from saved context on the server', () => {
    expect(deriveSentenceFromContext(paragraph, 'in an incident that')).toBe(SECOND);
    expect(deriveSentenceFromContext(paragraph, 'before')).toBe(FIRST);
    expect(deriveSentenceFromContext('No matching child here.', 'before')).toBe(
      'No matching child here.',
    );
    expect(deriveSentenceFromContext(null, '  before  ')).toBe('before');
  });
});

describe('sentence notes with second-level notes', () => {
  const originalApiKey = process.env.DEEPSEEK_API_KEY;

  beforeAll(async () => {
    // Use the deterministic local fallback; no network calls during tests.
    delete process.env.DEEPSEEK_API_KEY;
    await ownerDb.delete(users).where(inArray(users.id, [userA, userB]));
    await ownerDb.insert(users).values([
      { id: userA, email: `sentence-a-${runId}@example.test`, name: 'Sentence A' },
      { id: userB, email: `sentence-b-${runId}@example.test`, name: 'Sentence B' },
    ]);
    await ownerDb.insert(contents).values([
      {
        id: contentA,
        userId: userA,
        title: 'Sentence notes article',
        publishedDate: '2026-12-18',
        body,
      },
      {
        id: contentB,
        userId: userB,
        title: 'Other tenant article',
        publishedDate: '2026-12-18',
        body,
      },
    ]);
    await withUserTx(userA, (tx) => initializeDefaultTagTree(tx, userA));
    await withUserTx(userB, (tx) => initializeDefaultTagTree(tx, userB));
  });

  afterAll(async () => {
    if (originalApiKey !== undefined) process.env.DEEPSEEK_API_KEY = originalApiKey;
    await ownerDb.delete(users).where(inArray(users.id, [userA, userB]));
    await ownerSql.end();
  });

  it('attaches child notes to a sentence and auto-creates/reuses parent sentences', async () => {
    const first = await addSentence(userA, {
      contentId: contentA,
      text: FIRST,
      context: paragraph,
      explanation: '第一句理解',
      focus: 'before',
      focusText: 'before',
    });
    expect(first.id).toBeTruthy();
    expect(first.understandingId).toBeTruthy();

    const derived = await addSentence(userA, {
      contentId: contentA,
      text: SECOND,
      explanation: '第二句理解',
      focus: 'in an incident that',
      focusText: 'in an incident that',
      context: paragraph,
    });
    expect(derived.id).not.toBe(first.id);
    expect(derived.understandingId).toBeTruthy();

    const segmentation = await analyzeSentenceSegmentation(userA, {
      contentId: contentA,
      sentenceId: first.id,
      sentenceText: FIRST,
      text: FIRST,
      context: paragraph,
    });
    expect(segmentation.sentenceId).toBe(first.id);

    const sentences = await listSentenceNotesForContent(userA, contentA);
    expect(sentences).toHaveLength(2);
    const firstNote = sentences.find((sentence) => sentence.id === first.id)!;
    expect(firstNote.text).toBe(FIRST);
    expect(firstNote.understandings.map((item) => item.id)).toEqual([first.understandingId]);
    expect(firstNote.segmentations.map((item) => item.id)).toEqual([segmentation.id]);
    const secondNote = sentences.find((sentence) => sentence.id === derived.id)!;
    expect(secondNote.text).toBe(SECOND);
    expect(secondNote.understandings.map((item) => item.id)).toEqual([derived.understandingId]);

    const notebook = await listNotebook(userA);
    const notebookFirst = notebook.sentences.find((sentence) => sentence.id === first.id)!;
    expect(notebookFirst.understandings.map((item) => item.id)).toEqual([first.understandingId]);
    expect(notebookFirst.segmentations.map((item) => item.id)).toEqual([segmentation.id]);
    expect(notebook.understandings.map((item) => item.id)).toEqual(
      expect.arrayContaining([first.understandingId, derived.understandingId]),
    );

    const reader = await getReaderData(userA, contentA);
    const readerFirst = reader?.sentences.find((sentence) => sentence.id === first.id);
    expect(readerFirst?.understandings.map((item) => item.id)).toEqual([first.understandingId]);
    expect(readerFirst?.segmentations.map((item) => item.id)).toEqual([segmentation.id]);
  });

  it('edits sentence text/translation and deletes child notes with the sentence', async () => {
    const created = await addSentence(userA, {
      contentId: contentA,
      text: FIRST,
      context: paragraph,
    });
    await addSentence(userA, {
      contentId: contentA,
      text: FIRST,
      focus: 'updated before',
      explanation: '时间先后',
      context: paragraph,
    });

    const updated = await updateSentence(userA, created.id, {
      text: `  ${FIRST}  `,
      translation: '  经过一段时间，智能体的创造性愿望变得突出。  ',
    });
    expect(updated.text).toBe(FIRST);
    expect(updated.translation).toBe('经过一段时间，智能体的创造性愿望变得突出。');

    const cleared = await updateSentence(userA, created.id, { translation: '   ' });
    expect(cleared.translation).toBeNull();

    await expect(updateSentence(userA, created.id, {})).rejects.toThrow('没有可保存的修改');
    await expect(updateSentence(userA, created.id, { text: '   ' })).rejects.toThrow('请填写句子');
    await expect(
      updateSentence(userA, created.id, { text: 'x'.repeat(501) }),
    ).rejects.toThrow('句子太长');
    await expect(
      updateSentence(userA, created.id, { translation: 'x'.repeat(5001) }),
    ).rejects.toThrow('译文太长');
    await expect(updateSentence(userA, randomUUID(), { translation: '测试' })).rejects.toThrow(
      '句子不存在',
    );

    await deleteSentence(userA, created.id);
    const remainingUnderstandings = await ownerDb
      .select()
      .from(understandingItems)
      .where(eq(understandingItems.sentenceId, created.id));
    expect(remainingUnderstandings).toEqual([]);
    await expect(deleteSentence(userA, created.id)).rejects.toThrow('句子不存在');

    // Clean up the other sentence created in the previous test.
    const all = await listNotebook(userA);
    for (const sentence of all.sentences) {
      await deleteSentence(userA, sentence.id);
    }
  });

  it('enforces tenant isolation for sentence edits and deletes and ownership of parent sentenceId', async () => {
    const created = await addSentence(userA, {
      contentId: contentA,
      text: FIRST,
      focus: 'before',
      explanation: '时间先后',
      context: paragraph,
    });
    const sentenceId = created.id;

    await expect(updateSentence(userB, sentenceId, { text: '越权修改' })).rejects.toThrow(
      '句子不存在',
    );
    await expect(deleteSentence(userB, sentenceId)).rejects.toThrow('句子不存在');
    await expect(
      analyzeSentenceSegmentation(userB, {
        contentId: contentB,
        text: '越权断句',
        sentenceId,
        sentenceText: FIRST,
        context: paragraph,
      }),
    ).rejects.toThrow('所属句子不存在');

    const [stillThere] = await ownerDb
      .select()
      .from(sentenceItems)
      .where(and(eq(sentenceItems.id, sentenceId), eq(sentenceItems.userId, userA)));
    expect(stillThere?.text).toBe(FIRST);

    await deleteSentence(userA, sentenceId);
  });

  it('stores sentence understanding translation/explanation in the notebook without duplicates', async () => {
    const text = 'A sentence saved from sentence understanding.';
    const translation = '从句子理解加入笔记本的译文。';
    const explanation = 'AI 解析：主干结构清晰，从句补充说明语境。';
    const focus = 'sentence understanding';

    const created = await addSentence(userA, {
      contentId: contentA,
      text,
      context: 'A sentence saved from sentence understanding. Context paragraph.',
      translation,
      explanation,
      focus,
      focusText: focus,
    });
    expect(created.existed).toBe(false);
    expect(created.translation).toBe(translation);
    expect(created.explanation).toBe(explanation);
    expect(created.focus).toBe(focus);
    expect(created.focusText).toBe(focus);

    const notes = await listSentenceNotesForContent(userA, contentA);
    const saved = notes.find((item) => item.id === created.id);
    expect(saved?.translation).toBe(translation);
    expect(saved?.understandings[0]?.explanation).toBe(explanation);
    expect(saved?.understandings[0]?.focus).toBe(focus);
    expect(saved?.understandings[0]?.focusText).toBe(focus);
    const [understandingRow] = await ownerDb
      .select()
      .from(understandingItems)
      .where(eq(understandingItems.sentenceId, created.id));
    expect(understandingRow).toMatchObject({
      sentenceId: created.id,
      text,
      focus,
      focusText: focus,
      explanation,
    });

    const again = await addSentence(userA, {
      contentId: contentA,
      text,
      translation: '更新后的译文',
      explanation: '更新后的解析',
    });
    expect(again.id).toBe(created.id);
    expect(again.existed).toBe(true);
    expect(again.translation).toBe('更新后的译文');
    expect(again.explanation).toBe('更新后的解析');
    expect(again.focus).toBe(focus);
    expect(again.focusText).toBe(focus);
    const notesAfter = await listSentenceNotesForContent(userA, contentA);
    expect(notesAfter.filter((item) => item.text === text)).toHaveLength(1);

    const updated = await updateSentence(userA, created.id, {
      explanation: '手动修改后的解析',
      focus: 'saved from sentence understanding',
    });
    expect(updated.explanation).toBe('手动修改后的解析');
    expect(updated.focus).toBe('saved from sentence understanding');
    expect(updated.focusText).toBe('saved from sentence understanding');
    const cleared = await updateSentence(userA, created.id, { explanation: '   ' });
    expect(cleared.explanation).toBeNull();
    const [clearedUnderstanding] = await ownerDb
      .select()
      .from(understandingItems)
      .where(eq(understandingItems.sentenceId, created.id));
    expect(clearedUnderstanding?.explanation).toBeNull();
    await expect(
      updateSentence(userA, created.id, { explanation: 'x'.repeat(10001) }),
    ).rejects.toThrow('句子理解太长');

    await deleteSentence(userA, created.id);
    const understandingAfterDelete = await ownerDb
      .select()
      .from(understandingItems)
      .where(eq(understandingItems.sentenceId, created.id));
    expect(understandingAfterDelete).toEqual([]);
  });

  it('stores focused tense analyses as independent notebook entries', async () => {
    const text = 'The company said its systems were breached in an incident.';
    const analysis = '**为什么要用：一般过去时**\n- said 是过去式，were breached 是被动语态。';

    const created = await saveTenseAnalysis(userA, {
      contentId: contentA,
      text,
      focus: '一般过去时',
      analysis,
      context: `Context for ${text}`,
    });
    expect(created.existed).toBe(false);
    expect(created.focus).toBe('一般过去时');
    expect(created.analysis).toBe(analysis);

    // 同一文章 + 同一句 + 同一焦点重复保存时更新而不是新增
    const again = await saveTenseAnalysis(userA, {
      contentId: contentA,
      text,
      focus: '一般过去时',
      analysis: `${analysis}\n- 补充说明`,
    });
    expect(again.id).toBe(created.id);
    expect(again.existed).toBe(true);
    expect(again.analysis).toContain('补充说明');

    // 同一句换一个焦点会生成独立的时态分析条目
    const passive = await saveTenseAnalysis(userA, {
      contentId: contentA,
      text,
      focus: '被动语态',
      analysis: '**为什么要用：被动语态**\n- 系统是动作的承受者。',
    });
    expect(passive.id).not.toBe(created.id);
    expect(passive.existed).toBe(false);

    const notebook = await listNotebook(userA);
    const entries = notebook.tenseAnalyses.filter((item) => item.text === text);
    expect(entries).toHaveLength(2);
    expect(entries.map((item) => item.focus).sort()).toEqual(['一般过去时', '被动语态']);

    // 阅读器加载句子时也应带出该句已保存的时态分析，供点击句子弹窗使用
    const contentSentences = await listSentenceNotesForContent(userA, contentA);
    const readerSentence = contentSentences.find((item) => item.text === text);
    expect(readerSentence?.tenseAnalyses.map((item) => item.focus).sort()).toEqual([
      '一般过去时',
      '被动语态',
    ]);

    // 时态分析拥有独立的所属句子；保存句子理解不会影响独立的时态分析条目
    const sentence = await addSentence(userA, {
      contentId: contentA,
      text,
      explanation: '句子理解解析',
    });
    expect(sentence.existed).toBe(true);
    expect(sentence.explanation).toBe('句子理解解析');
    const notebookAfter = await listNotebook(userA);
    expect(notebookAfter.sentences.some((item) => item.id === sentence.id)).toBe(true);
    expect(notebookAfter.tenseAnalyses.filter((item) => item.text === text)).toHaveLength(2);

    const updated = await updateTenseAnalysis(userA, created.id, {
      focus: '一般过去时（更新）',
      analysis: '更新后的时态分析',
    });
    expect(updated.focus).toBe('一般过去时（更新）');
    expect(updated.analysis).toBe('更新后的时态分析');
    await expect(
      updateTenseAnalysis(userA, created.id, { analysis: 'x'.repeat(10001) }),
    ).rejects.toThrow('时态分析太长');

    await deleteTenseAnalysis(userA, created.id);
    await deleteTenseAnalysis(userA, passive.id);
    const after = await listNotebook(userA);
    expect(
      after.tenseAnalyses.some((item) => item.id === created.id || item.id === passive.id),
    ).toBe(false);
    await deleteSentence(userA, sentence.id);
  });

  it('stores multiple sentence understanding entries per sentence with category labels', async () => {
    const text = 'The company said its systems were breached in an incident.';
    const created = await addSentence(userA, {
      contentId: contentA,
      text,
      focus: '定语从句',
      category: '句型框架',
      explanation: '**句子理解：定语从句**',
      context: `Context for ${text}`,
    });
    expect(created.existed).toBe(false);
    expect(created.understandingId).toBeTruthy();
    expect(created.category).toBe('句型框架');

    // 同一句 + 同一焦点重复保存时更新而不是新增
    const again = await addSentence(userA, {
      contentId: contentA,
      text,
      focus: '定语从句',
      explanation: '**句子理解：定语从句（更新）**',
    });
    expect(again.id).toBe(created.id);
    expect(again.understandingId).toBe(created.understandingId);
    expect(again.existed).toBe(true);
    expect(again.explanation).toContain('更新');

    // 同一句换一个焦点会生成独立的句子理解条目
    const emphatic = await addSentence(userA, {
      contentId: contentA,
      text,
      focus: '强调句',
      category: '固定表达',
      explanation: '**句子理解：强调句**',
    });
    expect(emphatic.understandingId).not.toBe(created.understandingId);

    const notebook = await listNotebook(userA);
    const entries = notebook.understandings.filter((item) => item.text === text);
    expect(entries).toHaveLength(2);
    expect(entries.map((item) => item.focus).sort()).toEqual(['定语从句', '强调句']);
    expect(entries.map((item) => item.category).sort()).toEqual(['固定表达', '句型框架'].sort());

    const sentences = await listSentenceNotesForContent(userA, contentA);
    const readerSentence = sentences.find((item) => item.text === text);
    expect(readerSentence?.understandings).toHaveLength(2);

    const updated = await updateUnderstanding(userA, created.understandingId!, {
      focus: 'its systems were breached',
      explanation: '更新后的句子理解',
    });
    expect(updated.focus).toBe('its systems were breached');
    expect(updated.focusText).toBe('its systems were breached');
    expect(updated.explanation).toBe('更新后的句子理解');
    await expect(
      updateUnderstanding(userA, created.understandingId!, { explanation: 'x'.repeat(10001) }),
    ).rejects.toThrow('句子理解太长');

    await deleteUnderstanding(userA, created.understandingId!);
    await deleteUnderstanding(userA, emphatic.understandingId!);
    const after = await listNotebook(userA);
    expect(
      after.understandings.some(
        (item) => item.id === created.understandingId || item.id === emphatic.understandingId,
      ),
    ).toBe(false);
    const sentence = after.sentences.find((item) => item.id === created.id);
    if (sentence) await deleteSentence(userA, sentence.id);
  });
});
