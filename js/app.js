/* ============================================================
   计算机组成原理 · 期末复习
   知识树（带动画展开/收起） + 随机刷题 + 错题本
   ============================================================ */
(function () {
  'use strict';

  const LS_KEY = 'coa-review-v1';
  const KB = window.KB || [];
  const QUIZ = window.QUIZ || [];
  const byId = id => document.getElementById(id);

  /* ---------------- 状态与持久化 ---------------- */
  let saved = { wrong: {}, stats: { total: 0, correct: 0 }, optPrev: {}, order: 'random', mode: 'answer' };
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) saved = Object.assign(saved, JSON.parse(raw));
  } catch (e) { /* 隐私模式忽略 */ }
  saved.optPrev = saved.optPrev || {};
  saved.wrong = saved.wrong || {};
  saved.stats = saved.stats || { total: 0, correct: 0 };
  saved.stats.total = saved.stats.total || 0;
  saved.stats.correct = saved.stats.correct || 0;
  saved.order = saved.order === 'seq' ? 'seq' : 'random';
  saved.mode = saved.mode === 'review' ? 'review' : 'answer';

  const persist = () => {
    try { localStorage.setItem(LS_KEY, JSON.stringify(saved)); } catch (e) {}
  };

  const state = {
    view: 'tree',
    mod: 'choice',
    round: null,
    active: null,
    filter: '',
    order: saved.order,
    mode: saved.mode
  };

  /* ---------------- 工具 ---------------- */
  const esc = s => String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  const shuffle = arr => {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };

  const toast = msg => {
    const t = byId('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove('show'), 1900);
  };

  const topicTitle = id => {
    for (const ch of KB) {
      for (const tp of ch.topics) if (tp.id === id) {
        return ch.title.replace(/^第\d+章\s*/, '') + ' · ' + tp.title;
      }
    }
    return id;
  };

  /* ---------------- 判分 ---------------- */
  const norm = s => String(s == null ? '' : s)
    .replace(/[\uff01-\uff5e]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/\u3000/g, ' ')
    .replace(/[\s,，。;；、:：!！?？"'“”‘’()（）\[\]【】《》<>]/g, '')
    .replace(/[—–－−]/g, '-')
    .toLowerCase();

  const stripParen = s => norm(s).replace(/[（(][^）)]*[）)]/g, '');

  const numTokens = s => (norm(s).match(/[+-]?\d+(?:\.\d+)?/g) || [])
    .map(x => x.replace(/^\+/, '').replace(/^(-?)0+(?=\d)/, '$1'));

  const judgeFill = (input, item) => {
    const u = norm(input);
    if (!u) return false;
    const accepts = [].concat(item.ans || [], item.accept || []);
    for (const a of accepts) {
      const n = norm(a);
      if (n && n === u) return true;
    }
    if (stripParen(input) && stripParen(input) === stripParen(item.ans[0])) return true;
    const ua = numTokens(input);
    if (ua.length) {
      for (const a of accepts) {
        const an = numTokens(a);
        if (an.length && an.length === ua.length && an.join('|') === ua.join('|')) return true;
      }
    }
    for (const a of accepts) {
      const n = stripParen(a);
      if (n && u && n === u) return true;
    }
    return false;
  };

  /* 选项顺序：每次出现都重排，且保证与上一次不同 */
  const makeOrder = q => {
    const n = q.opts.length;
    const base = Array.from({ length: n }, (_, i) => i);
    let hist = saved.optPrev[q.id];
    if (!Array.isArray(hist)) hist = hist ? [hist.join('')] : [];
    hist = hist.map(String).slice(-3);              // 记住最近 3 次排列
    let out = shuffle(base);
    let tries = 0;
    while (hist.includes(out.join('')) && tries++ < 40) out = shuffle(base);
    hist.push(out.join(''));
    saved.optPrev[q.id] = hist.slice(-3);
    persist();
    return out;
  };

  /* 题目顺序：乱序（随机）或顺序（按卷别、题号） */
  const orderItems = items => {
    if (state.order === 'seq') {
      const rank = { A: 0, B: 1, K: 2 };
      return items.slice().sort((a, b) =>
        ((rank[a.paper] ?? 3) - (rank[b.paper] ?? 3)) || (a.no - b.no));
    }
    return shuffle(items);
  };

  /* ---------------- 顶栏统计 ---------------- */
  function paintStats() {
    const wrongCount = wrongItems().length;
    const st = saved.stats;
    const rate = st.total ? Math.round(st.correct / st.total * 100) : 0;
    byId('topStat').innerHTML =
      '<div><b>' + st.total + '</b>已答题</div>' +
      '<div><b>' + rate + '%</b>正确率</div>' +
      '<div><b>' + wrongCount + '</b>待攻克</div>';
    const badge = byId('wrongBadge');
    badge.textContent = wrongCount;
    badge.classList.toggle('show', wrongCount > 0);
  }

  /* ---------------- 视图切换 ---------------- */
  function setView(v) {
    state.view = v;
    document.querySelectorAll('.view').forEach(el => {
      const on = el.id === 'view-' + v;
      el.classList.toggle('is-active', on);
      if (on) {
        el.classList.remove('fade-in');
        void el.offsetWidth;
        el.classList.add('fade-in');
      }
    });
    document.querySelectorAll('.tab').forEach(el => el.classList.toggle('is-active', el.dataset.view === v));
    if (v === 'wrong') paintWrong();
    if (v === 'quiz' && !state.round) startRound(state.mod);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ============================================================
     一、知识树
     ============================================================ */
  function blockHTML(b) {
    switch (b.t) {
      case 'p':   return '<p class="blk blk-p">' + b.v + '</p>';
      case 'ul':  return '<ul class="blk blk-ul">' + b.v.map(x => '<li>' + x + '</li>').join('') + '</ul>';
      case 'ol':  return '<ol class="blk blk-ol">' + b.v.map(x => '<li>' + x + '</li>').join('') + '</ol>';
      case 'steps': return '<ol class="blk blk-steps">' + b.v.map(x => '<li>' + x + '</li>').join('') + '</ol>';
      case 'formula': return '<div class="blk blk-formula">' + esc(b.v) + '</div>';
      case 'warn': return '<div class="blk blk-warn"><b>易错 · </b>' + b.v + '</div>';
      case 'note': return '<div class="blk blk-note"><b>提示 · </b>' + b.v + '</div>';
      case 'table': return '<div class="tbl-wrap"><table class="kb"><thead><tr>' +
        b.head.map(h => '<th>' + h + '</th>').join('') + '</tr></thead><tbody>' +
        b.rows.map(r => '<tr>' + r.map(c => '<td>' + c + '</td>').join('') + '</tr>').join('') +
        '</tbody></table></div>';
      default: return '';
    }
  }

  const plainText = tp => {
    const parts = [tp.title, tp.tagline || '', (tp.subs || []).join(' '), tp.exam || ''];
    (tp.blocks || []).forEach(b => {
      const push = v => { if (v) parts.push(String(v).replace(/<[^>]+>/g, ' ')); };
      if (Array.isArray(b.v)) b.v.forEach(push); else push(b.v);
      if (b.head) push(b.head.join(' '));
      if (b.rows) b.rows.forEach(r => push(r.join(' ')));
    });
    return parts.join(' ').toLowerCase();
  };

  const caretSVG = '<span class="caret"><svg viewBox="0 0 10 10" aria-hidden="true">' +
    '<path d="M3.4 1.6 L7 5 L3.4 8.4" fill="none" stroke="currentColor" stroke-width="1.5" ' +
    'stroke-linecap="round" stroke-linejoin="round"/></svg></span>';

  /* 一次性构建整棵树，之后只切 class —— 只有这样高度过渡才连贯 */
  function buildTree() {
    const host = byId('tree');
    const frag = document.createDocumentFragment();

    KB.forEach((ch, ci) => {
      const node = document.createElement('div');
      node.className = 'node ch-node';
      node.dataset.ch = ch.id;

      const row = document.createElement('div');
      row.className = 'node-row ch-row';
      row.dataset.toggle = ch.id;
      row.dataset.chDetail = ch.id;
      row.setAttribute('role', 'button');
      row.setAttribute('tabindex', '0');
      row.setAttribute('aria-expanded', 'false');
      row.innerHTML =
        '<span class="num">' + String(ci + 1).padStart(2, '0') + '</span>' +
        '<span class="label">' + esc(ch.title.replace(/^第\d+章\s*/, '')) + '</span>' +
        '<span class="node-ch">' + ch.topics.length + '</span>' + caretSVG;

      const panel = document.createElement('div');
      panel.className = 'node-children';
      panel.dataset.panel = ch.id;
      const inner = document.createElement('div');
      inner.className = 'nc-inner';

      ch.topics.forEach(tp => {
        const tNode = document.createElement('div');
        tNode.className = 'node tp-node';
        tNode.dataset.topicNode = tp.id;

        const tRow = document.createElement('div');
        tRow.className = 'node-row tp-row';
        tRow.dataset.topic = tp.id;
        tRow.dataset.toggleTp = tp.id;
        tRow.setAttribute('role', 'button');
        tRow.setAttribute('tabindex', '0');
        tRow.setAttribute('aria-expanded', 'false');
        tRow.innerHTML =
          '<span class="dot"></span>' +
          '<span class="label">' + esc(tp.title) + '</span>' +
          ((tp.subs || []).length ? caretSVG : '<span class="caret is-leaf"></span>');

        const tPanel = document.createElement('div');
        tPanel.className = 'node-children';
        tPanel.dataset.panel = tp.id;
        const tInner = document.createElement('div');
        tInner.className = 'nc-inner';
        (tp.subs || []).forEach(s => {
          const leaf = document.createElement('div');
          leaf.className = 'node leaf-node';
          leaf.innerHTML = '<div class="node-row leaf-row" data-topic="' + tp.id + '">' +
            '<span class="tick"></span><span class="label">' + esc(s) + '</span></div>';
          tInner.appendChild(leaf);
        });
        tPanel.appendChild(tInner);

        tNode.appendChild(tRow);
        if ((tp.subs || []).length) tNode.appendChild(tPanel);
        inner.appendChild(tNode);
      });

      panel.appendChild(inner);
      node.appendChild(row);
      node.appendChild(panel);
      frag.appendChild(node);
    });

    host.innerHTML = '';
    host.appendChild(frag);
  }

  const panelOf = key => document.querySelector('.node-children[data-panel="' + key + '"]');

  const isOpen = key => {
    const p = panelOf(key);
    return !!(p && p.classList.contains('open'));
  };

  function setOpen(key, open) {
    const p = panelOf(key);
    if (!p) return;
    p.classList.toggle('open', open);
    const row = document.querySelector('[data-toggle="' + key + '"], [data-toggle-tp="' + key + '"]');
    if (row) {
      row.classList.toggle('open', open);
      row.setAttribute('aria-expanded', open ? 'true' : 'false');
    }
  }

  /* 知识点手风琴：展开某一节时，自动收起其它知识点的小点详情（章节点保持不动） */
  const topicIds = (() => {
    const set = new Set();
    KB.forEach(ch => ch.topics.forEach(t => set.add(t.id)));
    return set;
  })();

  function otherTopicsOpen(keepId) {
    for (const id of topicIds) if (id !== keepId && isOpen(id)) return true;
    return false;
  }

  function closeOtherTopics(keepId) {
    topicIds.forEach(id => {
      if (id !== keepId && isOpen(id)) setOpen(id, false);
    });
  }

  function setActive(id) {
    document.querySelectorAll('.node-row.is-active').forEach(r => r.classList.remove('is-active'));
    document.querySelectorAll('.node.is-current').forEach(n => n.classList.remove('is-current'));
    if (!id) return;
    document.querySelectorAll('.node-row[data-topic="' + id + '"]').forEach(r => {
      if (!r.classList.contains('leaf-row')) r.classList.add('is-active');
    });
    const node = document.querySelector('[data-topic-node="' + id + '"]');
    if (node) node.classList.add('is-current');
  }

  function flash(node) {
    if (!node) return;
    node.classList.remove('flash');
    void node.offsetWidth;
    node.classList.add('flash');
  }

  function findTopic(id) {
    for (const ch of KB) for (const tp of ch.topics) if (tp.id === id) return tp;
    return null;
  }

  const tpTitle = id => (findTopic(id) || {}).title || '';

  function renderDetail(id) {
    const box = byId('detail');
    const ch = KB.find(c => c.id === id);
    let html;
    if (ch) {
      html =
        '<div class="crumb">' + esc(ch.title) + '</div>' +
        '<h2>' + esc(ch.title) + '</h2>' +
        '<p class="tagline">' + esc(ch.lead || '') + '</p>' +
        '<div class="blk blk-note">本章共 ' + ch.topics.length + ' 个知识点，展开左侧节点可逐条查看。</div>' +
        '<div class="ch-grid">' + ch.topics.map((tp, i) =>
          '<button class="ch-card" data-topic="' + tp.id + '">' +
          '<span class="cc-idx">' + String(i + 1).padStart(2, '0') + '</span>' +
          '<span class="cc-title">' + esc(tp.title) + '</span>' +
          '<span class="cc-sub">' + esc(tp.tagline || '') + '</span></button>').join('') + '</div>';
    } else {
      const tp = findTopic(id);
      if (!tp) { box.innerHTML = '<p class="empty">请在左侧选择知识点</p>'; return; }
      const chOf = KB.find(c => c.topics.some(t => t.id === id));
      html =
        '<div class="crumb">' + esc(chOf.title) + ' · 知识点</div>' +
        '<h2>' + esc(tp.title) + '</h2>' +
        '<p class="tagline">' + esc(tp.tagline || '') + '</p>' +
        (tp.blocks || []).map(blockHTML).join('') +
        (tp.exam ? '<div class="kb-exam"><b>考点</b><span>' + tp.exam + '</span></div>' : '') +
        '<div class="detail-actions"><button class="btn ghost" id="drillBtn">练这一节的题</button></div>';
    }

    box.innerHTML = html;
    box.classList.remove('swap');
    void box.offsetWidth;
    box.classList.add('swap');

    const drill = byId('drillBtn');
    if (drill) drill.onclick = () => {
      const pool = QUIZ.filter(q => (q.kp || []).includes(id));
      if (!pool.length) return toast('这一节暂无配套练习题');
      startRound(pool[0].type, pool, false, '本节专练 · ' + tpTitle(id));
    };
  }

  function openTopic(id, scroll, noForce) {
    const ch = KB.find(c => c.topics.some(t => t.id === id));
    if (ch) setOpen(ch.id, true);
    closeOtherTopics(id);
    if (!noForce) setOpen(id, true);
    const opened = isOpen(id);
    state.active = id;
    setActive(id);
    renderDetail(id);
    if (scroll) byId('detail').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    const row = document.querySelector('.node-row.is-active');
    if (row) row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    if (opened) setTimeout(() => flash(document.querySelector('[data-topic-node="' + id + '"]')), 40);
  }

  /* 搜索：命中则重建（带渐入），清空则恢复原树的展开状态 */
  let searchSnapshot = null;

  function applySearch(q) {
    q = (q || '').trim().toLowerCase();
    if (!q) {
      if (!searchSnapshot) return;
      buildTree();
      /* 章节点按原样恢复；知识点面板遵循手风琴规则，只保留当前这一节 */
      Object.keys(searchSnapshot).forEach(k => {
        if (!topicIds.has(k)) setOpen(k, searchSnapshot[k]);
      });
      searchSnapshot = null;
      if (state.active) {
        const ch = KB.find(c => c.topics.some(t => t.id === state.active));
        if (ch) setOpen(ch.id, true);
        setOpen(state.active, true);
        setActive(state.active);
      }
      return;
    }
    if (!searchSnapshot) {
      searchSnapshot = {};
      document.querySelectorAll('.node-children[data-panel]').forEach(p => {
        searchSnapshot[p.dataset.panel] = p.classList.contains('open');
      });
    }
    const host = byId('tree');
    const frag = document.createDocumentFragment();
    let hits = 0;
    KB.forEach((ch, ci) => {
      const matched = ch.topics.filter(tp => plainText(tp).includes(q));
      if (!matched.length) return;
      hits += matched.length;
      const node = document.createElement('div');
      node.className = 'node ch-node';
      node.innerHTML =
        '<div class="node-row ch-row open" role="button" tabindex="0" data-toggle="' + ch.id + '" data-ch-detail="' + ch.id + '">' +
        '<span class="num">' + String(ci + 1).padStart(2, '0') + '</span>' +
        '<span class="label">' + esc(ch.title.replace(/^第\d+章\s*/, '')) + '</span>' +
        '<span class="node-ch">' + matched.length + '</span></div>' +
        '<div class="node-children open" data-panel="' + ch.id + '"><div class="nc-inner">' +
        matched.map(tp =>
          '<div class="node tp-node"><div class="node-row tp-row" data-topic="' + tp.id + '">' +
          '<span class="dot"></span><span class="label">' + esc(tp.title) + '</span></div></div>'
        ).join('') + '</div></div>';
      frag.appendChild(node);
    });
    host.innerHTML = '';
    if (!hits) {
      host.innerHTML = '<div class="tree-empty">没有匹配“' + esc(q) + '”的知识点</div>';
      return;
    }
    host.appendChild(frag);
    host.classList.remove('fade-in');
    void host.offsetWidth;
    host.classList.add('fade-in');
    if (state.active) setActive(state.active);
  }

  function bindTree() {
    byId('tree').addEventListener('click', e => {
      const leaf = e.target.closest('.leaf-row');
      if (leaf) { openTopic(leaf.dataset.topic, false); return; }

      const tpRow = e.target.closest('.tp-row');
      if (tpRow) {
        const id = tpRow.dataset.topic;
        /* 手风琴：只有它一个开着时再点才收起；否则展开它并收起其余知识点 */
        if (isOpen(id) && !otherTopicsOpen(id)) setOpen(id, false);
        else { setOpen(id, true); closeOtherTopics(id); }
        openTopic(id, false, true);
        return;
      }

      const chRow = e.target.closest('.ch-row');
      if (chRow) {
        const id = chRow.dataset.toggle;
        setOpen(id, !isOpen(id));
        if (chRow.dataset.chDetail) {
          state.active = id;
          document.querySelectorAll('.node-row.is-active').forEach(r => r.classList.remove('is-active'));
          chRow.classList.add('is-active');
          renderDetail(id);
        }
      }
    });

    byId('tree').addEventListener('keydown', e => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const row = e.target.closest('.node-row');
      if (!row) return;
      e.preventDefault();
      row.click();
    });

    byId('detail').addEventListener('click', e => {
      const t = e.target.closest('[data-topic]');
      if (t) openTopic(t.dataset.topic, false);
    });

    let timer = null;
    byId('treeSearch').addEventListener('input', e => {
      clearTimeout(timer);
      const v = e.target.value;
      timer = setTimeout(() => applySearch(v), 130);
    });

    byId('expandAll').onclick = () => {
      document.querySelectorAll('.node-children').forEach(p => p.classList.add('open'));
      document.querySelectorAll('.node-row').forEach(r => r.classList.add('open'));
    };
    byId('collapseAll').onclick = () => {
      document.querySelectorAll('.node-children').forEach(p => p.classList.remove('open'));
      document.querySelectorAll('.node-row').forEach(r => r.classList.remove('open'));
    };
  }

  /* ============================================================
     二、刷题
     ============================================================ */
  const PREFIX = { A: 'A 卷', B: 'B 卷', K: '课件' };
  const TYPE_NAME = { choice: '选择题', fill: '填空题', calc: '计算题', demo: '课件例题' };
  /* 题源标签：试卷用“A 卷 · 第 1 题”，课件用“课件 · 第2章 例1” */
  const srcLabel = q => (PREFIX[q.paper] || '') + ' · ' + (q.src || ('第 ' + q.no + ' 题'));

  const poolOf = mod => QUIZ.filter(q => q.type === mod);

  function startRound(mod, pool, isWrongPractice, label) {
    const source = pool || poolOf(mod);
    const items = orderItems(source);
    if (!items.length) return toast('该模块暂无题目');
    state.mod = mod;
    state.round = {
      mod, items, pool: source, idx: 0, answered: false, correct: 0, wrong: 0,
      isWrongPractice: !!isWrongPractice, label: label || '',
      review: state.mode === 'review',
      input: '', picked: null, isCorrect: null, showAns: false, orders: {}, res: {}
    };
    document.querySelectorAll('.mod').forEach(b => b.classList.toggle('is-active', b.dataset.mod === mod));
    setView('quiz');
    renderQuestion(true);
  }

  function paintMeta() {
    const r = state.round;
    if (!r) return;
    if (r.review) {
      const pos = Math.min(r.idx + 1, r.items.length);
      byId('quizMeta').innerHTML =
        '<div><b>' + pos + '/' + r.items.length + '</b>过题</div>' +
        '<div class="meta-hint">答案已展开 · 空格回看 · 不计入统计</div>';
      byId('progressBar').style.width = pos / r.items.length * 100 + '%';
      return;
    }
    byId('quizMeta').innerHTML =
      '<div><b>' + Math.min(r.idx + 1, r.items.length) + '/' + r.items.length + '</b>' + (r.label || TYPE_NAME[r.mod]) + '</div>' +
      '<div><b style="color:var(--ok)">' + r.correct + '</b>答对</div>' +
      '<div><b style="color:var(--bad)">' + r.wrong + '</b>答错</div>';
    byId('progressBar').style.width =
      (r.idx + (r.answered ? 1 : 0)) / r.items.length * 100 + '%';
  }

  function renderQuestion(anim) {
    const r = state.round;
    const card = byId('quizCard');
    if (!r) return;
    if (r.idx >= r.items.length) return renderSummary();
    if (r.idx < 0) r.idx = 0;

    const q = r.items[r.idx];
    const reveal = !!r.review;

    const tags = '<div class="q-tags">' +
      '<span class="chip paper">' + srcLabel(q) + '</span>' +
      '<span class="chip type">' + TYPE_NAME[q.type] + '</span>' +
      (reveal ? '<span class="chip mode-rev">答案已展开</span>' : '') +
      (q.kp || []).slice(0, 2).map(k => '<span class="chip">' + esc(topicTitle(k)) + '</span>').join('') +
      '</div>';

    const stem = '<h3 class="q-stem">' + (q.type === 'fill'
      ? esc(q.q).replace(/_{2,}/g, '<span class="blank"></span>')
      : esc(q.q)) + '</h3>';

    let body = '';
    if (q.type === 'choice') {
      if (!r.orders[q.id]) r.orders[q.id] = makeOrder(q);
      const order = r.orders[q.id];
      body = '<div class="opts">' + order.map((orig, di) => {
        let cls = 'opt';
        const shown = reveal || r.answered;                 // 是否已标出答案
        if (shown && orig === q.ans) cls += ' correct';
        else if (!reveal && r.answered && di === r.picked) cls += ' wrong';
        const mark = (shown && orig === q.ans) ? '<span class="tag-ok">答案</span>' : '';
        return '<button class="' + cls + '" data-i="' + di + '"' + (shown ? ' disabled' : '') + '>' +
          '<span class="key">' + 'ABCD'[di] + '</span><span>' + esc(q.opts[orig]) + '</span>' + mark + '</button>';
      }).join('') + '</div>';
    } else if (q.type === 'fill') {
      body = reveal
        ? answerCard('答案', '<b>' + esc(ansMain(q)) + '</b>' + aliasHTML(q))
        : '<div class="fillrow">' +
          '<input id="fillInput" type="text" placeholder="输入答案后回车或点提交" ' +
          'autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" ' +
          'value="' + esc(r.answered ? (r.input || '') : '') + '"' + (r.answered ? ' disabled' : '') + '>' +
          (r.answered ? '' : '<button class="btn primary" id="fillSubmit">提交</button>') +
          '</div><p class="hintline">大小写、空格、全半角不影响判定；同义写法按题库中已收录的为准。</p>';
    } else {
      body = (reveal || r.showAns)
        ? '<div class="calc-answer">' + esc(q.ans) + '</div>' +
          (reveal || r.answered ? '' :
            '<div class="selfcheck">' +
            '<button class="btn" data-self="1">我写对了</button>' +
            '<button class="btn ghost" data-self="0">我写错了</button></div>')
        : '<div class="fillrow"><button class="btn primary" id="showAnsBtn">显示参考答案</button></div>' +
          '<p class="hintline">计算题请先在纸上完成过程，再对照答案自评。</p>';
    }

    card.classList.toggle('is-review', reveal);
    card.innerHTML = tags + stem + body +
      (reveal ? reviewHTML(q) : (r.answered ? feedbackHTML(q) : ''));
    document.querySelectorAll('.mod').forEach(b => b.classList.toggle('is-active', b.dataset.mod === q.type));
    if (anim) {
      card.classList.remove('swap');
      void card.offsetWidth;
      card.classList.add('swap');
    }

    if (!reveal && !r.answered) {
      if (q.type === 'choice') {
        card.querySelectorAll('.opt').forEach(b => b.onclick = () => answerChoice(+b.dataset.i));
      } else if (q.type === 'fill') {
        const inp = byId('fillInput');
        inp.focus();
        inp.onkeydown = e => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            answerFill();
          }
        };
        byId('fillSubmit').onclick = answerFill;
      } else {
        const showBtn = byId('showAnsBtn');
        if (showBtn) showBtn.onclick = () => { r.showAns = true; renderQuestion(true); };
        card.querySelectorAll('[data-self]').forEach(b => b.onclick = () => answerCalc(b.dataset.self === '1'));
      }
    }

    const prev = byId('prevBtn');
    if (prev) {
      prev.hidden = false;
      prev.disabled = r.idx === 0;
      prev.innerHTML = '上一题 <kbd>Space</kbd>';
      prev.onclick = prevQuestion;
    }
    byId('nextBtn').disabled = reveal ? false : !r.answered;
    byId('nextBtn').innerHTML = (r.idx + 1 >= r.items.length
      ? (reveal ? '过完了' : '看结果') : '下一题') + ' <kbd>Enter</kbd>';
    paintMeta();
  }

  const ansList = q => [].concat(q.ans || [], q.accept || [])
    .filter((v, i, a) => v && a.indexOf(v) === i);
  const ansMain = q => ansList(q)[0] || '';
  const ansAlias = q => {
    const seen = new Set([norm(ansMain(q))]);
    const out = [];
    for (const v of ansList(q).slice(1)) {
      const k = norm(v);
      if (!k || seen.has(k)) continue;
      seen.add(k); out.push(v);
      if (out.length >= 3) break;
    }
    return out;
  };
  const aliasHTML = q => {
    const a = ansAlias(q);
    return a.length ? '<span class="ra-alt">也可答：' + esc(a.join('、')) + '</span>' : '';
  };

  const answerCard = (label, val) =>
    '<div class="rev-ans"><span class="ra-label">' + label + '</span>' +
    '<span class="ra-val">' + val + '</span></div>';

  function reviewHTML(q) {
    return '<div class="feedback review">' +
      (q.exp ? '<p class="fb-exp">' + q.exp + '</p>' : '') +
      '<div class="fb-kp"><em>知识点</em>' + (q.kp || []).map(k =>
        '<span class="kp-chip" data-kp="' + k + '">' + esc(topicTitle(k)) + '</span>').join('') + '</div>' +
      '</div>';
  }

  function feedbackHTML(q) {
    const r = state.round;
    const ok = r.isCorrect;
    let ans = '';
    if (q.type === 'choice') {
      const order = r.orders[q.id] || q.opts.map((_, k) => k);
      ans = '<b>' + 'ABCD'[order.indexOf(q.ans)] + '</b>　' + esc(q.opts[q.ans]);
    }
    else if (q.type === 'fill') {
      ans = '<b>' + esc(ansMain(q)) + '</b>' +
        (ansAlias(q).length ? '<span class="ra-alt">也可答：' + esc(ansAlias(q).join('、')) + '</span>' : '');
    }
    else ans = '见上方参考答案';

    return '<div class="feedback">' +
      '<div class="fb-head ' + (ok ? 'ok' : 'bad') + '">' +
        '<span class="fb-mark">' + (ok ? '✓' : '✕') + '</span>' +
        (ok ? '答对了' : '答错了') +
        (r.isWrongPractice && ok ? '<span class="fb-tip">已从错题本移出</span>' : '') +
      '</div>' +
      '<p class="fb-ans">正确答案：' + ans + '</p>' +
      '<p class="fb-exp">' + (q.exp || '') + '</p>' +
      '<div class="fb-kp"><em>知识点</em>' + (q.kp || []).map(k =>
        '<span class="kp-chip" data-kp="' + k + '">' + esc(topicTitle(k)) + '</span>').join('') + '</div>' +
      '</div>';
  }

  /* 记住每道题的作答与展开状态：过题翻页后再切回答题，原有对错不会丢 */
  function saveAnswerState() {
    const r = state.round;
    const q = r && r.items[r.idx];
    if (!q) return;
    if (!r.answered && !r.showAns) return;
    r.res[q.id] = Object.assign(r.res[q.id] || {}, {
      answered: r.answered, picked: r.picked, input: r.input,
      isCorrect: r.isCorrect, showAns: r.showAns
    });
  }

  function loadAnswerState() {
    const r = state.round;
    const q = r && r.items[r.idx];
    const s = (q && r.res[q.id]) || null;
    r.answered = !!(s && s.answered);
    r.picked = s ? s.picked : null;
    r.input = s ? (s.input || '') : '';
    r.isCorrect = s ? s.isCorrect : null;
    r.showAns = s ? !!s.showAns : false;
  }

  function recordResult(q, ok) {
    const r = state.round;
    r.answered = true;
    r.isCorrect = ok;
    if (ok) r.correct++; else r.wrong++;
    saved.stats.total++;
    if (ok) saved.stats.correct++;
    if (!ok) {
      const w = saved.wrong[q.id] || { n: 0 };
      w.n++; w.ts = Date.now();
      saved.wrong[q.id] = w;
    } else if (saved.wrong[q.id]) {
      delete saved.wrong[q.id];
    }
    r.res[q.id] = {
      answered: true, picked: r.picked, input: r.input,
      isCorrect: ok, showAns: r.showAns
    };
    persist(); paintStats();
    renderQuestion(true);
  }

  function answerChoice(i) {
    const r = state.round;
    if (r.answered) return;
    const q = r.items[r.idx];
    const order = r.orders[q.id] || q.opts.map((_, k) => k);
    r.picked = i;
    recordResult(q, order[i] === q.ans);
  }

  function answerFill() {
    const r = state.round;
    if (r.answered) return;
    const val = byId('fillInput').value.trim();
    if (!val) return toast('先输入答案再提交');
    r.input = val;
    recordResult(r.items[r.idx], judgeFill(val, r.items[r.idx]));
  }

  function answerCalc(ok) {
    const r = state.round;
    if (r.answered) return;
    recordResult(r.items[r.idx], ok);
  }

  function renderSummary() {
    const r = state.round;
    const total = r.items.length;
    const rate = total ? Math.round(r.correct / total * 100) : 0;
    const card = byId('quizCard');
    if (r.review) {
      card.innerHTML =
        '<div class="summary">' +
        '<div class="s-kicker">过题结束</div>' +
        '<h2>已过完 ' + total + ' 题</h2>' +
        '<p>答案都看过一遍了？切回答题模式自测，或者去错题本重点突破。</p>' +
        '<div class="s-actions"><button class="btn primary" id="againBtn">再过一轮</button>' +
        '<button class="btn ghost" id="toAnswerBtn">切到答题</button></div></div>';
      card.classList.remove('swap');
      void card.offsetWidth;
      card.classList.add('swap');
      byId('nextBtn').disabled = true;
      byId('nextBtn').textContent = '已过完';
      byId('prevBtn').hidden = true;
      byId('progressBar').style.width = '100%';
      paintMeta();
      byId('againBtn').onclick = () => startRound(r.mod, r.pool, r.isWrongPractice, r.label);
      byId('toAnswerBtn').onclick = () => setMode('answer');
      return;
    }
    card.innerHTML =
      '<div class="summary">' +
      '<div class="s-kicker">本轮结束</div>' +
      '<h2>' + r.correct + ' / ' + total + '　正确率 ' + rate + '%</h2>' +
      '<p>' + (rate >= 90 ? '这一块基本稳了，去看看别的模块。'
        : rate >= 70 ? '概念还有零星漏洞，建议把错题再过一遍。'
        : '回到知识树把对应章节重新过一遍，效果更明显。') + '</p>' +
      '<div class="s-actions"><button class="btn primary" id="againBtn">再练一轮</button>' +
      '<button class="btn ghost" id="goWrongBtn">去错题本</button></div></div>';
    card.classList.remove('swap');
    void card.offsetWidth;
    card.classList.add('swap');
    byId('nextBtn').disabled = true;
    byId('nextBtn').textContent = '本轮已完成';
    byId('prevBtn').hidden = true;
    byId('progressBar').style.width = '100%';
    paintMeta();
    byId('againBtn').onclick = () => {
      if (r.isWrongPractice) {
        const pool = wrongItems().map(x => x.item);
        return pool.length ? startRound(pool[0].type, pool, true, '错题专练') : setView('wrong');
      }
      startRound(r.mod, r.pool, false, r.label);
    };
    byId('goWrongBtn').onclick = () => setView('wrong');
  }

  function nextQuestion() {
    const r = state.round;
    if (!r) return;
    if (!r.review && !r.answered) return;
    saveAnswerState();
    r.idx++;
    loadAnswerState();
    renderQuestion(true);
  }

  function prevQuestion() {
    const r = state.round;
    if (!r || r.idx === 0) return;
    saveAnswerState();
    r.idx--;
    loadAnswerState();
    renderQuestion(true);
  }

  /* 答题 / 过题 切换：保留当前题号与题池，只换呈现方式 */
  function setMode(m) {
    state.mode = m === 'review' ? 'review' : 'answer';
    saved.mode = state.mode;
    persist();
    paintMode();
    const r = state.round;
    if (!r) return startRound(state.mod);
    if (r.idx >= r.items.length) return startRound(r.mod, r.pool, r.isWrongPractice, r.label);
    r.review = state.mode === 'review';
    renderQuestion(true);
  }

  function bindQuiz() {
    document.querySelectorAll('.mod').forEach(b => {
      b.onclick = () => startRound(b.dataset.mod);
    });
    byId('nextBtn').onclick = nextQuestion;
    byId('restartBtn').onclick = () => {
      const r = state.round;
      if (r && r.isWrongPractice) {
        const pool = wrongItems().map(x => x.item);
        return pool.length ? startRound(pool[0].type, pool, true, '错题专练') : startRound(state.mod);
      }
      if (r && r.pool) return startRound(r.mod, r.pool, false, r.label);
      startRound(state.mod);
    };

    document.querySelectorAll('#modeToggle .mt').forEach(b => {
      b.onclick = () => setMode(b.dataset.mode);
    });

    document.querySelectorAll('#orderToggle .ot').forEach(b => {
      b.onclick = () => {
        state.order = b.dataset.order;
        saved.order = state.order;
        persist();
        paintOrder();
        const r = state.round;
        if (r && r.pool) startRound(r.mod, r.pool, r.isWrongPractice, r.label);
        else startRound(state.mod);
      };
    });
    document.addEventListener('click', e => {
      const kp = e.target.closest('[data-kp]');
      if (kp) { setView('tree'); openTopic(kp.dataset.kp, true); }
    });
    document.addEventListener('keydown', e => {
      if (state.view !== 'quiz' || !state.round) return;
      if (e.target && e.target.tagName === 'INPUT') return;
      const r = state.round;
      const isSpace = e.key === ' ' || e.code === 'Space';
      if (isSpace) e.preventDefault();     // 刷题页里空格不滚页、不激活当前焦点按钮
      if (!r || r.idx >= r.items.length) return;
      if (e.key === 'Enter' || e.key === 'ArrowRight') {
        if (r.review || r.answered) { e.preventDefault(); nextQuestion(); }
        return;
      }
      if (e.key === 'ArrowLeft' || isSpace) {
        prevQuestion();
        return;
      }
      if (r.review || r.answered || r.items[r.idx].type !== 'choice') return;
      const k = e.key.toUpperCase();
      const idx = 'ABCD'.indexOf(k);
      if (idx > -1 && idx < r.items[r.idx].opts.length) answerChoice(idx);
      else if (/^[1-4]$/.test(k)) {
        const i = +k - 1;
        if (i < r.items[r.idx].opts.length) answerChoice(i);
      }
    });
  }

  /* ============================================================
     三、错题本
     ============================================================ */
  function wrongItems() {
    return Object.keys(saved.wrong)
      .map(id => ({ item: QUIZ.find(q => q.id === id), rec: saved.wrong[id] }))
      .filter(x => x.item)
      .sort((a, b) => b.rec.ts - a.rec.ts);
  }

  function paintWrong() {
    const list = wrongItems();
    const c = { choice: 0, fill: 0, calc: 0, demo: 0 };
    list.forEach(x => c[x.item.type]++);
    byId('wrongSummary').textContent = list.length
      ? '共 ' + list.length + ' 题 · 选择 ' + c.choice + ' · 填空 ' + c.fill + ' · 计算 ' + c.calc +
        (c.demo ? ' · 课件 ' + c.demo : '') + '（答对一次即移出）'
      : '还没有错题，去刷题页练几组吧';
    byId('practiceWrong').disabled = !list.length;

    if (!list.length) {
      byId('wrongList').innerHTML = '<div class="empty"><b>错题本是空的</b>刷题时答错的题会自动收进来</div>';
      return;
    }
    byId('wrongList').innerHTML = list.map(x => {
      const q = x.item;
      const stem = q.q.length > 78 ? q.q.slice(0, 78) + '…' : q.q;
      return '<div class="wrong-item">' +
        '<div class="wi-main">' +
          '<div class="wi-q">' + esc(stem) + '</div>' +
          '<div class="wi-meta">' +
            '<span class="chip paper">' + srcLabel(q) + '</span>' +
            '<span class="chip type">' + TYPE_NAME[q.type] + '</span>' +
            (q.kp || []).map(k => '<span class="kp-chip" data-kp="' + k + '">' + esc(topicTitle(k)) + '</span>').join('') +
            '<span class="wi-count">错 ' + x.rec.n + ' 次</span>' +
          '</div>' +
        '</div>' +
        '<button class="wi-del" data-del="' + q.id + '">移除</button>' +
      '</div>';
    }).join('');

    byId('wrongList').querySelectorAll('[data-del]').forEach(b => {
      b.onclick = () => {
        delete saved.wrong[b.dataset.del];
        persist(); paintStats(); paintWrong(); toast('已移出错题本');
      };
    });
  }

  function bindWrong() {
    byId('practiceWrong').onclick = () => {
      const pool = wrongItems().map(x => x.item);
      if (!pool.length) return toast('错题本是空的');
      startRound(pool[0].type, pool, true, '错题专练');
    };
    byId('clearWrong').onclick = () => {
      if (!Object.keys(saved.wrong).length) return toast('错题本已经空了');
      if (!confirm('确定清空错题本？此操作不可撤销。')) return;
      saved.wrong = {}; persist(); paintStats(); paintWrong(); toast('错题本已清空');
    };
  }

  function paintMode() {
    document.querySelectorAll('#modeToggle .mt').forEach(b =>
      b.classList.toggle('is-active', b.dataset.mode === state.mode));
  }

  function paintOrder() {
    document.querySelectorAll('#orderToggle .ot').forEach(b =>
      b.classList.toggle('is-active', b.dataset.order === state.order));
  }

  /* ---------------- 启动 ---------------- */
  function boot() {
    document.querySelectorAll('.tab').forEach(t => t.onclick = () => setView(t.dataset.view));
    byId('cnt-choice').textContent = QUIZ.filter(q => q.type === 'choice').length;
    byId('cnt-fill').textContent = QUIZ.filter(q => q.type === 'fill').length;
    byId('cnt-calc').textContent = QUIZ.filter(q => q.type === 'calc').length;
    byId('cnt-demo').textContent = QUIZ.filter(q => q.type === 'demo').length;
    bindTree(); bindQuiz(); bindWrong();
    paintMode();
    paintOrder();
    buildTree();
    // 首屏只展开第一章，其余折叠
    KB.forEach((ch, i) => setOpen(ch.id, i === 0));
    if (KB[0] && KB[0].topics[0]) {
      state.active = KB[0].topics[0].id;
      setOpen(state.active, false);
      setActive(state.active);
    }
    renderDetail(KB[0].id);
    paintStats();
    paintWrong();
    paintMeta();
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
