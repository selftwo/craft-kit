/* @craft-kit/primitives — Split Read/Write Editorial Studio (Quote Pinning, Red/Blue/Amber Marks, Surgical Popover, Word Diff) */

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getStorage(customStorage) {
  if (customStorage) return customStorage;
  try {
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // Fall back to ephemeral in-memory map.
  }
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
  };
}

function matchCase(source, replacement) {
  if (!replacement) return '';
  if (!source) return replacement;
  if (source === source.toUpperCase() && source !== source.toLowerCase()) {
    return replacement.toUpperCase();
  }
  if (source[0] === source[0].toUpperCase() && source[0] !== source[0].toLowerCase()) {
    return replacement[0].toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

export const EDITORIAL_RULES = Object.freeze([
  { tone: 'red', category: 'Jargon', pattern: /\bleverage\b/gi, suggestion: 'use', reason: 'Prefer plain verbs over corporate jargon.' },
  { tone: 'red', category: 'Jargon', pattern: /\butilize\b/gi, suggestion: 'use', reason: 'Replace inflated diction with direct language.' },
  { tone: 'red', category: 'Wordiness', pattern: /\bin order to\b/gi, suggestion: 'to', reason: 'Tighten connective phrases.' },
  { tone: 'red', category: 'Hedge', pattern: /\b(?:basically|actually|arguably|kind of|sort of|really|very)\b/gi, suggestion: '', reason: 'Cut qualifier hedges that dilute the claim.' },
  { tone: 'red', category: 'Vague', pattern: /\b(?:a number of|various|synergy|synergies)\b/gi, suggestion: 'specific', reason: 'Name the concrete count or mechanism.' },
  { tone: 'blue', category: 'Evidence', pattern: /(?:[$€£]\d+(?:[.,]\d+)?[KMBkmb]?|\b\d+(?:\.\d+)?(?:\s?%|\s?(?:ms|px|KB|MB|ch|x|days?|weeks?|hours?)\b)|\bQ[1-4]\s?20\d{2}\b|\[\d+\])/g, suggestion: null, reason: 'Quantitative claim or citation — verify against primary source.' },
  { tone: 'amber', category: 'Decision', pattern: /\b(?:must|shall|recommend|approve|deadline|owner|blocked|trade-off|risk|TBD|TODO)\b/gi, suggestion: null, reason: 'Actionable commitment or open decision — confirm owner and date.' },
]);

export function highlightMarks(text, rules = EDITORIAL_RULES) {
  const src = String(text ?? '');
  if (!src) return [];
  const candidates = [];

  for (let r = 0; r < rules.length; r += 1) {
    const rule = rules[r];
    if (!rule || !(rule.pattern instanceof RegExp)) continue;
    const flags = rule.pattern.flags.includes('g') ? rule.pattern.flags : `${rule.pattern.flags}g`;
    const rx = new RegExp(rule.pattern.source, flags);
    let m;
    while ((m = rx.exec(src)) !== null) {
      if (!m[0].length) {
        rx.lastIndex += 1;
        continue;
      }
      const start = m.index;
      const end = start + m[0].length;
      const suggestion = rule.suggestion === null
        ? null
        : rule.suggestion === ''
          ? ''
          : matchCase(m[0], rule.suggestion);
      candidates.push({
        start,
        end,
        length: end - start,
        tone: rule.tone || 'amber',
        match: m[0],
        category: rule.category || 'Note',
        suggestion,
        reason: rule.reason || '',
      });
    }
  }

  candidates.sort((a, b) => a.start - b.start || b.length - a.length);
  const resolved = [];
  let cursor = 0;
  for (const item of candidates) {
    if (item.start < cursor) continue;
    cursor = item.end;
    resolved.push({
      id: `${item.tone}:${item.start}:${item.end}:${item.match.toLowerCase()}`,
      tone: item.tone,
      start: item.start,
      end: item.end,
      match: item.match,
      category: item.category,
      suggestion: item.suggestion,
      reason: item.reason,
      status: 'open',
    });
  }
  return resolved;
}

export function applyMarkDecision(text, mark, decision) {
  const src = String(text ?? '');
  if (!mark || !['accept', 'reject', 'keep'].includes(decision)) {
    return { text: src, status: mark?.status || 'open' };
  }
  if (decision === 'reject') {
    return { text: src, status: 'rejected' };
  }
  if (decision === 'keep') {
    return { text: src, status: 'kept' };
  }
  if (mark.suggestion === null || mark.suggestion === undefined) {
    return { text: src, status: 'accepted' };
  }
  let before = src.slice(0, mark.start);
  let after = src.slice(mark.end);
  let replacement = mark.suggestion;
  if (replacement === '') {
    // Trim one adjacent space so removing a filler word leaves clean spacing
    if (before.endsWith(' ') && after.startsWith(' ')) {
      after = after.slice(1);
    } else if (!before && after.startsWith(' ')) {
      after = after.slice(1);
    } else if (before.endsWith(' ') && /^[.,;:!?]/.test(after)) {
      before = before.slice(0, -1);
    }
  }
  return { text: `${before}${replacement}${after}`, status: 'accepted' };
}

function tokenizeWords(text) {
  return String(text ?? '').match(/\S+|\s+/g) || [];
}

export function diffWords(beforeText, afterText) {
  const a = tokenizeWords(beforeText);
  const b = tokenizeWords(afterText);
  const n = a.length;
  const m = b.length;

  // Compact LCS DP over word+whitespace tokens
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const raw = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      raw.push({ type: 'equal', text: a[i] });
      i += 1;
      j += 1;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      raw.push({ type: 'del', text: a[i] });
      i += 1;
    } else {
      raw.push({ type: 'add', text: b[j] });
      j += 1;
    }
  }
  while (i < n) raw.push({ type: 'del', text: a[i++] });
  while (j < m) raw.push({ type: 'add', text: b[j++] });

  const ops = [];
  let added = 0;
  let removed = 0;
  let unchanged = 0;
  const isWord = (t) => /\S/.test(t);

  for (const op of raw) {
    if (isWord(op.text)) {
      if (op.type === 'add') added += 1;
      else if (op.type === 'del') removed += 1;
      else unchanged += 1;
    }
    const prev = ops[ops.length - 1];
    if (prev && prev.type === op.type) {
      prev.text += op.text;
    } else {
      ops.push({ ...op });
    }
  }

  return { ops, stats: { added, removed, unchanged } };
}

export function renderDiffHtml(ops = []) {
  return ops
    .map((op) => {
      const safe = escapeHtml(op.text);
      if (op.type === 'add') return `<ins class="ck-wdiff-add">${safe}</ins>`;
      if (op.type === 'del') return `<del class="ck-wdiff-del">${safe}</del>`;
      return safe;
    })
    .join('');
}

const WORD_PLURAL = new Intl.PluralRules('en');

export function formatWordCount(count) {
  const n = Number(count) || 0;
  return `${n} ${WORD_PLURAL.select(n) === 'one' ? 'word' : 'words'}`;
}

function countWords(text) {
  const clean = String(text ?? '').trim();
  return clean ? clean.split(/\s+/).length : 0;
}

export function createSplitStudio({
  container,
  source = { title: 'Source Brief', sections: [] },
  draft = '',
  rules = EDITORIAL_RULES,
  storage,
  storageKey = 'craft-kit:split-studio',
  onChange,
  onToast,
} = {}) {
  const store = getStorage(storage);
  const baselineDraft = String(draft ?? '');

  function loadPersisted() {
    try {
      const raw = store.getItem(storageKey);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  const saved = loadPersisted();
  let currentDraft = typeof saved?.draft === 'string' ? saved.draft : baselineDraft;
  let pinnedQuotes = Array.isArray(saved?.pinnedQuotes) ? saved.pinnedQuotes : [];
  let markDecisions = saved && typeof saved.markDecisions === 'object' && saved.markDecisions ? saved.markDecisions : {};
  let paneMode = ['split', 'read', 'write'].includes(saved?.paneMode) ? saved.paneMode : 'split';
  let lensMode = ['marks', 'diff'].includes(saved?.lensMode) ? saved.lensMode : 'marks';
  let activeMarkId = null;
  let popoverOriginX = 24;

  function persist() {
    try {
      store.setItem(storageKey, JSON.stringify({
        draft: currentDraft,
        pinnedQuotes,
        markDecisions,
        paneMode,
        lensMode,
      }));
    } catch {
      // Ignore storage quota errors.
    }
  }

  function notify() {
    if (typeof onChange === 'function') {
      onChange(getState());
    }
  }

  function toast(title, message, tone = 'info') {
    if (typeof onToast === 'function') {
      onToast({ title, message, tone });
    }
  }

  function getActiveMarks() {
    return highlightMarks(currentDraft, rules).map((m) => ({
      ...m,
      status: markDecisions[m.id] || 'open',
    }));
  }

  function getState() {
    const marks = getActiveMarks();
    const diff = diffWords(baselineDraft, currentDraft);
    return {
      paneMode,
      lensMode,
      draft: currentDraft,
      baselineDraft,
      pinnedQuotes: [...pinnedQuotes],
      marks,
      diff,
    };
  }

  function pinQuote({ id, sectionId = '', label = 'Quote', text }) {
    const clean = String(text ?? '').trim();
    if (!clean) return;
    if (pinnedQuotes.some((q) => q.text === clean)) {
      toast('Already pinned', 'That quote is already in your pin rail.', 'info');
      return;
    }
    pinnedQuotes = [
      ...pinnedQuotes,
      { id: id || `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, sectionId, label, text: clean },
    ];
    persist();
    notify();
    toast('Quote pinned', `Saved "${clean.slice(0, 48)}${clean.length > 48 ? '…' : ''}"`, 'pos');
    render();
  }

  function unpinQuote(quoteId) {
    pinnedQuotes = pinnedQuotes.filter((q) => q.id !== quoteId);
    persist();
    notify();
    render();
  }

  function setDraft(nextText) {
    currentDraft = String(nextText ?? '');
    activeMarkId = null;
    persist();
    notify();
    render();
  }

  function decideMark(markId, decision) {
    const marks = getActiveMarks();
    const mark = marks.find((m) => m.id === markId);
    if (!mark) return;
    const applied = applyMarkDecision(currentDraft, mark, decision);
    if (decision === 'accept' && applied.text !== currentDraft) {
      currentDraft = applied.text;
    } else {
      markDecisions = { ...markDecisions, [mark.id]: applied.status };
    }
    activeMarkId = null;
    persist();
    notify();
    toast(
      decision === 'accept' ? 'Suggestion accepted' : decision === 'keep' ? 'Kept intentionally' : 'Suggestion dismissed',
      decision === 'accept' && mark.suggestion !== null
        ? `"${mark.match}" -> "${mark.suggestion || '(removed)'}"`
        : mark.match,
      decision === 'accept' ? 'pos' : 'info',
    );
    render();
  }

  function setPaneMode(nextMode) {
    if (!['split', 'read', 'write'].includes(nextMode)) return;
    paneMode = nextMode;
    persist();
    render();
  }

  function buildHighlightedFragment(text, marks) {
    const frag = document.createDocumentFragment();
    let cursor = 0;
    for (const m of marks) {
      if (m.start > cursor) {
        frag.appendChild(document.createTextNode(text.slice(cursor, m.start)));
      }
      const el = document.createElement('mark');
      el.className = 'ck-ed-mark';
      el.setAttribute('data-tone', m.tone);
      el.setAttribute('data-status', m.status);
      el.setAttribute('data-mark-id', m.id);
      el.setAttribute('tabindex', '0');
      el.setAttribute('role', 'button');
      el.title = `${m.category}: ${m.reason}`;
      el.textContent = text.slice(m.start, m.end);
      const openMark = (e) => {
        e.stopPropagation();
        if (typeof el.getBoundingClientRect === 'function' && el.parentElement) {
          const markRect = el.getBoundingClientRect();
          const parentRect = el.parentElement.getBoundingClientRect();
          popoverOriginX = Math.max(12, Math.round(markRect.left - parentRect.left + markRect.width / 2));
        }
        activeMarkId = activeMarkId === m.id ? null : m.id;
        render();
      };
      el.addEventListener('click', openMark);
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openMark(e);
        }
      });
      frag.appendChild(el);
      cursor = m.end;
    }
    if (cursor < text.length) {
      frag.appendChild(document.createTextNode(text.slice(cursor)));
    }
    return frag;
  }

  function render() {
    if (!container || typeof document === 'undefined') return;
    const marks = getActiveMarks();
    const openMarks = marks.filter((m) => m.status === 'open');
    const counts = { red: 0, blue: 0, amber: 0 };
    for (const m of openMarks) counts[m.tone] = (counts[m.tone] || 0) + 1;
    const diff = diffWords(baselineDraft, currentDraft);
    const activeMark = marks.find((m) => m.id === activeMarkId) || null;

    container.innerHTML = '';
    const root = document.createElement('div');
    root.className = 'ck-studio';
    root.setAttribute('data-pane', paneMode);
    root.setAttribute('data-testid', 'split-studio');

    // Toolbar
    const bar = document.createElement('div');
    bar.className = 'ck-studio-bar';

    const paneSeg = document.createElement('div');
    paneSeg.className = 'ck-seg';
    paneSeg.setAttribute('role', 'group');
    paneSeg.setAttribute('aria-label', 'Workspace layout');
    const paneOpts = [
      { id: 'read', label: 'Read Only' },
      { id: 'split', label: 'Split Studio' },
      { id: 'write', label: 'Write Only' },
    ];
    paneSeg.setAttribute('data-seg-count', String(paneOpts.length));
    paneSeg.setAttribute('data-active-index', String(Math.max(0, paneOpts.findIndex((o) => o.id === paneMode))));
    const paneThumb = document.createElement('span');
    paneThumb.className = 'ck-seg-thumb';
    paneThumb.setAttribute('aria-hidden', 'true');
    paneSeg.appendChild(paneThumb);
    for (const opt of paneOpts) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ck-seg-btn';
      btn.setAttribute('data-pane-mode', opt.id);
      btn.setAttribute('aria-pressed', paneMode === opt.id ? 'true' : 'false');
      btn.textContent = opt.label;
      btn.addEventListener('click', () => setPaneMode(opt.id));
      paneSeg.appendChild(btn);
    }

    const stats = document.createElement('div');
    stats.className = 'ck-studio-stats tnum';
    stats.innerHTML =
      `<span class="ck-mark-pill" data-tone="red">Red ${counts.red}</span>` +
      `<span class="ck-mark-pill" data-tone="blue">Blue ${counts.blue}</span>` +
      `<span class="ck-mark-pill" data-tone="amber">Amber ${counts.amber}</span>` +
      `<span class="badge tnum">${formatWordCount(countWords(currentDraft))}</span>`;

    const actions = document.createElement('div');
    actions.className = 'ck-studio-actions';

    const lensSeg = document.createElement('div');
    lensSeg.className = 'ck-seg';
    lensSeg.setAttribute('role', 'group');
    lensSeg.setAttribute('aria-label', 'Editorial lens');
    const lensOpts = [
      { id: 'marks', label: 'Marks Lens' },
      { id: 'diff', label: `Word Diff (+${diff.stats.added}/-${diff.stats.removed})` },
    ];
    lensSeg.setAttribute('data-seg-count', String(lensOpts.length));
    lensSeg.setAttribute('data-active-index', lensMode === 'diff' ? '1' : '0');
    const lensThumb = document.createElement('span');
    lensThumb.className = 'ck-seg-thumb';
    lensThumb.setAttribute('aria-hidden', 'true');
    lensSeg.appendChild(lensThumb);
    for (const opt of lensOpts) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ck-seg-btn';
      btn.setAttribute('data-lens-mode', opt.id);
      btn.setAttribute('aria-pressed', lensMode === opt.id ? 'true' : 'false');
      btn.textContent = opt.label;
      btn.addEventListener('click', () => {
        lensMode = opt.id;
        activeMarkId = null;
        persist();
        render();
      });
      lensSeg.appendChild(btn);
    }

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'btn btn-ghost';
    resetBtn.textContent = 'Reset Draft';
    resetBtn.addEventListener('click', () => {
      currentDraft = baselineDraft;
      markDecisions = {};
      activeMarkId = null;
      persist();
      notify();
      toast('Draft reset', 'Restored baseline editorial draft.', 'info');
      render();
    });

    actions.append(lensSeg, resetBtn);
    bar.append(paneSeg, stats, actions);
    root.appendChild(bar);

    // Split Grid
    const grid = document.createElement('div');
    grid.className = 'ck-studio-grid';

    // Left: Source Reader Pane
    const left = document.createElement('section');
    left.className = 'ck-studio-pane ck-studio-read';
    left.hidden = paneMode === 'write';

    const leftHead = document.createElement('div');
    leftHead.className = 'ck-studio-pane-head';
    const leftTitle = document.createElement('h3');
    leftTitle.className = 'ck-studio-pane-title';
    leftTitle.textContent = source.title || 'Source Material';
    const pinSelectionBtn = document.createElement('button');
    pinSelectionBtn.type = 'button';
    pinSelectionBtn.className = 'btn btn-ghost';
    pinSelectionBtn.textContent = 'Pin selection';
    pinSelectionBtn.addEventListener('click', () => {
      const sel = typeof window !== 'undefined' && window.getSelection ? window.getSelection().toString().trim() : '';
      if (!sel) {
        toast('Select source text', 'Highlight a phrase in the left pane or use Pin Quote on any passage.', 'info');
        return;
      }
      pinQuote({ label: 'Selection', text: sel });
    });
    leftHead.append(leftTitle, pinSelectionBtn);
    left.appendChild(leftHead);

    const sourceList = document.createElement('div');
    sourceList.className = 'ck-studio-source ck-prose';
    for (const sec of source.sections || []) {
      const item = document.createElement('article');
      item.className = 'ck-source-passage';
      const head = document.createElement('div');
      head.className = 'ck-source-passage-head';
      const h = document.createElement('strong');
      h.textContent = sec.heading || sec.id;
      const pinBtn = document.createElement('button');
      pinBtn.type = 'button';
      pinBtn.className = 'btn btn-ghost ck-pin-btn';
      pinBtn.setAttribute('data-pin-section', sec.id);
      pinBtn.textContent = 'Pin quote';
      pinBtn.addEventListener('click', () => {
        pinQuote({ sectionId: sec.id, label: sec.heading || sec.id, text: sec.quote || sec.text });
      });
      head.append(h, pinBtn);

      const p = document.createElement('p');
      p.textContent = sec.text;
      item.append(head, p);
      sourceList.appendChild(item);
    }
    left.appendChild(sourceList);

    // Pinned quotes rail
    const pinRail = document.createElement('div');
    pinRail.className = 'ck-pin-rail';
    const pinLabel = document.createElement('div');
    pinLabel.className = 'ck-drawer-label';
    pinLabel.textContent = `Pinned Quotes (${pinnedQuotes.length})`;
    pinRail.appendChild(pinLabel);

    if (!pinnedQuotes.length) {
      const empty = document.createElement('p');
      empty.className = 'ck-studio-hint';
      empty.textContent = 'Pin a source passage to keep evidence in view while drafting.';
      pinRail.appendChild(empty);
    } else {
      for (const q of pinnedQuotes) {
        const card = document.createElement('div');
        card.className = 'ck-pinned-quote';
        card.setAttribute('data-quote-id', q.id);

        const qText = document.createElement('blockquote');
        qText.textContent = `"${q.text}"`;

        const qFooter = document.createElement('div');
        qFooter.className = 'ck-pinned-quote-actions';
        const qTag = document.createElement('span');
        qTag.className = 'badge';
        qTag.setAttribute('data-tone', 'agent');
        qTag.textContent = q.label;

        const insertBtn = document.createElement('button');
        insertBtn.type = 'button';
        insertBtn.className = 'btn btn-ghost';
        insertBtn.textContent = 'Insert into draft';
        insertBtn.addEventListener('click', () => {
          const suffix = currentDraft.endsWith('\n') || !currentDraft ? '' : '\n\n';
          setDraft(`${currentDraft}${suffix}> "${q.text}" (${q.label})`);
          toast('Quote inserted', `Appended quote from ${q.label}.`, 'pos');
        });

        const rmBtn = document.createElement('button');
        rmBtn.type = 'button';
        rmBtn.className = 'btn btn-ghost';
        rmBtn.setAttribute('aria-label', 'Remove pinned quote');
        rmBtn.textContent = 'Remove';
        rmBtn.addEventListener('click', () => unpinQuote(q.id));

        qFooter.append(qTag, insertBtn, rmBtn);
        card.append(qText, qFooter);
        pinRail.appendChild(card);
      }
    }
    left.appendChild(pinRail);

    // Right: Editorial Write + Lens Pane
    const right = document.createElement('section');
    right.className = 'ck-studio-pane ck-studio-write';
    right.hidden = paneMode === 'read';

    const rightHead = document.createElement('div');
    rightHead.className = 'ck-studio-pane-head';
    const rightTitle = document.createElement('h3');
    rightTitle.className = 'ck-studio-pane-title';
    rightTitle.textContent = 'Editorial Draft & Revision Lens';
    const rightHint = document.createElement('span');
    rightHint.className = 'ck-studio-hint';
    rightHint.textContent = lensMode === 'marks'
      ? 'Click any Red, Blue, or Amber mark to Accept, Reject, or Keep.'
      : 'Inline word diff against baseline draft.';
    rightHead.append(rightTitle, rightHint);
    right.appendChild(rightHead);

    const textarea = document.createElement('textarea');
    textarea.className = 'ck-studio-textarea';
    textarea.setAttribute('aria-label', 'Editorial draft');
    textarea.rows = 6;
    textarea.value = currentDraft;
    textarea.addEventListener('input', () => {
      currentDraft = textarea.value;
      activeMarkId = null;
      persist();
      notify();
      updateLensInPlace();
    });
    right.appendChild(textarea);

    const lensBox = document.createElement('div');
    lensBox.className = 'ck-studio-lens ck-prose';
    lensBox.setAttribute('data-lens', lensMode);

    const popoverSlot = document.createElement('div');
    popoverSlot.className = 'ck-popover-slot';

    function updateLensInPlace() {
      const liveMarks = getActiveMarks();
      const liveDiff = diffWords(baselineDraft, currentDraft);
      const liveOpen = liveMarks.filter((m) => m.status === 'open');
      const liveCounts = { red: 0, blue: 0, amber: 0 };
      for (const m of liveOpen) liveCounts[m.tone] = (liveCounts[m.tone] || 0) + 1;
      stats.innerHTML =
        `<span class="ck-mark-pill" data-tone="red">Red ${liveCounts.red}</span>` +
        `<span class="ck-mark-pill" data-tone="blue">Blue ${liveCounts.blue}</span>` +
        `<span class="ck-mark-pill" data-tone="amber">Amber ${liveCounts.amber}</span>` +
        `<span class="badge tnum">${formatWordCount(countWords(currentDraft))}</span>`;
      const diffBtn = lensSeg.querySelector('[data-lens-mode="diff"]');
      if (diffBtn) diffBtn.textContent = `Word Diff (+${liveDiff.stats.added}/-${liveDiff.stats.removed})`;

      lensBox.innerHTML = '';
      if (lensMode === 'diff') {
        lensBox.innerHTML = renderDiffHtml(liveDiff.ops) || '<span class="ck-studio-hint">Start typing to inspect word-level revisions.</span>';
      } else {
        lensBox.appendChild(buildHighlightedFragment(currentDraft, liveMarks));
      }
      popoverSlot.innerHTML = '';
    }

    if (lensMode === 'diff') {
      lensBox.innerHTML = renderDiffHtml(diff.ops);
    } else {
      lensBox.appendChild(buildHighlightedFragment(currentDraft, marks));
    }

    if (activeMark && lensMode === 'marks') {
      const pop = document.createElement('div');
      pop.className = 'ck-mark-popover';
      pop.setAttribute('role', 'dialog');
      pop.setAttribute('aria-label', 'Editorial suggestion');
      pop.setAttribute('data-tone', activeMark.tone);
      pop.style.setProperty('--popover-origin', `${popoverOriginX}px top`);

      const popHead = document.createElement('div');
      popHead.className = 'ck-mark-popover-head';
      const toneBadge = document.createElement('span');
      toneBadge.className = 'ck-mark-pill';
      toneBadge.setAttribute('data-tone', activeMark.tone);
      toneBadge.textContent = `${activeMark.tone.toUpperCase()} · ${activeMark.category}`;
      const matchCode = document.createElement('code');
      matchCode.textContent = activeMark.match;
      popHead.append(toneBadge, matchCode);

      const reasonP = document.createElement('p');
      reasonP.className = 'ck-mark-popover-reason';
      reasonP.textContent = activeMark.suggestion !== null
        ? `${activeMark.reason} Proposed: "${activeMark.suggestion || '(cut word)'}".`
        : activeMark.reason;

      const popActions = document.createElement('div');
      popActions.className = 'ck-mark-popover-actions';

      const acceptBtn = document.createElement('button');
      acceptBtn.type = 'button';
      acceptBtn.className = 'btn btn-primary';
      acceptBtn.setAttribute('data-mark-action', 'accept');
      acceptBtn.textContent = activeMark.suggestion !== null ? 'Accept edit' : 'Accept & verify';
      acceptBtn.addEventListener('click', () => decideMark(activeMark.id, 'accept'));

      const keepBtn = document.createElement('button');
      keepBtn.type = 'button';
      keepBtn.className = 'btn';
      keepBtn.setAttribute('data-mark-action', 'keep');
      keepBtn.textContent = 'Keep';
      keepBtn.addEventListener('click', () => decideMark(activeMark.id, 'keep'));

      const rejectBtn = document.createElement('button');
      rejectBtn.type = 'button';
      rejectBtn.className = 'btn btn-ghost';
      rejectBtn.setAttribute('data-mark-action', 'reject');
      rejectBtn.textContent = 'Reject';
      rejectBtn.addEventListener('click', () => decideMark(activeMark.id, 'reject'));

      popActions.append(acceptBtn, keepBtn, rejectBtn);
      pop.append(popHead, reasonP, popActions);
      popoverSlot.appendChild(pop);
    }

    right.append(lensBox, popoverSlot);
    grid.append(left, right);
    root.appendChild(grid);
    container.appendChild(root);
  }

  render();

  return {
    render,
    getState,
    setDraft,
    pinQuote,
    unpinQuote,
    decideMark,
    setPaneMode,
    destroy() {
      if (container) container.innerHTML = '';
    },
  };
}
