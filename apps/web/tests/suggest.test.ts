import { describe, expect, it } from 'vitest';
import { buildPathMap, suggestArticleTagPaths, suggestContentCategoryPath, suggestKnowledgeTagPaths, suggestSentenceTagPaths, suggestWordTagPaths } from '@/modules/tags/suggest';
import { DEFAULT_TAG_TREE } from '@/modules/tags/default-tree';

describe('AI tag recommendation (local deterministic fallback)', () => {
  it('maps default tree names to stable tag ids', () => {
    const rows = DEFAULT_TAG_TREE.map((node, index) => ({
      id: `id-${index}`,
      userId: 'u1',
      parentId: node.parentKey ? `id-${DEFAULT_TAG_TREE.findIndex((n) => n.key === node.parentKey)}` : null,
      rootKey: node.rootKey,
      name: node.name,
      sortOrder: index,
      createdAt: new Date(),
      updatedAt: new Date(),
    }));
    const map = buildPathMap(rows);
    expect(map.get('语言学习/语法/从句/宾语从句')).toBeTruthy();
    expect(map.get('小知识/历史/饮食')).toBeTruthy();
    expect(map.get('阅读题材/教育/语言')).toBeTruthy();
    expect(map.get('内容分类/新闻')).toBeTruthy();
    expect(map.get('内容分类/招聘广告')).toBeTruthy();
    expect(map.get('内容分类/学术论文/工程技术')).toBeTruthy();
  });

  it('recommends word tags by lemma or phrase', () => {
    expect(suggestWordTagPaths('rigid')).toEqual([['语言学习', '词汇', '词根词缀']]);
    expect(suggestWordTagPaths('hit a plateau')).toEqual([['语言学习', '词汇', '常见搭配']]);
    expect(suggestWordTagPaths('unknown phrase')).toEqual([['语言学习', '词汇', '常见搭配']]);
  });

  it('detects sentence grammar patterns', () => {
    expect(suggestSentenceTagPaths('It is the plateau that arrives a few months in.')).toContainEqual(['语言学习', '语法', '句型', '强调句']);
    expect(suggestSentenceTagPaths('Learners who expect steady improvement feel discouraged.')).toContainEqual(['语言学习', '语法', '从句', '定语从句']);
    expect(suggestSentenceTagPaths('The biggest barrier is rarely grammar.')).toEqual([['语言学习', '语法']]);
  });

  it('recommends knowledge tags from selected presets + context', () => {
    const tags = suggestKnowledgeTagPaths(['文化背景'], 'Learners feel discouraged and quit.');
    expect(tags).toContainEqual(['小知识', '文化']);
    expect(tags).toContainEqual(['小知识', '科学', '心理']);
    const history = suggestKnowledgeTagPaths(['历史常识'], 'A short history of the humble paper cup');
    expect(history).toContainEqual(['小知识', '历史']);
    expect(history).toContainEqual(['小知识', '历史', '社会生活']);
  });

  it('recommends article topic + extra dimensions', () => {
    const paths = suggestArticleTagPaths(
      'Why adults can still become fluent in a new language',
      'Researchers study language acquisition and deliberate practice every day.',
    );
    expect(paths).toContainEqual(['阅读题材', '教育/语言']);
    expect(paths).toContainEqual(['语言学习', '表达', '写作句型']);
  });

  it('recommends a multi-level content library category', () => {
    expect(
      suggestContentCategoryPath(
        'Why adults can still become fluent in a new language',
        'Researchers study language acquisition and deliberate practice every day.',
      ),
    ).toEqual(['内容分类', '新闻', '教育/语言']);

    expect(
      suggestContentCategoryPath(
        'Senior Software Developer',
        'We are hiring a senior developer. Responsibilities include building APIs. Qualifications: five years of experience. Apply now.',
      ),
    ).toEqual(['内容分类', '招聘广告', '科技/互联网']);

    expect(
      suggestContentCategoryPath(
        'Deep learning for climate prediction',
        'Abstract. This paper presents an algorithm. Keywords: machine learning. References include work by Smith et al. doi:10.1000/xyz.',
      ),
    ).toEqual(['内容分类', '学术论文', '工程技术']);
  });
});
