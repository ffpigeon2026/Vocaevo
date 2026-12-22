export type ContentCategoryRootKey = 'content_category';
export type ContentSourceRootKey = 'content_source';
export type ContentDimensionRootKey = ContentCategoryRootKey | ContentSourceRootKey;
export type TagRootKey = 'language' | 'reading_topic' | 'knowledge' | ContentDimensionRootKey;

export type DefaultTagNode = {
  key: string;
  name: string;
  parentKey: string | null;
  rootKey: TagRootKey;
};

export const CONTENT_CATEGORY_ROOT_KEY: ContentCategoryRootKey = 'content_category';
export const CONTENT_CATEGORY_ROOT_NAME = '内容分类';
export const CONTENT_SOURCE_ROOT_KEY: ContentSourceRootKey = 'content_source';
export const CONTENT_SOURCE_ROOT_NAME = '来源网站';

/**
 * Reading materials can be classified along several independent dimensions.
 * Each dimension is a root branch in the unified tag tree; a content item may
 * hold at most one tag per dimension (enforced by setContentDimension).
 */
export const CONTENT_DIMENSIONS: ReadonlyArray<{
  key: ContentDimensionRootKey;
  name: string;
}> = [
  { key: CONTENT_CATEGORY_ROOT_KEY, name: CONTENT_CATEGORY_ROOT_NAME },
  { key: CONTENT_SOURCE_ROOT_KEY, name: CONTENT_SOURCE_ROOT_NAME },
];
export const CONTENT_DIMENSION_KEYS: ContentDimensionRootKey[] = CONTENT_DIMENSIONS.map((d) => d.key);

export function isContentDimensionRootKey(value: string | null | undefined): value is ContentDimensionRootKey {
  return value != null && (CONTENT_DIMENSION_KEYS as string[]).includes(value);
}

export function getContentDimension(rootKey: string | null | undefined) {
  return CONTENT_DIMENSIONS.find((d) => d.key === rootKey) ?? null;
}

export const DEFAULT_TAG_TREE: DefaultTagNode[] = [
  // 内容库的多级分类：顶层是内容类型（新闻 / 招聘广告 / 学术论文），下面是按题材、行业、学科细分的子分类。
  // 分类节点同样存于统一标签树，用户可在「标签管理」中继续增删、改名或多加层级。
  { key: 'category', name: CONTENT_CATEGORY_ROOT_NAME, parentKey: null, rootKey: 'content_category' },
  // 多维度分类：来源网站维度（例如 Silicon Republic），导入时按文章站点自动归类。
  { key: 'source', name: CONTENT_SOURCE_ROOT_NAME, parentKey: null, rootKey: 'content_source' },
  { key: 'cat_news', name: '新闻', parentKey: 'category', rootKey: 'content_category' },
  { key: 'cat_news_world', name: '时政/国际', parentKey: 'cat_news', rootKey: 'content_category' },
  { key: 'cat_news_business', name: '经济/商业', parentKey: 'cat_news', rootKey: 'content_category' },
  { key: 'cat_news_tech', name: '科技/发明', parentKey: 'cat_news', rootKey: 'content_category' },
  { key: 'cat_news_society', name: '社会/文化', parentKey: 'cat_news', rootKey: 'content_category' },
  { key: 'cat_news_env', name: '环境/气候', parentKey: 'cat_news', rootKey: 'content_category' },
  { key: 'cat_news_health', name: '医疗/健康', parentKey: 'cat_news', rootKey: 'content_category' },
  { key: 'cat_news_edu', name: '教育/语言', parentKey: 'cat_news', rootKey: 'content_category' },
  { key: 'cat_news_science', name: '科学/探索', parentKey: 'cat_news', rootKey: 'content_category' },
  { key: 'cat_news_arts', name: '艺术/文化', parentKey: 'cat_news', rootKey: 'content_category' },
  { key: 'cat_news_sports', name: '体育/娱乐', parentKey: 'cat_news', rootKey: 'content_category' },
  { key: 'cat_news_history', name: '历史/人物', parentKey: 'cat_news', rootKey: 'content_category' },
  { key: 'cat_news_life', name: '生活/社会', parentKey: 'cat_news', rootKey: 'content_category' },
  { key: 'cat_job', name: '招聘广告', parentKey: 'category', rootKey: 'content_category' },
  { key: 'cat_job_tech', name: '科技/互联网', parentKey: 'cat_job', rootKey: 'content_category' },
  { key: 'cat_job_finance', name: '金融/商业', parentKey: 'cat_job', rootKey: 'content_category' },
  { key: 'cat_job_edu', name: '教育/学术', parentKey: 'cat_job', rootKey: 'content_category' },
  { key: 'cat_job_health', name: '医疗/健康', parentKey: 'cat_job', rootKey: 'content_category' },
  { key: 'cat_job_eng', name: '工程/制造', parentKey: 'cat_job', rootKey: 'content_category' },
  { key: 'cat_job_service', name: '服务/零售', parentKey: 'cat_job', rootKey: 'content_category' },
  { key: 'cat_job_public', name: '公共部门/非营利', parentKey: 'cat_job', rootKey: 'content_category' },
  { key: 'cat_paper', name: '学术论文', parentKey: 'category', rootKey: 'content_category' },
  { key: 'cat_paper_nature', name: '自然科学', parentKey: 'cat_paper', rootKey: 'content_category' },
  { key: 'cat_paper_nature_phys', name: '物理/天文', parentKey: 'cat_paper_nature', rootKey: 'content_category' },
  { key: 'cat_paper_nature_chem', name: '化学/材料', parentKey: 'cat_paper_nature', rootKey: 'content_category' },
  { key: 'cat_paper_nature_bio', name: '生物/生态', parentKey: 'cat_paper_nature', rootKey: 'content_category' },
  { key: 'cat_paper_nature_earth', name: '地球/环境', parentKey: 'cat_paper_nature', rootKey: 'content_category' },
  { key: 'cat_paper_eng', name: '工程技术', parentKey: 'cat_paper', rootKey: 'content_category' },
  { key: 'cat_paper_eng_cs', name: '计算机/人工智能', parentKey: 'cat_paper_eng', rootKey: 'content_category' },
  { key: 'cat_paper_eng_ee', name: '电子/通信', parentKey: 'cat_paper_eng', rootKey: 'content_category' },
  { key: 'cat_paper_eng_mech', name: '机械/能源', parentKey: 'cat_paper_eng', rootKey: 'content_category' },
  { key: 'cat_paper_med', name: '医学/健康', parentKey: 'cat_paper', rootKey: 'content_category' },
  { key: 'cat_paper_soc', name: '社会科学', parentKey: 'cat_paper', rootKey: 'content_category' },
  { key: 'cat_paper_soc_econ', name: '经济/管理', parentKey: 'cat_paper_soc', rootKey: 'content_category' },
  { key: 'cat_paper_soc_edu', name: '教育/心理', parentKey: 'cat_paper_soc', rootKey: 'content_category' },
  { key: 'cat_paper_soc_pol', name: '社会学/政治', parentKey: 'cat_paper_soc', rootKey: 'content_category' },
  { key: 'cat_paper_soc_law', name: '法律', parentKey: 'cat_paper_soc', rootKey: 'content_category' },
  { key: 'cat_paper_hum', name: '人文艺术', parentKey: 'cat_paper', rootKey: 'content_category' },
  { key: 'cat_paper_hum_hist', name: '历史/哲学', parentKey: 'cat_paper_hum', rootKey: 'content_category' },
  { key: 'cat_paper_hum_lit', name: '文学/语言', parentKey: 'cat_paper_hum', rootKey: 'content_category' },
  { key: 'cat_paper_hum_art', name: '艺术/建筑', parentKey: 'cat_paper_hum', rootKey: 'content_category' },
  { key: 'lang', name: '语言学习', parentKey: null, rootKey: 'language' },
  { key: 'lang_grammar', name: '语法', parentKey: 'lang', rootKey: 'language' },
  { key: 'lang_grammar_clause', name: '从句', parentKey: 'lang_grammar', rootKey: 'language' },
  { key: 'lang_clause_object', name: '宾语从句', parentKey: 'lang_grammar_clause', rootKey: 'language' },
  { key: 'lang_clause_relative', name: '定语从句', parentKey: 'lang_grammar_clause', rootKey: 'language' },
  { key: 'lang_clause_adverbial', name: '状语从句', parentKey: 'lang_grammar_clause', rootKey: 'language' },
  { key: 'lang_grammar_tense', name: '时态', parentKey: 'lang_grammar', rootKey: 'language' },
  { key: 'lang_grammar_nonfinite', name: '非谓语', parentKey: 'lang_grammar', rootKey: 'language' },
  { key: 'lang_grammar_pattern', name: '句型', parentKey: 'lang_grammar', rootKey: 'language' },
  { key: 'lang_pattern_cleft', name: '强调句', parentKey: 'lang_grammar_pattern', rootKey: 'language' },
  { key: 'lang_pattern_inversion', name: '倒装句', parentKey: 'lang_grammar_pattern', rootKey: 'language' },
  { key: 'lang_vocab', name: '词汇', parentKey: 'lang', rootKey: 'language' },
  { key: 'lang_vocab_roots', name: '词根词缀', parentKey: 'lang_vocab', rootKey: 'language' },
  { key: 'lang_vocab_collocation', name: '常见搭配', parentKey: 'lang_vocab', rootKey: 'language' },
  { key: 'lang_vocab_synonym', name: '同义/反义', parentKey: 'lang_vocab', rootKey: 'language' },
  { key: 'lang_expr', name: '表达', parentKey: 'lang', rootKey: 'language' },
  { key: 'lang_expr_writing', name: '写作句型', parentKey: 'lang_expr', rootKey: 'language' },
  { key: 'lang_expr_speaking', name: '口语表达', parentKey: 'lang_expr', rootKey: 'language' },
  { key: 'reading_topic', name: '阅读题材', parentKey: null, rootKey: 'reading_topic' },
  { key: 'topic_edu_lang', name: '教育/语言', parentKey: 'reading_topic', rootKey: 'reading_topic' },
  { key: 'topic_psych', name: '心理学', parentKey: 'reading_topic', rootKey: 'reading_topic' },
  { key: 'topic_bio', name: '生物', parentKey: 'reading_topic', rootKey: 'reading_topic' },
  { key: 'topic_env', name: '环境', parentKey: 'reading_topic', rootKey: 'reading_topic' },
  { key: 'topic_history', name: '历史/考古', parentKey: 'reading_topic', rootKey: 'reading_topic' },
  { key: 'topic_tech', name: '科技/发明', parentKey: 'reading_topic', rootKey: 'reading_topic' },
  { key: 'topic_society', name: '社会/文化', parentKey: 'reading_topic', rootKey: 'reading_topic' },
  { key: 'topic_art', name: '艺术/建筑', parentKey: 'reading_topic', rootKey: 'reading_topic' },
  { key: 'topic_econ', name: '经济/商业', parentKey: 'reading_topic', rootKey: 'reading_topic' },
  { key: 'topic_health', name: '医疗/健康', parentKey: 'reading_topic', rootKey: 'reading_topic' },
  { key: 'topic_space', name: '天文/太空', parentKey: 'reading_topic', rootKey: 'reading_topic' },
  { key: 'topic_geo', name: '地理/地质', parentKey: 'reading_topic', rootKey: 'reading_topic' },
  { key: 'topic_people', name: '人物传记', parentKey: 'reading_topic', rootKey: 'reading_topic' },
  { key: 'kb', name: '小知识', parentKey: null, rootKey: 'knowledge' },
  { key: 'kb_hist', name: '历史', parentKey: 'kb', rootKey: 'knowledge' },
  { key: 'kb_hist_food', name: '饮食', parentKey: 'kb_hist', rootKey: 'knowledge' },
  { key: 'kb_hist_arch', name: '建筑', parentKey: 'kb_hist', rootKey: 'knowledge' },
  { key: 'kb_hist_people', name: '人物', parentKey: 'kb_hist', rootKey: 'knowledge' },
  { key: 'kb_hist_society', name: '社会生活', parentKey: 'kb_hist', rootKey: 'knowledge' },
  { key: 'kb_culture', name: '文化', parentKey: 'kb', rootKey: 'knowledge' },
  { key: 'kb_culture_food', name: '饮食文化', parentKey: 'kb_culture', rootKey: 'knowledge' },
  { key: 'kb_culture_festival', name: '节日习俗', parentKey: 'kb_culture', rootKey: 'knowledge' },
  { key: 'kb_culture_art', name: '文学艺术', parentKey: 'kb_culture', rootKey: 'knowledge' },
  { key: 'kb_science', name: '科学', parentKey: 'kb', rootKey: 'knowledge' },
  { key: 'kb_science_psych', name: '心理', parentKey: 'kb_science', rootKey: 'knowledge' },
  { key: 'kb_science_bio', name: '生物', parentKey: 'kb_science', rootKey: 'knowledge' },
  { key: 'kb_science_med', name: '医学', parentKey: 'kb_science', rootKey: 'knowledge' },
  { key: 'kb_lang', name: '语言', parentKey: 'kb', rootKey: 'knowledge' },
  { key: 'kb_lang_vocab', name: '词汇延伸', parentKey: 'kb_lang', rootKey: 'knowledge' },
  { key: 'kb_lang_expr', name: '表达方式', parentKey: 'kb_lang', rootKey: 'knowledge' },
];
