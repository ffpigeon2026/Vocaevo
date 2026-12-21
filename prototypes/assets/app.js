/* =========================================================
   Vocaevo · 原型共用脚本
   - 注入侧边栏 / 顶栏
   - 通用 toast / modal / 小工具
   所有数据均为演示数据，仅用于展示界面与交互效果。
   ========================================================= */
(function () {
  'use strict';

  var V = (window.V = window.V || {});

  var ICONS = {
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M9.5 21v-6h5v6"/></svg>',
    timeline: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4.5" width="18" height="16" rx="2.5"/><path d="M3 9.5h18M8 3v3M16 3v3"/><path d="M7 14h3M12.5 14H17M7 17.5h6"/></svg>',
    library: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v18H6.5A2.5 2.5 0 0 1 4 18.5z"/><path d="M4 18.5A2.5 2.5 0 0 1 6.5 16H20"/></svg>',
    lexicon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 4v13M9 8.5h6M9 12h4"/></svg>',
    review: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11.5A8 8 0 1 0 18.2 16"/><path d="M20 5v6h-6"/></svg>',
    stats: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/></svg>',
    settings: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 9 19.35a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.64 15a1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.65 9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.64a1.7 1.7 0 0 0 1.03-1.56V3a2 2 0 1 1 4 0v.09A1.7 1.7 0 0 0 15 4.65a1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.36 9c.16.62.7 1 1.56 1.03H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1z"/></svg>',
    tag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.4"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>'
  };
  V.icons = ICONS;

  var NAV = [
    {
      label: '学习',
      items: [
        { page: 'home', name: '今日', href: 'home.html', icon: 'home' },
        { page: 'timeline', name: '时间线', href: 'timeline.html', icon: 'timeline' },
        { page: 'library', name: '内容库', href: 'library.html', icon: 'library' }
      ]
    },
    {
      label: '资产',
      items: [
        { page: 'review', name: '复习', href: 'review.html', icon: 'review', count: '23' },
        { page: 'notebook', name: '笔记本', href: 'notebook.html', icon: 'lexicon' },
        { page: 'stats', name: '统计', href: 'stats.html', icon: 'stats' }
      ]
    },
    {
      label: '系统',
      items: [
        { page: 'tags', name: '标签管理', href: 'tags.html', icon: 'tag' },
        { page: 'settings', name: '设置', href: 'settings.html', icon: 'settings' }
      ]
    }
  ];

  function brandMark(size) {
    return (
      '<svg class="brand-mark" viewBox="0 0 40 40" width="' + (size || 34) + '" height="' + (size || 34) + '" aria-hidden="true">' +
      '<circle cx="13.5" cy="13.5" r="9" fill="#7cc7a4" opacity="0.92"/>' +
      '<circle cx="26.5" cy="13.5" r="9" fill="#f0c067" opacity="0.95"/>' +
      '<circle cx="13.5" cy="26.5" r="9" fill="#5da5d8" opacity="0.9"/>' +
      '<circle cx="26.5" cy="26.5" r="9" fill="#dd8aa0" opacity="0.92"/>' +
      '<circle cx="20" cy="20" r="4.2" fill="#0f3328"/>' +
      '<circle cx="20" cy="20" r="1.7" fill="#fff"/>' +
      '</svg>'
    );
  }
  V.brandMark = brandMark;

  function buildSidebar(page) {
    var html = '';
    html += '<a class="brand" href="index.html" title="返回原型地图">' + brandMark(34) +
      '<div><div class="brand-name">Vocaevo</div><div class="brand-sub">Prototype · 原型</div></div></a>';

    NAV.forEach(function (group) {
      html += '<div class="nav-group"><div class="nav-label">' + group.label + '</div>';
      group.items.forEach(function (item) {
        var cls = 'nav-item' + (item.page === page ? ' active' : '');
        html += '<a class="' + cls + '" href="' + item.href + '">' +
          '<span class="nav-ico">' + ICONS[item.icon] + '</span>' +
          '<span>' + item.name + '</span>' +
          (item.count ? '<span class="nav-count">' + item.count + '</span>' : '') +
          (item.tag ? '<span class="nav-tag">' + item.tag + '</span>' : '') +
          '</a>';
      });
      html += '</div>';
    });

    html += '<div class="sidebar-foot">' +
      '<div class="user-card">' +
      '<div class="avatar">夏</div>' +
      '<div><div class="name">林知夏</div><div class="meta">Asia/Shanghai · 雅思 7.5</div></div>' +
      '</div>' +
      '<div class="sidebar-note">静态原型 · 演示数据<br><a href="index.html">原型地图</a> · <a href="login.html">退出登录</a></div>' +
      '</div>';
    return html;
  }

  function buildTopbar(page) {
    var title = document.body.getAttribute('data-title') || '';
    var crumb = document.body.getAttribute('data-crumb') || title;
    var titleHtml = '<div class="crumb"><span class="page-title">' + (title || 'Vocaevo 原型') + '</span>' +
      (crumb && crumb !== title ? '<span class="page-sub">/ ' + crumb + '</span>' : '') + '</div>';
    return titleHtml +
      '<div class="topbar-search">' + ICONS.search +
      '<input type="text" placeholder="搜索文章、词条…（原型占位）" aria-label="搜索" readonly tabindex="-1"></div>' +
      '<a class="due-pill" href="review.html"><span class="dot"></span>今日待复习 <b>23</b></a>' +
      '<span class="proto-flag">原型 · 演示数据</span>' +
      '<div class="avatar" title="林知夏">夏</div>';
  }

  function mountShell() {
    var page = document.body.getAttribute('data-page') || '';
    var sidebar = document.getElementById('sidebar');
    if (sidebar) sidebar.innerHTML = buildSidebar(page);
    var topbar = document.getElementById('topbar');
    if (topbar) topbar.innerHTML = buildTopbar(page);
  }

  /* ---------- toast ---------- */
  V.toast = function (message, type) {
    var root = document.getElementById('toast-root');
    if (!root) {
      root = document.createElement('div');
      root.id = 'toast-root';
      document.body.appendChild(root);
    }
    var el = document.createElement('div');
    el.className = 'toast' + (type === 'warn' ? ' warn' : '');
    el.innerHTML = '<span class="toast-dot"></span><span>' + message + '</span>';
    root.appendChild(el);
    setTimeout(function () {
      el.style.transition = 'opacity .25s, transform .25s';
      el.style.opacity = '0';
      el.style.transform = 'translateY(6px)';
      setTimeout(function () { el.remove(); }, 260);
    }, 2600);
  };

  /* ---------- modal ---------- */
  V.openModal = function (id) {
    var el = document.getElementById(id);
    if (!el) return;
    el.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  };
  V.closeModal = function (id) {
    var el = document.getElementById(id);
    if (!el) return;
    el.classList.add('hidden');
    if (!document.querySelector('.modal-backdrop:not(.hidden)')) document.body.style.overflow = '';
  };

  document.addEventListener('click', function (e) {
    var closer = e.target.closest('[data-close]');
    if (closer) {
      var id = closer.getAttribute('data-close');
      if (id) { V.closeModal(id); return; }
      var backdrop = closer.closest('.modal-backdrop');
      if (backdrop) V.closeModal(backdrop.id);
      return;
    }
    if (e.target.classList && e.target.classList.contains('modal-backdrop')) {
      V.closeModal(e.target.id);
    }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      var open = document.querySelector('.modal-backdrop:not(.hidden)');
      if (open) V.closeModal(open.id);
    }
  });

  /* ---------- tiny helpers ---------- */
  V.esc = function (s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  V.qs = function (sel, root) { return (root || document).querySelector(sel); };
  V.qsa = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  /* ---------- localStorage 包装（file:// 或隐私模式下失败时降级到内存） ---------- */
  var memStore = {};
  V.store = {
    get: function (key, fallback) {
      try {
        var raw = window.localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
      } catch (e) {
        return Object.prototype.hasOwnProperty.call(memStore, key) ? JSON.parse(JSON.stringify(memStore[key])) : fallback;
      }
    },
    set: function (key, value) {
      try { window.localStorage.setItem(key, JSON.stringify(value)); } catch (e) { memStore[key] = JSON.parse(JSON.stringify(value)); }
    }
  };

  /* =========================================================
     统一标签树：所有文章、词条、句子、小知识的标签都来自这里
     ========================================================= */
  V.TAG_TREE_KEY = 'vocaevo_tag_tree_v1';
  V.TAG_ASSIGN_KEY = 'vocaevo_tag_assignments_v1';
  V.TAG_SOURCE_KEY = 'vocaevo_tag_source_v1';
  V.DEFAULT_TAG_TREE = [
    { id: 'category', name: '内容分类', parentId: null },
    { id: 'cat_news', name: '新闻', parentId: 'category' },
    { id: 'cat_news_world', name: '时政/国际', parentId: 'cat_news' },
    { id: 'cat_news_business', name: '经济/商业', parentId: 'cat_news' },
    { id: 'cat_news_tech', name: '科技/发明', parentId: 'cat_news' },
    { id: 'cat_news_society', name: '社会/文化', parentId: 'cat_news' },
    { id: 'cat_news_env', name: '环境/气候', parentId: 'cat_news' },
    { id: 'cat_news_health', name: '医疗/健康', parentId: 'cat_news' },
    { id: 'cat_news_edu', name: '教育/语言', parentId: 'cat_news' },
    { id: 'cat_news_science', name: '科学/探索', parentId: 'cat_news' },
    { id: 'cat_news_arts', name: '艺术/文化', parentId: 'cat_news' },
    { id: 'cat_news_sports', name: '体育/娱乐', parentId: 'cat_news' },
    { id: 'cat_news_history', name: '历史/人物', parentId: 'cat_news' },
    { id: 'cat_news_life', name: '生活/社会', parentId: 'cat_news' },
    { id: 'cat_job', name: '招聘广告', parentId: 'category' },
    { id: 'cat_job_tech', name: '科技/互联网', parentId: 'cat_job' },
    { id: 'cat_job_finance', name: '金融/商业', parentId: 'cat_job' },
    { id: 'cat_job_edu', name: '教育/学术', parentId: 'cat_job' },
    { id: 'cat_job_health', name: '医疗/健康', parentId: 'cat_job' },
    { id: 'cat_job_eng', name: '工程/制造', parentId: 'cat_job' },
    { id: 'cat_job_service', name: '服务/零售', parentId: 'cat_job' },
    { id: 'cat_job_public', name: '公共部门/非营利', parentId: 'cat_job' },
    { id: 'cat_paper', name: '学术论文', parentId: 'category' },
    { id: 'cat_paper_nature', name: '自然科学', parentId: 'cat_paper' },
    { id: 'cat_paper_nature_phys', name: '物理/天文', parentId: 'cat_paper_nature' },
    { id: 'cat_paper_nature_chem', name: '化学/材料', parentId: 'cat_paper_nature' },
    { id: 'cat_paper_nature_bio', name: '生物/生态', parentId: 'cat_paper_nature' },
    { id: 'cat_paper_nature_earth', name: '地球/环境', parentId: 'cat_paper_nature' },
    { id: 'cat_paper_eng', name: '工程技术', parentId: 'cat_paper' },
    { id: 'cat_paper_eng_cs', name: '计算机/人工智能', parentId: 'cat_paper_eng' },
    { id: 'cat_paper_eng_ee', name: '电子/通信', parentId: 'cat_paper_eng' },
    { id: 'cat_paper_eng_mech', name: '机械/能源', parentId: 'cat_paper_eng' },
    { id: 'cat_paper_med', name: '医学/健康', parentId: 'cat_paper' },
    { id: 'cat_paper_soc', name: '社会科学', parentId: 'cat_paper' },
    { id: 'cat_paper_soc_econ', name: '经济/管理', parentId: 'cat_paper_soc' },
    { id: 'cat_paper_soc_edu', name: '教育/心理', parentId: 'cat_paper_soc' },
    { id: 'cat_paper_soc_pol', name: '社会学/政治', parentId: 'cat_paper_soc' },
    { id: 'cat_paper_soc_law', name: '法律', parentId: 'cat_paper_soc' },
    { id: 'cat_paper_hum', name: '人文艺术', parentId: 'cat_paper' },
    { id: 'cat_paper_hum_hist', name: '历史/哲学', parentId: 'cat_paper_hum' },
    { id: 'cat_paper_hum_lit', name: '文学/语言', parentId: 'cat_paper_hum' },
    { id: 'cat_paper_hum_art', name: '艺术/建筑', parentId: 'cat_paper_hum' },
    { id: 'lang', name: '语言学习', parentId: null },
    { id: 'lang_grammar', name: '语法', parentId: 'lang' },
    { id: 'lang_grammar_clause', name: '从句', parentId: 'lang_grammar' },
    { id: 'lang_clause_object', name: '宾语从句', parentId: 'lang_grammar_clause' },
    { id: 'lang_clause_relative', name: '定语从句', parentId: 'lang_grammar_clause' },
    { id: 'lang_clause_adverbial', name: '状语从句', parentId: 'lang_grammar_clause' },
    { id: 'lang_grammar_tense', name: '时态', parentId: 'lang_grammar' },
    { id: 'lang_grammar_nonfinite', name: '非谓语', parentId: 'lang_grammar' },
    { id: 'lang_grammar_pattern', name: '句型', parentId: 'lang_grammar' },
    { id: 'lang_pattern_cleft', name: '强调句', parentId: 'lang_grammar_pattern' },
    { id: 'lang_pattern_inversion', name: '倒装句', parentId: 'lang_grammar_pattern' },
    { id: 'lang_vocab', name: '词汇', parentId: 'lang' },
    { id: 'lang_vocab_roots', name: '词根词缀', parentId: 'lang_vocab' },
    { id: 'lang_vocab_collocation', name: '常见搭配', parentId: 'lang_vocab' },
    { id: 'lang_vocab_synonym', name: '同义/反义', parentId: 'lang_vocab' },
    { id: 'lang_expr', name: '表达', parentId: 'lang' },
    { id: 'lang_expr_writing', name: '写作句型', parentId: 'lang_expr' },
    { id: 'lang_expr_speaking', name: '口语表达', parentId: 'lang_expr' },
    { id: 'ielts', name: '阅读题材', parentId: null },
    { id: 'topic_edu_lang', name: '教育/语言', parentId: 'ielts' },
    { id: 'topic_psych', name: '心理学', parentId: 'ielts' },
    { id: 'topic_bio', name: '生物', parentId: 'ielts' },
    { id: 'topic_env', name: '环境', parentId: 'ielts' },
    { id: 'topic_history', name: '历史/考古', parentId: 'ielts' },
    { id: 'topic_tech', name: '科技/发明', parentId: 'ielts' },
    { id: 'topic_society', name: '社会/文化', parentId: 'ielts' },
    { id: 'topic_art', name: '艺术/建筑', parentId: 'ielts' },
    { id: 'topic_econ', name: '经济/商业', parentId: 'ielts' },
    { id: 'topic_health', name: '医疗/健康', parentId: 'ielts' },
    { id: 'topic_space', name: '天文/太空', parentId: 'ielts' },
    { id: 'topic_geo', name: '地理/地质', parentId: 'ielts' },
    { id: 'topic_people', name: '人物传记', parentId: 'ielts' },
    { id: 'kb', name: '小知识', parentId: null },
    { id: 'kb_hist', name: '历史', parentId: 'kb' },
    { id: 'kb_hist_food', name: '饮食', parentId: 'kb_hist' },
    { id: 'kb_hist_arch', name: '建筑', parentId: 'kb_hist' },
    { id: 'kb_hist_people', name: '人物', parentId: 'kb_hist' },
    { id: 'kb_hist_society', name: '社会生活', parentId: 'kb_hist' },
    { id: 'kb_culture', name: '文化', parentId: 'kb' },
    { id: 'kb_culture_food', name: '饮食文化', parentId: 'kb_culture' },
    { id: 'kb_culture_festival', name: '节日习俗', parentId: 'kb_culture' },
    { id: 'kb_culture_art', name: '文学艺术', parentId: 'kb_culture' },
    { id: 'kb_science', name: '科学', parentId: 'kb' },
    { id: 'kb_science_psych', name: '心理', parentId: 'kb_science' },
    { id: 'kb_science_bio', name: '生物', parentId: 'kb_science' },
    { id: 'kb_science_med', name: '医学', parentId: 'kb_science' },
    { id: 'kb_lang', name: '语言', parentId: 'kb' },
    { id: 'kb_lang_vocab', name: '词汇延伸', parentId: 'kb_lang' },
    { id: 'kb_lang_expr', name: '表达方式', parentId: 'kb_lang' }
  ];
  V.DEFAULT_TAG_ASSIGNMENTS = {
    article: {
      c1: ['cat_news_edu', 'topic_edu_lang', 'lang_expr_writing'], c2: ['cat_news_env', 'topic_env'],
      c3: ['cat_news_arts', 'topic_art'], c4: ['cat_news_history', 'topic_history'],
      c5: ['cat_news_tech', 'topic_tech'], c6: ['cat_news_society', 'topic_society'],
      c7: ['cat_news_env', 'topic_env'], c8: ['cat_news_history', 'topic_history']
    },
    word: {
      w1: ['lang_vocab_roots'], w2: ['lang_vocab_roots'], w10: ['lang_vocab_collocation']
    },
    sentence: {
      s1: ['lang_clause_relative'], s2: ['lang_pattern_cleft'], s3: ['lang_grammar_nonfinite'], s4: ['lang_clause_relative']
    },
    knowledge: {
      k1: ['kb_science_psych'], k2: ['kb_hist_society'], k3: ['kb_culture_art']
    }
  };
  V.loadTagNodes = function () {
    var arr = V.store.get(V.TAG_TREE_KEY, null);
    if (!Array.isArray(arr) || !arr.length) arr = JSON.parse(JSON.stringify(V.DEFAULT_TAG_TREE));
    var hasCategory = arr.some(function (n) { return n && n.id === 'category' && !n.parentId; });
    if (!hasCategory) {
      V.DEFAULT_TAG_TREE.forEach(function (n) { if (n.id === 'category' || n.id.indexOf('cat_') === 0) arr.push(n); });
    }
    var seen = {};
    return arr.filter(function (n) {
      if (!n || !n.id || !n.name || seen[n.id]) return false;
      seen[n.id] = true;
      return true;
    }).map(function (n) {
      var name = String(n.name);
      /* 兼容旧版本地存储里的旧名称 */
      if (String(n.id) === 'ielts' && name === '雅思阅读题材') name = '阅读题材';
      return { id: String(n.id), name: name, parentId: n.parentId ? String(n.parentId) : null };
    });
  };
  V.saveTagNodes = function (nodes) { V.store.set(V.TAG_TREE_KEY, nodes); };
  V.getTagNode = function (nodes, id) {
    return nodes.filter(function (n) { return n.id === id; })[0] || null;
  };
  V.tagChildren = function (nodes, parentId) {
    return nodes.filter(function (n) { return (n.parentId || null) === (parentId || null); });
  };
  V.tagPath = function (nodes, id) {
    var parts = [];
    var cur = V.getTagNode(nodes, id);
    var guard = 0;
    while (cur && guard < 50) {
      parts.unshift(cur.name);
      cur = cur.parentId ? V.getTagNode(nodes, cur.parentId) : null;
      guard++;
    }
    return parts.join(' / ');
  };
  V.tagDescendantIds = function (nodes, id) {
    var out = [id];
    V.tagChildren(nodes, id).forEach(function (c) {
      out = out.concat(V.tagDescendantIds(nodes, c.id));
    });
    return out;
  };
  V.getTagAssignments = function () {
    var a = V.store.get(V.TAG_ASSIGN_KEY, null);
    if (!a || typeof a !== 'object') a = JSON.parse(JSON.stringify(V.DEFAULT_TAG_ASSIGNMENTS));
    ['article', 'word', 'sentence', 'knowledge'].forEach(function (k) {
      if (!a[k] || typeof a[k] !== 'object') a[k] = {};
    });
    /* 旧版本地存储：为尚未设置「内容分类」的文章补上默认分类 */
    var catIds = {};
    V.DEFAULT_TAG_TREE.forEach(function (n) { if (n.id === 'category' || n.id.indexOf('cat_') === 0) catIds[n.id] = true; });
    Object.keys(V.DEFAULT_TAG_ASSIGNMENTS.article).forEach(function (id) {
      var list = Array.isArray(a.article[id]) ? a.article[id] : [];
      var hasCat = list.some(function (tid) { return !!catIds[tid]; });
      if (hasCat) return;
      var def = V.DEFAULT_TAG_ASSIGNMENTS.article[id].filter(function (tid) { return !!catIds[tid]; })[0];
      if (def) list.push(def);
      a.article[id] = list;
    });
    return a;
  };
  V.saveTagAssignments = function (a) { V.store.set(V.TAG_ASSIGN_KEY, a); };
  V.getTagSource = function (kind, id) {
    var all = V.store.get(V.TAG_SOURCE_KEY, null);
    if (!all || typeof all !== 'object') return 'ai';
    var m = all[kind];
    if (!m || typeof m !== 'object') return 'ai';
    return m[id] === 'user' ? 'user' : 'ai';
  };
  V.setTagSource = function (kind, id, source) {
    var all = V.store.get(V.TAG_SOURCE_KEY, null);
    if (!all || typeof all !== 'object') all = {};
    if (!all[kind] || typeof all[kind] !== 'object') all[kind] = {};
    all[kind][id] = source === 'user' ? 'user' : 'ai';
    V.store.set(V.TAG_SOURCE_KEY, all);
  };
  V.getAssignedTagIds = function (kind, id) {
    var a = V.getTagAssignments();
    var raw = (a[kind] && Array.isArray(a[kind][id])) ? a[kind][id] : [];
    var nodes = V.loadTagNodes();
    var exists = {};
    nodes.forEach(function (n) { exists[n.id] = true; });
    return raw.filter(function (tid) { return exists[tid]; });
  };
  V.setAssignedTagIds = function (kind, id, ids, source) {
    var a = V.getTagAssignments();
    if (!a[kind]) a[kind] = {};
    a[kind][id] = (ids || []).slice();
    V.saveTagAssignments(a);
    V.setTagSource(kind, id, source || 'user');
  };
  V.removeTagIdsFromAssignments = function (ids) {
    var drop = {};
    (ids || []).forEach(function (id) { drop[id] = true; });
    var a = V.getTagAssignments();
    ['article', 'word', 'sentence', 'knowledge'].forEach(function (kind) {
      Object.keys(a[kind] || {}).forEach(function (objId) {
        a[kind][objId] = (a[kind][objId] || []).filter(function (tid) { return !drop[tid]; });
      });
    });
    V.saveTagAssignments(a);
  };
  V.tagChipsHtml = function (ids, emptyText) {
    var nodes = V.loadTagNodes();
    var valid = (ids || []).filter(function (id) { return !!V.getTagNode(nodes, id); });
    if (!valid.length) return emptyText ? '<span class="muted small">' + escHtml(emptyText) + '</span>' : '';
    return valid.map(function (id) {
      var node = V.getTagNode(nodes, id);
      return '<span class="tag-pill" title="' + escHtml(V.tagPath(nodes, id)) + '" data-tag-id="' + escHtml(id) + '">' + escHtml(node.name) + '</span>';
    }).join('');
    function escHtml(s) {
      return String(s).replace(/[&<>"']/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
      });
    }
  };
  /* ---------- AI 标签推荐（原型规则；真实产品由 LLM 推荐） ---------- */
  V.suggestWordTags = function (text) {
    var key = String(text || '').replace(/\s+/g, ' ').trim().toLowerCase();
    var map = {
      rigid: ['lang_vocab_roots'], plateau: ['lang_vocab_collocation'], immersion: ['lang_vocab_roots'],
      deliberate: ['lang_vocab_collocation'], retention: ['lang_vocab_synonym'], subtle: ['lang_vocab_roots'],
      awkward: ['lang_vocab_synonym'], resilience: ['lang_vocab_roots'], fluency: ['lang_vocab_collocation'],
      odds: ['lang_vocab_collocation'], compound: ['lang_vocab_roots'], discouraged: ['lang_vocab_roots'],
      foolish: ['lang_vocab_collocation'], acquisition: ['lang_vocab_roots'],
      'new vocabulary': ['lang_vocab_collocation'], 'hit a plateau': ['lang_vocab_collocation'], 'sound foolish': ['lang_vocab_collocation']
    };
    if (map[key]) return map[key].slice();
    return /\s/.test(key) ? ['lang_vocab_collocation'] : ['lang_vocab_roots'];
  };
  V.suggestSentenceTags = function (text) {
    var t = String(text || '');
    var tags = [];
    if (/\bit is\b[^.!?]*\bthat\b/i.test(t)) tags.push('lang_pattern_cleft');
    if (/\b(which|who|whom|whose|where)\b/i.test(t) && !/\bit is\b[^.!?]*\bthat\b/i.test(t)) tags.push('lang_clause_relative');
    if (/\b(say|says|think|thinks|believe|believes|know|knows|show|shows|suggest|suggests|found|expect|expects|understand|understands)\b[^.!?]*\bthat\b/i.test(t)) tags.push('lang_clause_object');
    if (/\b(because|although|though|whereas|unless|whereas|since)\b/i.test(t)) tags.push('lang_clause_adverbial');
    if (/\b(being|having|doing|living|ordering|arguing|asking|recording|comparing|adjusting)\b/i.test(t)) tags.push('lang_grammar_nonfinite');
    if (!tags.length) tags.push('lang_grammar');
    return tags.filter(function (v, i, arr) { return arr.indexOf(v) === i; });
  };
  V.suggestKnowledgeTags = function (types, context) {
    var map = { '文化背景': 'kb_culture', '历史常识': 'kb_hist', '科学常识': 'kb_science', '词汇延伸': 'kb_lang_vocab', '语言表达': 'kb_lang_expr' };
    var tags = [];
    (types || []).forEach(function (t) { if (map[t] && tags.indexOf(map[t]) === -1) tags.push(map[t]); });
    var ctx = String(context || '');
    if (/discourag|foolish|anxiety|motivation/i.test(ctx) && tags.indexOf('kb_science_psych') === -1) tags.push('kb_science_psych');
    if (/plateau|vocabulary|word|language|grammar/i.test(ctx) && tags.indexOf('kb_lang_vocab') === -1) tags.push('kb_lang_vocab');
    if (/paper cup|history|century|1850/i.test(ctx) && tags.indexOf('kb_hist_society') === -1) tags.push('kb_hist_society');
    if (/library/i.test(ctx) && tags.indexOf('kb_culture_art') === -1) tags.push('kb_culture_art');
    return tags;
  };
  /* 通用标签选择弹窗：树形多选 / 单选 + 搜索 + 弹窗内直接新增 / 编辑 / 移动 / 删除标签 */
  V.openTagPicker = function (opts) {
    opts = opts || {};
    var old = document.getElementById('tag-picker-backdrop');
    if (old) old.remove();
    var rootId = opts.rootId || null;
    var single = !!opts.single;
    var nodes = V.loadTagNodes();
    var exists = {};
    nodes.forEach(function (n) { exists[n.id] = true; });
    var selected = (opts.selected || []).filter(function (id) { return exists[id]; });
    if (single && selected.length > 1) selected = selected.slice(0, 1);
    var query = '';
    var editingId = null;
    var pendingDeleteId = null;
    var root = document.createElement('div');
    root.className = 'modal-backdrop';
    root.id = 'tag-picker-backdrop';
    root.innerHTML = '' +
      '<div class="modal medium" role="dialog" aria-modal="true" aria-labelledby="tp-title">' +
        '<div class="modal-head"><div><h3 id="tp-title">' + V.esc(opts.title || '选择标签') + '</h3><p>' + V.esc(opts.subtitle || (single ? '标签来自统一的标签管理 · 单选' : '标签来自统一的标签管理 · 可多选')) + '</p></div><button type="button" class="icon-btn" data-tp-close aria-label="关闭">×</button></div>' +
        '<div class="modal-body tp-body">' +
          '<div class="row gap-8 tp-search-row"><div class="search-box" style="flex:1"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input class="input input-sm" id="tp-search" type="search" placeholder="搜索标签名称或路径…"></div><button type="button" class="btn btn-soft btn-sm" id="tp-add-tag">＋ 新增标签</button></div>' +
          '<div class="tp-editor hidden" id="tp-editor">' +
            '<div class="tp-editor-title" id="tp-editor-title">新增标签</div>' +
            '<div class="form-grid">' +
              '<div class="field"><label for="tp-edit-name">标签名称</label><input class="input input-sm" id="tp-edit-name" type="text" maxlength="24" placeholder="例如：宾语从句、饮食"></div>' +
              '<div class="field"><label for="tp-edit-parent">父标签</label><select class="select input-sm" id="tp-edit-parent"></select></div>' +
            '</div>' +
            '<div class="row gap-8 mt-8"><button type="button" class="btn btn-primary btn-sm" id="tp-edit-save">保存</button><button type="button" class="btn btn-ghost btn-sm" id="tp-edit-cancel">取消</button></div>' +
          '</div>' +
          '<div class="tp-confirm hidden" id="tp-confirm">' +
            '<div class="small" id="tp-confirm-text"></div>' +
            '<div class="row gap-8 mt-8"><button type="button" class="btn btn-danger btn-sm" id="tp-del-confirm">确认删除</button><button type="button" class="btn btn-ghost btn-sm" id="tp-del-cancel">取消</button></div>' +
          '</div>' +
          '<div class="tp-tree" id="tp-tree"></div>' +
        '</div>' +
        '<div class="modal-foot tp-foot"><span class="small muted" id="tp-count"></span><span class="spacer"></span><button type="button" class="btn btn-ghost" data-tp-close>取消</button><button type="button" class="btn btn-primary" id="tp-save">确定</button></div>' +
      '</div>';
    document.body.appendChild(root);
    function visible() {
      if (!rootId) return nodes;
      var ids = V.tagDescendantIds(nodes, rootId);
      return nodes.filter(function (n) { return ids.indexOf(n.id) !== -1 && n.id !== rootId; });
    }
    function rowHtml(n, depth, flat) {
      var isSel = selected.indexOf(n.id) !== -1;
      var path = V.tagPath(nodes, n.id);
      return '<div class="tp-row' + (isSel ? ' selected' : '') + '" data-tp-id="' + V.esc(n.id) + '" style="padding-left:' + (10 + depth * 20) + 'px">' +
        '<button type="button" class="tp-select" aria-pressed="' + (isSel ? 'true' : 'false') + '">' +
          '<span class="tp-check">' + (isSel ? '✓' : '') + '</span>' +
          '<span class="tp-name">' + V.esc(n.name) + '</span>' +
          '<span class="tp-path">' + (flat ? V.esc(path) : '') + '</span>' +
        '</button>' +
        '<button type="button" class="tp-mini" data-tp-edit="' + V.esc(n.id) + '">编辑</button>' +
        '<button type="button" class="tp-mini danger" data-tp-del="' + V.esc(n.id) + '">删除</button>' +
      '</div>';
    }
    function renderTree() {
      var tree = document.getElementById('tp-tree');
      var q = query.trim().toLowerCase();
      var vis = visible();
      var html = '';
      if (!vis.length) {
        html = '<div class="lib-empty">这里还没有标签，可点击上方「＋ 新增标签」直接添加。</div>';
      } else if (q) {
        var matched = vis.filter(function (n) {
          return (n.name + ' ' + V.tagPath(nodes, n.id)).toLowerCase().indexOf(q) !== -1;
        });
        html = matched.length ? matched.map(function (n) { return rowHtml(n, 0, true); }).join('') : '<div class="lib-empty">没有匹配的标签。</div>';
      } else {
        function walk(pid, depth) {
          return V.tagChildren(nodes, pid).map(function (n) {
            return rowHtml(n, depth, false) + walk(n.id, depth + 1);
          }).join('');
        }
        html = walk(rootId || null, 0);
      }
      tree.innerHTML = html;
      V.qsa('#tp-tree .tp-row').forEach(function (row) {
        row.addEventListener('click', function (e) {
          if (e.target.closest('[data-tp-edit]') || e.target.closest('[data-tp-del]')) return;
          var id = row.getAttribute('data-tp-id');
          if (single) {
            selected = [id];
          } else {
            var idx = selected.indexOf(id);
            if (idx >= 0) selected.splice(idx, 1); else selected.push(id);
          }
          renderTree();
        });
      });
      V.qsa('#tp-tree [data-tp-edit]').forEach(function (b) {
        b.addEventListener('click', function (e) { e.stopPropagation(); openEditor(b.getAttribute('data-tp-edit')); });
      });
      V.qsa('#tp-tree [data-tp-del]').forEach(function (b) {
        b.addEventListener('click', function (e) { e.stopPropagation(); askDelete(b.getAttribute('data-tp-del')); });
      });
      document.getElementById('tp-count').textContent = '已选 ' + selected.length + ' 个标签';
    }
    function parentOptions(editId) {
      var excluded = {};
      if (editId) V.tagDescendantIds(nodes, editId).forEach(function (id) { excluded[id] = true; });
      var optsHtml = rootId ? '' : '<option value="">无（根标签）</option>';
      function optHtml(pid, depth) {
        return V.tagChildren(nodes, pid).map(function (c) {
          if (excluded[c.id]) return '';
          return '<option value="' + V.esc(c.id) + '">' + new Array(depth + 1).join('　') + V.esc(c.name) + '</option>' + optHtml(c.id, depth + 1);
        }).join('');
      }
      if (rootId) {
        var rootNode = V.getTagNode(nodes, rootId);
        if (rootNode && !excluded[rootNode.id]) optsHtml += '<option value="' + V.esc(rootNode.id) + '">' + V.esc(rootNode.name) + '（分支根）</option>';
        optsHtml += optHtml(rootId, 1);
      } else {
        optsHtml += optHtml(null, 0);
      }
      return optsHtml;
    }
    function toggleEditor(show) {
      document.getElementById('tp-editor').classList.toggle('hidden', !show);
      if (!show) editingId = null;
    }
    function openEditor(editId) {
      pendingDeleteId = null;
      document.getElementById('tp-confirm').classList.add('hidden');
      editingId = editId || null;
      var n = editId ? V.getTagNode(nodes, editId) : null;
      document.getElementById('tp-editor-title').textContent = n ? '编辑标签' : '新增标签';
      document.getElementById('tp-edit-name').value = n ? n.name : '';
      var sel = document.getElementById('tp-edit-parent');
      sel.innerHTML = parentOptions(editId);
      sel.value = n ? (n.parentId || '') : (rootId || '');
      if (rootId && !n) sel.value = rootId;
      toggleEditor(true);
      setTimeout(function () { document.getElementById('tp-edit-name').focus(); }, 40);
    }
    function saveEditor() {
      var name = document.getElementById('tp-edit-name').value.trim();
      if (!name) { V.toast('请填写标签名称', 'warn'); return; }
      var parentId = document.getElementById('tp-edit-parent').value || null;
      if (!parentId && rootId) parentId = rootId;
      var dup = nodes.some(function (n) {
        return n.id !== editingId && (n.parentId || null) === parentId && n.name.toLowerCase() === name.toLowerCase();
      });
      if (dup) { V.toast('同一层级下已存在同名标签', 'warn'); return; }
      if (editingId) {
        var n = V.getTagNode(nodes, editingId);
        if (n) {
          if (parentId && V.tagDescendantIds(nodes, editingId).indexOf(parentId) !== -1) { V.toast('不能把标签移动到自己或子标签下面', 'warn'); return; }
          n.name = name;
          n.parentId = parentId;
        }
        V.toast('已保存标签「' + name + '」');
      } else {
        var item = { id: 't_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: name, parentId: parentId };
        nodes.push(item);
        if (single) selected = [item.id]; else if (selected.indexOf(item.id) === -1) selected.push(item.id);
        V.toast('已新增并选中标签「' + name + '」');
      }
      V.saveTagNodes(nodes);
      toggleEditor(false);
      renderTree();
    }
    function askDelete(id) {
      pendingDeleteId = id;
      toggleEditor(false);
      var n = V.getTagNode(nodes, id);
      if (!n) return;
      var ids = V.tagDescendantIds(nodes, id);
      var counts = (function () {
        var a = V.getTagAssignments();
        var c = {};
        ['article', 'word', 'sentence', 'knowledge'].forEach(function (kind) {
          var m = a[kind] || {};
          Object.keys(m).forEach(function (objId) {
            (m[objId] || []).forEach(function (tid) { c[tid] = (c[tid] || 0) + 1; });
          });
        });
        return c;
      })();
      var used = ids.reduce(function (s, tid) { return s + (counts[tid] || 0); }, 0);
      document.getElementById('tp-confirm-text').textContent =
        '删除「' + n.name + '」' + (ids.length > 1 ? '及其 ' + (ids.length - 1) + ' 个子标签' : '') +
        (used ? '，并从 ' + used + ' 处已打标签的内容上移除该标签' : '（当前未被使用）') + '？';
      document.getElementById('tp-confirm').classList.remove('hidden');
    }
    renderTree();
    document.getElementById('tp-search').addEventListener('input', function () {
      query = this.value;
      renderTree();
    });
    document.getElementById('tp-add-tag').addEventListener('click', function () { openEditor(null); });
    document.getElementById('tp-edit-cancel').addEventListener('click', function () { toggleEditor(false); });
    document.getElementById('tp-edit-save').addEventListener('click', saveEditor);
    document.getElementById('tp-del-cancel').addEventListener('click', function () {
      pendingDeleteId = null;
      document.getElementById('tp-confirm').classList.add('hidden');
    });
    document.getElementById('tp-del-confirm').addEventListener('click', function () {
      if (!pendingDeleteId) return;
      var ids = V.tagDescendantIds(nodes, pendingDeleteId);
      var n = V.getTagNode(nodes, pendingDeleteId);
      nodes = nodes.filter(function (x) { return ids.indexOf(x.id) === -1; });
      V.removeTagIdsFromAssignments(ids);
      V.saveTagNodes(nodes);
      selected = selected.filter(function (id) { return ids.indexOf(id) === -1; });
      pendingDeleteId = null;
      document.getElementById('tp-confirm').classList.add('hidden');
      V.toast('已删除标签「' + (n ? n.name : '') + '」，并同步移除相关引用');
      renderTree();
    });
    function close() {
      root.remove();
      document.removeEventListener('keydown', onKey);
    }
    function onKey(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', onKey);
    V.qsa('[data-tp-close]', root).forEach(function (b) { b.addEventListener('click', close); });
    root.addEventListener('click', function (e) { if (e.target === root) close(); });
    document.getElementById('tp-save').addEventListener('click', function () {
      var ids = selected.filter(function (id) { return !!V.getTagNode(nodes, id); });
      close();
      if (typeof opts.onSave === 'function') opts.onSave(ids);
    });
  };

  /* ---------- 小知识：AI 预设内容生成（原型演示数据） ---------- */
  V.KNOWLEDGE_OPTIONS = ['文化背景', '词汇延伸', '历史常识', '科学常识', '语言表达'];
  var KB_RULES = [
    {
      re: /sound foolish|foolish/i,
      blocks: {
        '文化背景': '在二语学习研究中，“愿意听起来很傻”（willingness to sound foolish）被视为口语进步的重要前提：成人学习者往往因为害怕犯错而减少开口，反而错过反馈机会。',
        '词汇延伸': 'sound 在这里作连系动词，表示“听起来”，后接形容词 foolish；foolish = fool（傻瓜）+ -ish（形容词后缀）。类似表达：sound silly / feel awkward。',
        '科学常识': '语言学习研究表明，低焦虑、允许犯错的环境能增加学习者开口的次数，从而获得更多反馈与修正机会。',
        '语言表达': 'a willingness to sound foolish 是“愿意做某事”的名词化表达（willingness to do）；可用于写作：A willingness to ask questions is the first step to learning.'
      }
    },
    {
      re: /plateau/i,
      blocks: {
        '词汇延伸': 'plateau 源自法语，原义“平坦的高地”；作名词指“高原”，引申为“平台期”。搭配：hit / reach a plateau（进入平台期）。近义表达：stagnation（停滞）。',
        '语言表达': 'It is the plateau that arrives a few months in… 使用了强调句 It is … that …，强调学习中最容易被忽视的瓶颈。',
        '科学常识': '技能学习常呈“快速进步—平台期—再突破”的非线性曲线；平台期并非退步，而是大脑在整合已有知识。'
      }
    },
    {
      re: /discouraged|discourage/i,
      blocks: {
        '词汇延伸': 'discouraged = dis-（去除）+ courage（勇气）+ -ed（形容词后缀）→“失去勇气的、气馁的”。反义词：encouraged；名词：discouragement。',
        '语言表达': 'feel discouraged and quit 中 feel + 形容词表示状态，and quit 与 feel 并列；可仿写：Learners who expect steady progress may feel frustrated and give up.',
        '文化背景': '在成长型思维（growth mindset）的讨论中，把“暂时受挫”看作学习过程的一部分，比把它当成能力不足更有利于坚持。'
      }
    },
    {
      re: /immersion|magic solution/i,
      blocks: {
        '词汇延伸': 'immersion = im-（进入）+ mers（沉）+ -ion（名词后缀）→“沉浸”；immerse oneself in sth 表示“使自己沉浸于某事”。',
        '语言表达': 'not a magic solution 是口语与写作中常见的“并非万能药”表达；类似：not a silver bullet / not a cure-all。',
        '科学常识': '二语习得研究区分“自然习得”与“有意学习”：沉浸环境能提供大量输入，但学习者仍需要针对反馈的刻意练习。'
      }
    },
    {
      re: /odds/i,
      blocks: {
        '词汇延伸': 'odds 源自古英语“奇数、不平”，the odds 表示“可能性、几率”；the odds of doing sth 表示“做某事的几率”；against all odds 表示“尽管困难重重”。',
        '语言表达': 'the odds improve dramatically 中 improve 表示“变好、提高”，dramatically 表示“显著地、戏剧性地”；可替换为：the chances rise sharply。'
      }
    },
    {
      re: /library|public library/i,
      blocks: {
        '历史常识': '英国的公共图书馆依据 1850 年《公共图书馆法》逐步普及，由地方议会运营；今天许多社区图书馆同时提供免费上网、求职辅导和儿童活动空间。',
        '文化背景': '在英语文化中，neighbourhood library 往往不仅是借书的地方，也是社区居民交流、学习和免费使用公共资源的空间。',
        '词汇延伸': 'neighbourhood（英式拼写）＝美式 neighborhood，指“街区、社区”；public library 是可数名词短语。'
      }
    },
    {
      re: /paper cup/i,
      blocks: {
        '历史常识': '一次性纸杯的普及与 20 世纪初公共卫生运动有关：城市推行“一杯一用”以减少共用杯具带来的疾病传播，随后被自动售货机和快餐业大规模采用。',
        '词汇延伸': 'humble 原义“谦逊的、卑微的”，a short history of the humble paper cup 用 humble 赋予日常物品亲切、平实的色彩。',
        '语言表达': 'a short history of … 是介绍事物来历的常见标题结构；可仿写：A short history of the paper straw。'
      }
    },
    {
      re: /language|fluent|fluency|second-language acquisition|adult/i,
      blocks: {
        '科学常识': '二语习得研究认为，成人学习语言并非“错过关键期就无法学好”：成人已有母语知识和学习策略，在时间投入与刻意练习充足时同样可以达到较高流利度。',
        '词汇延伸': 'fluent（形容词）→ fluency（名词，流利）；acquire → acquisition（习得）；resilience（韧性）＝ re- + salire（跳）→“弹回”。',
        '文化背景': '在英语教育语境中，autonomous learning（自主学习）和 lifelong learning（终身学习）常被放在一起讨论。'
      }
    }
  ];
  V.knowledgeGenerate = function (option, context) {
    var ctx = (context || '').replace(/\s+/g, ' ').trim();
    for (var i = 0; i < KB_RULES.length; i++) {
      if (KB_RULES[i].re.test(ctx) && KB_RULES[i].blocks[option]) return KB_RULES[i].blocks[option];
    }
    var snippet = ctx ? '「' + (ctx.length > 50 ? ctx.slice(0, 50) + '…' : ctx) + '」' : '这个主题';
    var generic = {
      '文化背景': '围绕' + snippet + '的文化背景：这一表达 / 主题在英语使用场景中常与特定的社会习惯、教育传统或媒体语境相关；理解这些背景有助于更自然地把握它的语气与用法。',
      '词汇延伸': '围绕' + snippet + '的词汇延伸：可关注其词源、构词、常见搭配与近义表达，并把相关搭配放回原句语境中复习。',
      '历史常识': '围绕' + snippet + '的历史常识：该事物或说法往往有其历史渊源，了解它出现的时间与背景，能帮助记忆与跨文化理解。',
      '科学常识': '围绕' + snippet + '的科学常识：相关现象通常可以从语言学、心理学或自然科学的角度得到解释；可把“观察—假设—验证”的思路用在语言学习上。',
      '语言表达': '围绕' + snippet + '的表达方式：注意此处的句型、搭配与正式程度，并尝试用相同结构仿写一个新句子。'
    };
    return generic[option] || ('关于' + snippet + '的 AI 小知识（演示内容）');
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountShell);
  } else {
    mountShell();
  }
})();
