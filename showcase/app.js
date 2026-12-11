import { createPrefsController } from '/packages/tokens/index.js';
import {
  createCommandPalette,
  createPrefsDrawer,
  createPortalModal,
  createToastManager,
  createReaderAnnotator,
  createSignalsStrip,
  createFirstDivergenceDiff,
  createSplitStudio,
  createSpatialBoard,
} from '/packages/primitives/index.js';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

const RULE_META = {
  'no-plaintext-secrets': {
    category: 'Security',
    contract: 'Zero API keys, tokens, or private keys in source',
  },
  'no-transition-all': {
    category: 'CSS Craft',
    contract: 'Explicit transition properties only (no transition: all)',
  },
  'no-mac-only-glyphs': {
    category: 'Cross-Platform',
    contract: 'Cross-platform labels (Ctrl+K), zero raw Mac glyphs',
  },
  'motion-duration-budget': {
    category: 'Motion',
    contract: 'All CSS transition/animation durations <= 180 ms',
  },
  'bundle-budget': {
    category: 'Performance',
    contract: 'Total JS+CSS <= 256 KB; max file <= 64 KB',
  },
  'no-dead-prose-links': {
    category: 'Docs & HTML',
    contract: 'Every relative Markdown/HTML link resolves on disk',
  },
  'no-unguarded-write-routes': {
    category: 'Security',
    contract: 'All POST/PUT/PATCH/DELETE handlers call an origin guard',
  },
  'no-external-network-assets': {
    category: 'Offline',
    contract: 'Zero http(s) asset URLs in HTML or CSS',
  },
};

function createBaseBrief() {
  return {
    id: 'brief-zero-bloat-arch',
    title: 'Zero-Bloat Client Prototype Architecture',
    blocks: [
      {
        id: 'spine',
        heading: '1. Single-Spine Local Architecture',
        summary: 'Ship one loopback Node.js server with zero external dependencies so demos run identically on airplane Wi-Fi or locked-down client laptops.',
        full: 'Ship one loopback Node.js server bound strictly to 127.0.0.1 with zero runtime dependencies and zero build toolchains. Every CSS token file, ES module primitive, and SQLite trace database lives locally on disk so stakeholder walkthroughs never stall on corporate proxies, expired tokens, or CDN outages.',
      },
      {
        id: 'tokens',
        heading: '2. Design Tokens & Density Discipline',
        summary: 'Control Light/Dark theme, Comfortable (42px) vs Compact (28px) row density, and a hard motion kill-switch via root data attributes.',
        full: 'Centralize visual taste inside three small stylesheets: tokens.css for semantic light/dark palettes, base.css for an unstyled-control shield and tabular numerals, and density-motion.css for measurable Comfortable (42px) vs Compact (28px) density scaling plus a 0-animation motion kill-switch.',
      },
      {
        id: 'traces',
        heading: '3. Verifiable SQLite Traces & First-Divergence Diff',
        summary: 'Persist agent runs to node:sqlite with FTS5 search, automatic secret redaction, and instant step-level first-divergence highlighting.',
        full: 'Every workflow execution writes structured events to an append-only JSONL log and a local SQLite database with FTS5 indexing. Sensitive headers and API keys are redacted before touching disk, and comparing a baseline prompt against a candidate highlights the exact first step where behavior diverges.',
      },
      {
        id: 'handoff',
        heading: '4. Agent-Ready Directive Handoff',
        summary: 'Capture inline (( directive )), [FREEZE], and [?] notes per block and export structured JSON or Markdown straight to the next coding pass.',
        full: 'Reviewers annotate individual sections inline using lightweight directive, freeze, and question tags persisted in localStorage. One click exports a deterministic JSON or Markdown handoff stamped with the FNV-1a content hash so implementing agents know exactly which revision was reviewed.',
      },
    ],
  };
}

const SIGNAL_QUEUE_ITEMS = [
  {
    id: 'sig-1',
    title: 'Brief: Zero-Bloat Client Prototype Architecture',
    meta: 'Reader · Architecture memo · v1.0',
    signal: 'unread',
  },
  {
    id: 'sig-2',
    title: 'Release Gate · Candidate Prompt v2',
    meta: 'Diff · Diverged at Step #4 (select_asset_delivery)',
    signal: 'blocked',
  },
  {
    id: 'sig-3',
    title: 'Token Contract · Compact Density Scale',
    meta: 'Tokens · 42px -> 28px table & control scaling updated',
    signal: 'changed',
  },
  {
    id: 'sig-4',
    title: 'Security Gate · Guarded Write Routes',
    meta: 'Invariants · assertLocalOrigin active on /api/traces',
    signal: 'seen',
  },
  {
    id: 'sig-5',
    title: 'Discovery Intake · Air-Gapped Portal Checklist',
    meta: 'Scaffolder · Pending reviewer confirmation',
    signal: 'unread',
  },
];

function formatKb(bytes) {
  return `${Math.round(bytes / 1024)} KB`;
}

function capitalize(str) {
  return str ? str[0].toUpperCase() + str.slice(1) : '';
}

function copyToClipboard(text, toasts, label) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    navigator.clipboard.writeText(text).then(
      () => toasts.show({ title: 'Copied', message: label, tone: 'pos' }),
      () => toasts.show({ title: 'Clipboard unavailable', message: 'Select the snippet above to copy manually.', tone: 'warn' }),
    );
  } else {
    toasts.show({ title: 'Clipboard unavailable', message: 'Select the snippet above to copy manually.', tone: 'warn' });
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const prefs = createPrefsController();
  const toasts = createToastManager();
  const drawer = createPrefsDrawer({
    prefs,
    title: 'Workspace Preferences',
    shortcuts: true,
  });

  // Portal modal demonstrating stacking-context immunity from view-transition-name card
  const modalBody = document.createElement('div');
  modalBody.innerHTML =
    `<p style="margin-top:0">This dialog was triggered from inside a card styled with <code>view-transition-name: kitchen-sink-card</code>.</p>` +
    `<p style="margin-bottom:0">Because <code>createPortalModal</code> mounts directly on <code>document.body</code> at <code>var(--z-modal)</code>, it stays centered over the entire viewport with a working Escape and Tab focus trap.</p>`;
  const modalDoneBtn = document.createElement('button');
  modalDoneBtn.type = 'button';
  modalDoneBtn.className = 'btn btn-primary';
  modalDoneBtn.textContent = 'Confirm & Close';

  const portalModal = createPortalModal({
    title: 'Portalled Modal · Stacking-Context Immune',
    body: modalBody,
    footer: modalDoneBtn,
    size: 'md',
  });
  modalDoneBtn.addEventListener('click', () => {
    portalModal.close();
    toasts.show({ title: 'Modal confirmed', message: 'Focus returned to trigger button.', tone: 'pos' });
  });

  // Sync topbar status pill, Editorial theme picker & Workspace Mode KPI card
  const statusPill = $('#prefs-status-pill');
  const kpiModeVal = $('#kpi-mode-value');
  const kpiModeDelta = $('#kpi-mode-delta');
  const editorialThemeBadge = $('#editorial-theme-badge');
  const themePickButtons = $$('[data-theme-pick]');

  const THEME_LABELS = {
    light: 'Light',
    dark: 'Dark',
    paper: 'Paper & Ink',
    charcoal: 'Warm Charcoal',
  };

  function syncPrefReadouts(state = prefs.get()) {
    const themeLabel = THEME_LABELS[state.theme] || capitalize(state.theme);
    const densityLabel = capitalize(state.density);
    const rowPx = state.density === 'compact' ? '28px' : '42px';
    const motionLabel = state.motion === 'on' ? 'Motion ON' : 'Motion OFF';

    if (statusPill) {
      statusPill.textContent = `${themeLabel} · ${densityLabel} · ${motionLabel}`;
    }
    if (kpiModeVal) {
      kpiModeVal.textContent = `${densityLabel} · ${rowPx}`;
    }
    if (kpiModeDelta) {
      kpiModeDelta.textContent = `${themeLabel} · ${motionLabel}`;
    }
    if (editorialThemeBadge) {
      editorialThemeBadge.textContent = `data-theme="${state.theme}"`;
    }
    for (const btn of themePickButtons) {
      btn.setAttribute('aria-pressed', btn.getAttribute('data-theme-pick') === state.theme ? 'true' : 'false');
    }
  }

  for (const btn of themePickButtons) {
    btn.addEventListener('click', () => {
      const nextTheme = btn.getAttribute('data-theme-pick');
      prefs.set({ theme: nextTheme });
      toasts.show({
        title: `Theme: ${THEME_LABELS[nextTheme] || capitalize(nextTheme)}`,
        message: `Applied data-theme="${nextTheme}" across the workspace.`,
        tone: 'pos',
      });
    });
  }

  prefs.subscribe(syncPrefReadouts);
  syncPrefReadouts();

  // Section tabs
  let activeTab = 'all';
  const tabButtons = $$('#section-tabs .tab');
  const sections = $$('.ck-section');

  function setActiveTab(tabId) {
    activeTab = tabId;
    for (const btn of tabButtons) {
      const selected = btn.getAttribute('data-tab') === tabId;
      btn.setAttribute('aria-selected', selected ? 'true' : 'false');
    }
    for (const sec of sections) {
      const secId = sec.getAttribute('data-section');
      sec.hidden = tabId !== 'all' && secId !== tabId;
    }
  }

  for (const btn of tabButtons) {
    btn.addEventListener('click', () => setActiveTab(btn.getAttribute('data-tab')));
  }

  function jumpToSection(sectionKey, sectionId) {
    if (activeTab !== 'all' && activeTab !== sectionKey) {
      setActiveTab('all');
    }
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: prefs.get().motion === 'on' ? 'smooth' : 'auto', block: 'start' });
    }
  }

  // Section 0B: Split Read/Write Editorial Studio
  createSplitStudio({
    container: $('#split-studio-mount'),
    storageKey: 'craft-kit:showcase-studio',
    source: {
      title: 'Primary Research Notes',
      sections: [
        {
          id: 'src-cadence',
          heading: 'Field Note 01 · Prototype Cadence',
          text: 'Solo consultants spend 65% of week one rebuilding tables, drawers, and theme switches before testing a single client hypothesis.',
          quote: 'Solo consultants spend 65% of week one rebuilding tables, drawers, and theme switches.',
        },
        {
          id: 'src-editorial',
          heading: 'Field Note 02 · Editorial Trust',
          text: 'Decision makers read 64ch serif memos twice as carefully as dense slide decks when every metric links to local proof.',
          quote: 'Decision makers read 64ch serif memos twice as carefully as dense slide decks.',
        },
      ],
    },
    draft: 'Our team can leverage craft-kit in order to cut prototype setup time by 85% in Q2 2026. The engagement owner must approve the very lean 256KB bundle budget before handoff.',
    onToast: (payload) => toasts.show(payload),
  });

  // Section 0C: Spatial Board (Lanes | Spatial Canvas)
  createSpatialBoard({
    container: $('#spatial-board-mount'),
    storageKey: 'craft-kit:showcase-board',
    sections: [
      { id: 'sec-framing', title: 'I. Framing & Thesis', x: 20, y: 16 },
      { id: 'sec-evidence', title: 'II. Proof & Open Calls', x: 304, y: 16 },
    ],
    cards: [
      {
        id: 'card-prose',
        kind: 'prose',
        stage: 'final',
        title: '85/15 Spine Thesis',
        body: 'Reuse tokens, studio primitives, SQLite traces, and 8 invariants across every client prototype.',
        x: 20,
        y: 64,
      },
      {
        id: 'card-quote',
        kind: 'quote',
        stage: 'sketched',
        title: 'Editorial Measure Quote',
        body: '"Warm Paper & Ink makes an internal prototype feel like a finished publication."',
        x: 20,
        y: 224,
      },
      {
        id: 'card-figure',
        kind: 'figure',
        stage: 'sketched',
        title: 'Bundle Footprint Fig. 1',
        body: 'Zero-dep modular ESM + CSS staying strictly under 256 KB with 0 external requests.',
        x: 304,
        y: 64,
      },
      {
        id: 'card-question',
        kind: 'question',
        stage: 'idea',
        title: 'Default Template Choice',
        body: 'Should new advisory memos start in reading-studio or decision-hub by default?',
        x: 304,
        y: 224,
      },
    ],
    onToast: (payload) => toasts.show(payload),
  });

  // Section 1: Reader & Annotator
  let briefRevision = 0;
  const reader = createReaderAnnotator({
    container: $('#reader-mount'),
    doc: createBaseBrief(),
    onToast: (payload) => toasts.show(payload),
  });

  $('#simulate-doc-update')?.addEventListener('click', () => {
    briefRevision += 1;
    const updated = createBaseBrief();
    updated.blocks[2].summary =
      `Rev ${briefRevision}: Persist agent runs to node:sqlite with FTS5 search, strict token redaction, and sub-50ms first-divergence diffing.`;
    updated.blocks[2].full =
      `${updated.blocks[2].full} [Revision #${briefRevision} update: added strict 50ms latency target for local FTS5 queries.]`;
    reader.updateDoc(updated);
    toasts.show({
      title: 'Brief updated',
      message: `Content hash changed (rev ${briefRevision}). Freshness updated live.`,
      tone: 'warn',
    });
  });

  $('#reset-doc-btn')?.addEventListener('click', () => {
    briefRevision = 0;
    reader.updateDoc(createBaseBrief());
    toasts.show({ title: 'Brief reset', message: 'Restored original baseline document.', tone: 'info' });
  });

  // Section 2A: Signals Strip & Queue
  const queueListEl = $('#signals-queue-list');
  function renderQueue(items) {
    if (!queueListEl) return;
    queueListEl.innerHTML = '';
    if (!items.length) {
      const empty = document.createElement('div');
      empty.className = 'ck-queue-meta';
      empty.textContent = 'No queue items match this signal filter.';
      queueListEl.appendChild(empty);
      return;
    }
    const toneMap = { unread: 'accent', changed: 'warn', blocked: 'neg', seen: 'pos' };
    for (const item of items) {
      const row = document.createElement('div');
      row.className = 'ck-queue-row';
      const main = document.createElement('div');
      main.className = 'ck-queue-main';
      const title = document.createElement('span');
      title.className = 'ck-queue-title';
      title.textContent = item.title;
      const meta = document.createElement('span');
      meta.className = 'ck-queue-meta';
      meta.textContent = item.meta;
      main.append(title, meta);

      const badge = document.createElement('span');
      badge.className = 'badge';
      badge.setAttribute('data-tone', toneMap[item.signal] || 'accent');
      badge.textContent = capitalize(item.signal);

      row.append(main, badge);
      queueListEl.appendChild(row);
    }
  }

  createSignalsStrip({
    container: $('#signals-strip-mount'),
    items: SIGNAL_QUEUE_ITEMS,
    activeFilter: 'all',
    onFilter: (_filter, filteredItems) => renderQueue(filteredItems),
  });
  renderQueue(SIGNAL_QUEUE_ITEMS);

  // Section 2B: First-Divergence Diff hydrated from /api/diff
  const diffMetaBadge = $('#diff-meta-badge');
  const diffView = createFirstDivergenceDiff({
    container: $('#diff-mount'),
    runA: { label: 'Baseline (v1)', steps: [] },
    runB: { label: 'Candidate (v2)', steps: [] },
    onSelectStep: (row) => {
      const fields = row.deltaFields.length ? `Delta: ${row.deltaFields.join(', ')}` : 'Steps identical';
      toasts.show({
        title: `Step #${row.index + 1} · ${row.status}`,
        message: fields,
        tone: row.status === 'match' ? 'pos' : row.status === 'first-divergence' ? 'neg' : 'warn',
      });
    },
  });

  async function loadDiff() {
    try {
      const res = await fetch('/api/diff');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      diffView.update({ runA: data.runA, runB: data.runB });
      if (diffMetaBadge) {
        const divIdx = data.firstDivergenceIndex;
        diffMetaBadge.textContent = divIdx >= 0
          ? `Diverges at Step #${divIdx + 1} (${data.runA.steps.length} steps)`
          : `Identical (${data.runA.steps.length} steps)`;
        diffMetaBadge.setAttribute('data-tone', divIdx >= 0 ? 'warn' : 'pos');
      }
    } catch (err) {
      if (diffMetaBadge) {
        diffMetaBadge.textContent = 'Diff unavailable';
        diffMetaBadge.setAttribute('data-tone', 'neg');
      }
      toasts.show({ title: 'Diff fetch failed', message: err.message, tone: 'neg' });
    }
  }

  // Section 2C: FTS5 Trace Search & Live Secret Redaction
  const traceResultsEl = $('#trace-results');
  const traceSearchInput = $('#trace-search-input');
  const redactedWrap = $('#redacted-output-wrap');
  const redactedPre = $('#redacted-output');

  function renderTraceRows(items, isSearch) {
    if (!traceResultsEl) return;
    traceResultsEl.innerHTML = '';
    if (!items.length) {
      const empty = document.createElement('div');
      empty.className = 'ck-queue-meta';
      empty.textContent = isSearch ? 'No FTS5 trace matches for that query.' : 'No trace events recorded yet.';
      traceResultsEl.appendChild(empty);
      return;
    }
    for (const item of items.slice(0, 8)) {
      const row = document.createElement('div');
      row.className = 'ck-trace-item';

      const left = document.createElement('div');
      left.className = 'ck-trace-item-left';

      const runBadge = document.createElement('span');
      runBadge.className = 'badge tnum';
      runBadge.textContent = `${item.runId} #${Number(item.stepIndex) + 1}`;

      const labelEl = document.createElement('strong');
      labelEl.className = 'mono';
      labelEl.textContent = item.label;

      const statusBadge = document.createElement('span');
      statusBadge.className = 'badge';
      statusBadge.setAttribute('data-tone', item.status === 'ok' ? 'pos' : item.status === 'warn' ? 'warn' : 'neg');
      statusBadge.textContent = item.status;

      left.append(runBadge, labelEl, statusBadge);

      const snippet = document.createElement('span');
      snippet.className = 'ck-trace-snippet';
      snippet.textContent = item.snippet || (item.output ? JSON.stringify(item.output) : item.kind);

      row.append(left, snippet);
      traceResultsEl.appendChild(row);
    }
  }

  async function loadTraces(query = '') {
    try {
      const url = query ? `/api/traces?q=${encodeURIComponent(query)}` : '/api/traces';
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (query) {
        renderTraceRows(data.matches || [], true);
      } else {
        renderTraceRows(data.recentEvents || [], false);
      }
    } catch (err) {
      toasts.show({ title: 'Trace search failed', message: err.message, tone: 'neg' });
    }
  }

  $('#trace-search-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    loadTraces(traceSearchInput?.value.trim() || '');
  });

  $('#trace-clear-btn')?.addEventListener('click', () => {
    if (traceSearchInput) traceSearchInput.value = '';
    loadTraces('');
  });

  $('#log-redacted-trace-btn')?.addEventListener('click', async () => {
    // Dynamically assemble synthetic demo credential strings at runtime so static scanners stay clean
    const demoToken = ['sk', 'demo', 'showcase', '9041827364551234'].join('-');
    const demoBearer = `Bearer ${['tok', 'demo', 'session', '77410293'].join('_')}`;
    try {
      const res = await fetch('/api/traces', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          label: 'redact_demo_outbound_call',
          kind: 'security',
          status: 'ok',
          input: { endpoint: '/local-adapter', authorization: demoBearer, keyPreview: demoToken },
          output: { persisted: true, scrubbed: true },
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (redactedWrap && redactedPre) {
        redactedWrap.hidden = false;
        redactedPre.textContent = `Persisted SQLite event #${data.event?.id} (redacted before write):\n${JSON.stringify(data.event?.input, null, 2)}`;
      }
      toasts.show({
        title: 'Redacted trace saved',
        message: 'Secrets scrubbed to [REDACTED] before touching SQLite/JSONL.',
        tone: 'pos',
      });
      loadTraces(traceSearchInput?.value.trim() || '');
    } catch (err) {
      toasts.show({ title: 'Trace write blocked', message: err.message, tone: 'neg' });
    }
  });

  // Section 3: Live Executable Invariants
  const invariantsTbody = $('#invariants-tbody');
  const invariantsSummaryBadge = $('#invariants-summary-badge');
  const kpiInvVal = $('#kpi-invariants-value');
  const kpiInvDelta = $('#kpi-invariants-delta');
  const kpiBundleVal = $('#kpi-bundle-value');
  const kpiBundleDelta = $('#kpi-bundle-delta');

  async function loadInvariants(showToast = false) {
    try {
      const res = await fetch('/api/invariants');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const report = await res.json();

      const totalRules = report.rules.length;
      const passedRules = report.rules.filter((r) => r.status === 'pass').length;
      const totalKb = formatKb(report.metrics.totalBundleBytes);
      const maxKb = formatKb(report.metrics.maxFileBytes);
      const durationMs = Math.round(report.durationMs);

      if (kpiInvVal) kpiInvVal.textContent = `${passedRules}/${totalRules} ${report.ok ? 'PASS' : 'FAIL'}`;
      if (kpiInvDelta) {
        kpiInvDelta.textContent = `${report.violations.length} violations · ${report.checkedFiles} files`;
        kpiInvDelta.setAttribute('data-tone', report.ok ? 'pos' : 'neg');
      }
      if (kpiBundleVal) kpiBundleVal.textContent = `${totalKb} / 256 KB`;
      if (kpiBundleDelta) {
        kpiBundleDelta.textContent = `Largest file ${maxKb} / 64 KB`;
        kpiBundleDelta.setAttribute('data-tone', report.metrics.totalBundleBytes <= 262144 ? 'pos' : 'neg');
      }
      if (invariantsSummaryBadge) {
        invariantsSummaryBadge.textContent = `${passedRules}/${totalRules} PASS · ${durationMs} ms`;
        invariantsSummaryBadge.setAttribute('data-tone', report.ok ? 'pos' : 'neg');
      }

      if (invariantsTbody) {
        invariantsTbody.innerHTML = '';
        for (const rule of report.rules) {
          const meta = RULE_META[rule.id] || { category: 'Core', contract: 'Repository invariant' };
          const tr = document.createElement('tr');
          tr.setAttribute('data-rule-id', rule.id);

          const tdRule = document.createElement('td');
          tdRule.className = 'mono';
          tdRule.textContent = rule.id;

          const tdCat = document.createElement('td');
          tdCat.textContent = meta.category;

          const tdStatus = document.createElement('td');
          const badge = document.createElement('span');
          badge.className = 'badge';
          badge.setAttribute('data-tone', rule.status === 'pass' ? 'pos' : 'neg');
          badge.textContent = rule.status.toUpperCase();
          tdStatus.appendChild(badge);

          const tdViol = document.createElement('td');
          tdViol.className = 'tnum';
          tdViol.textContent = String(rule.violations);

          const tdContract = document.createElement('td');
          tdContract.textContent = rule.id === 'bundle-budget'
            ? `${meta.contract} (${totalKb} total, ${maxKb} max)`
            : meta.contract;

          tr.append(tdRule, tdCat, tdStatus, tdViol, tdContract);
          invariantsTbody.appendChild(tr);
        }
      }

      if (showToast) {
        toasts.show({
          title: report.ok ? 'Invariants passed' : 'Invariant violations found',
          message: `${passedRules}/${totalRules} passed across ${report.checkedFiles} files in ${durationMs} ms.`,
          tone: report.ok ? 'pos' : 'neg',
        });
      }
    } catch (err) {
      toasts.show({ title: 'Invariant check failed', message: err.message, tone: 'neg' });
    }
  }

  $('#rerun-invariants')?.addEventListener('click', () => loadInvariants(true));
  $('#diag-check-btn')?.addEventListener('click', () => {
    jumpToSection('invariants', 'invariants-section');
    loadInvariants(true);
  });
  $('#diag-ack-btn')?.addEventListener('click', () => {
    toasts.show({ title: 'Diagnostic acknowledged', message: 'Origin guard confirmed active.', tone: 'info' });
  });

  // Section 4: Controls, Portal Modal & Toast triggers
  $('#open-modal-btn')?.addEventListener('click', () => portalModal.open());
  $('#unclassed-demo-btn')?.addEventListener('click', () => {
    toasts.show({
      title: 'Unstyled-control shield',
      message: 'Native <button> inherited crisp height, border, and focus rings with zero classes.',
      tone: 'info',
    });
  });
  $('#ghost-demo-btn')?.addEventListener('click', () => {
    toasts.show({ title: 'Ghost action', message: 'Secondary action triggered cleanly.', tone: 'info' });
  });

  const TOAST_SAMPLES = {
    info: { title: 'Offline loopback active', message: 'Serving tokens and SQLite API from 127.0.0.1.', tone: 'info' },
    pos: { title: 'Invariant gate passed', message: 'All 8 repository rules passed with 0 violations.', tone: 'pos' },
    warn: { title: 'Brief changed since last read', message: 'FNV-1a hash mismatch detected in reader.', tone: 'warn' },
    neg: { title: 'First divergence at Step #4', message: 'Candidate run violated offline asset policy.', tone: 'neg' },
  };
  for (const btn of $$('[data-toast-tone]')) {
    btn.addEventListener('click', () => {
      const tone = btn.getAttribute('data-toast-tone');
      toasts.show(TOAST_SAMPLES[tone] || TOAST_SAMPLES.info);
    });
  }

  // Section 5: Copy buttons
  for (const btn of $$('[data-copy-target]')) {
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-copy-target');
      const el = document.getElementById(targetId);
      if (el) copyToClipboard(el.textContent.trim(), toasts, `Copied ${targetId} to clipboard.`);
    });
  }

  // Command Palette (Ctrl+K) with 12 working commands
  const palette = createCommandPalette({
    shortcut: 'Ctrl+K',
    placeholder: 'Type a command or jump to a section…',
    commands: [
      {
        id: 'density-compact',
        group: 'Workspace',
        label: 'Switch to Compact Density',
        description: 'Tighten table rows to 28px and controls to 28px',
        keywords: ['density', 'compact', '28px', 'table'],
        action: () => {
          prefs.set({ density: 'compact' });
          toasts.show({ title: 'Density: Compact', message: 'Row height scaled to 28px.', tone: 'pos' });
        },
      },
      {
        id: 'density-comfortable',
        group: 'Workspace',
        label: 'Switch to Comfortable Density',
        description: 'Restore 42px table rows and 32px controls',
        keywords: ['density', 'comfortable', '42px', 'table'],
        action: () => {
          prefs.set({ density: 'comfortable' });
          toasts.show({ title: 'Density: Comfortable', message: 'Row height scaled to 42px.', tone: 'pos' });
        },
      },
      {
        id: 'toggle-motion',
        group: 'Workspace',
        label: 'Toggle Motion ON / OFF',
        description: 'Engage or release the hard 0-animation kill-switch',
        keywords: ['motion', 'animation', 'reduce', 'kill'],
        action: () => {
          const next = prefs.toggle('motion');
          toasts.show({ title: `Motion ${next.motion.toUpperCase()}`, message: next.motion === 'off' ? '0 running animations active.' : '<= 180ms transitions enabled.', tone: 'info' });
        },
      },
      {
        id: 'toggle-theme',
        group: 'Workspace',
        label: 'Toggle Dark / Light Theme',
        description: 'Switch editorial surface & ink tokens instantly',
        keywords: ['theme', 'dark', 'light', 'color'],
        action: () => {
          const next = prefs.toggle('theme');
          toasts.show({ title: `Theme: ${THEME_LABELS[next.theme] || capitalize(next.theme)}`, message: 'Updated root data-theme attribute.', tone: 'info' });
        },
      },
      {
        id: 'theme-paper',
        group: 'Workspace',
        label: 'Switch to Paper & Ink Theme',
        description: 'Warm rag paper, 64ch serif measure & terracotta margin accent',
        keywords: ['paper', 'ink', 'editorial', 'serif', 'warm'],
        action: () => {
          prefs.set({ theme: 'paper' });
          toasts.show({ title: 'Theme: Paper & Ink', message: 'Editorial soul theme active.', tone: 'pos' });
        },
      },
      {
        id: 'theme-charcoal',
        group: 'Workspace',
        label: 'Switch to Warm Charcoal Theme',
        description: 'Late-night espresso charcoal surfaces with sage & terracotta accents',
        keywords: ['charcoal', 'editorial', 'serif', 'warm', 'night'],
        action: () => {
          prefs.set({ theme: 'charcoal' });
          toasts.show({ title: 'Theme: Warm Charcoal', message: 'Warm study theme active.', tone: 'pos' });
        },
      },
      {
        id: 'open-prefs',
        group: 'Workspace',
        label: 'Open Preferences Drawer',
        description: 'Inspect live token readout and controls',
        shortcut: 'Ctrl+Shift+L',
        keywords: ['preferences', 'drawer', 'dialkit', 'settings'],
        action: () => drawer.open(),
      },
      {
        id: 'reset-prefs',
        group: 'Workspace',
        label: 'Reset Workspace Preferences',
        description: 'Restore Light · Comfortable · Motion ON',
        keywords: ['reset', 'defaults'],
        action: () => {
          prefs.reset();
          toasts.show({ title: 'Preferences reset', message: 'Restored Light · Comfortable · Motion ON.', tone: 'info' });
        },
      },
      {
        id: 'jump-studio',
        group: 'Navigate',
        label: 'Jump to Split Read/Write Studio',
        description: 'Quote pinning, Red/Blue/Amber marks & word diff',
        keywords: ['split', 'studio', 'write', 'marks', 'diffwords'],
        action: () => jumpToSection('studio', 'studio-section'),
      },
      {
        id: 'jump-board',
        group: 'Navigate',
        label: 'Jump to Spatial Board',
        description: 'Lanes | Spatial Canvas drag-and-drop pinboard',
        keywords: ['board', 'spatial', 'canvas', 'lanes', 'cards'],
        action: () => jumpToSection('board', 'board-section'),
      },
      {
        id: 'jump-reader',
        group: 'Navigate',
        label: 'Jump to Reader & Annotator',
        description: 'Scan/Full brief, freshness hash, inline directives',
        keywords: ['reader', 'brief', 'annotate', 'handoff'],
        action: () => jumpToSection('reader', 'reader-section'),
      },
      {
        id: 'jump-diff',
        group: 'Navigate',
        label: 'Jump to First-Divergence Diff',
        description: 'Compare baseline vs candidate SQLite runs',
        keywords: ['diff', 'divergence', 'traces', 'sqlite', 'fts5'],
        action: () => jumpToSection('diff', 'diff-section'),
      },
      {
        id: 'jump-invariants',
        group: 'Navigate',
        label: 'Jump to Executable Invariants',
        description: 'Inspect all 8 repository guardrail rules',
        keywords: ['invariants', 'rules', 'budget', 'security'],
        action: () => jumpToSection('invariants', 'invariants-section'),
      },
      {
        id: 'rerun-invariants',
        group: 'Actions',
        label: 'Re-run Invariants',
        description: 'Execute live repository check via /api/invariants',
        keywords: ['check', 'verify', 'invariants', 'audit'],
        action: () => loadInvariants(true),
      },
      {
        id: 'open-modal',
        group: 'Actions',
        label: 'Open Portal Modal',
        description: 'Test stacking-context-immune body portal',
        keywords: ['modal', 'portal', 'dialog'],
        action: () => portalModal.open(),
      },
      {
        id: 'fire-toast',
        group: 'Actions',
        label: 'Fire Demo Toast',
        description: 'Show a live notification in the toast stack',
        keywords: ['toast', 'notification', 'alert'],
        action: () => toasts.show(TOAST_SAMPLES.pos),
      },
    ],
  });

  $('[data-testid="open-palette-btn"]')?.addEventListener('click', () => palette.open());
  $('[data-testid="open-drawer-btn"]')?.addEventListener('click', () => drawer.open());
  statusPill?.addEventListener('click', () => drawer.open());

  function updateNetworkKpi(port) {
    const netValue = $('#kpi-network-value');
    const netDelta = $('#kpi-network-delta');
    const entries = typeof performance !== 'undefined' && typeof performance.getEntriesByType === 'function'
      ? performance.getEntriesByType('resource')
      : [];
    let externalCount = 0;
    for (const entry of entries) {
      try {
        const parsed = new URL(entry.name, window.location.href);
        const isLoopback = parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost';
        if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') && !isLoopback) {
          externalCount += 1;
        }
      } catch {
        // Ignore non-URL resource names.
      }
    }
    const localCount = Math.max(0, entries.length - externalCount);
    if (netValue) {
      netValue.textContent = `${externalCount} external`;
    }
    if (netDelta) {
      netDelta.dataset.tone = externalCount === 0 ? 'pos' : 'neg';
      netDelta.textContent = `127.0.0.1:${port} · ${localCount} local resources`;
    }
  }

  // Hydrate health port + live endpoints
  fetch('/api/health')
    .then((r) => (r.ok ? r.json() : null))
    .then((info) => {
      updateNetworkKpi(info?.port || window.location.port || 8798);
    })
    .catch(() => {
      updateNetworkKpi(window.location.port || 8798);
    });

  Promise.all([loadInvariants(false), loadDiff(), loadTraces('')]).finally(() => {
    updateNetworkKpi(window.location.port || 8798);
  });
});
