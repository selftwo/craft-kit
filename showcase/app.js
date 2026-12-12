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
  createConfirmButton,
  createDecisionCard,
} from '/packages/primitives/index.js';
import {
  RULE_META,
  THEME_LABELS,
  DENSITY_ROWS,
  TOAST_SAMPLES,
  SIGNAL_QUEUE_ITEMS,
  STUDIO_SOURCE,
  STUDIO_DRAFT,
  BOARD_SECTIONS,
  BOARD_CARDS,
  DECISION_SAMPLE,
  createBaseBrief,
} from './data.js';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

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

  // Scroll-triggered header hairline (Anomaly SCROLL_RULE)
  const topbar = $('#showcase-topbar');
  function syncScrollHeader() {
    if (!topbar) return;
    topbar.setAttribute('data-scrolled', window.scrollY > 4 ? 'true' : 'false');
  }
  window.addEventListener('scroll', syncScrollHeader, { passive: true });
  syncScrollHeader();

  // Portal modal demonstrating stacking-context immunity from view-transition-name card
  const modalBody = document.createElement('div');
  modalBody.innerHTML =
    `<p style="margin-top:0">This dialog was triggered from inside a card styled with <code>view-transition-name: kitchen-sink-card</code>.</p>` +
    `<p style="margin-bottom:0">Because <code>createPortalModal</code> mounts directly on <code>document.body</code> at <code>var(--z-modal)</code> and enters via <code>@starting-style</code>, it stays centered with smooth asymmetric timing and a working Tab focus trap.</p>`;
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

  // Sync topbar status pill, theme/density/mode pickers & Workspace Mode KPI card
  const statusPill = $('#prefs-status-pill');
  const kpiModeVal = $('#kpi-mode-value');
  const kpiModeDelta = $('#kpi-mode-delta');
  const editorialThemeBadge = $('#editorial-theme-badge');
  const themePickButtons = $$('[data-theme-pick]');
  const densityPickButtons = $$('[data-density-pick]');
  const modePickButtons = $$('[data-mode-pick]');

  function syncPrefReadouts(state = prefs.get()) {
    const themeLabel = THEME_LABELS[state.theme] || capitalize(state.theme);
    const densityLabel = capitalize(state.density);
    const rowPx = DENSITY_ROWS[state.density] || '42px';
    const motionLabel = state.motion === 'on' ? 'Motion ON' : 'Motion OFF';
    const surfaceMode = prefs.getSurfaceMode();

    if (statusPill) {
      statusPill.textContent = `${themeLabel} · ${densityLabel} · ${motionLabel}`;
    }
    if (kpiModeVal) {
      kpiModeVal.textContent = `${densityLabel} · ${rowPx}`;
    }
    if (kpiModeDelta) {
      kpiModeDelta.textContent = `${themeLabel} · ${capitalize(surfaceMode)} · ${motionLabel}`;
    }
    if (editorialThemeBadge) {
      editorialThemeBadge.textContent = `data-theme="${state.theme}" · ${surfaceMode}`;
    }
    for (const btn of themePickButtons) {
      btn.setAttribute('aria-pressed', btn.getAttribute('data-theme-pick') === state.theme ? 'true' : 'false');
    }
    for (const btn of densityPickButtons) {
      btn.setAttribute('aria-pressed', btn.getAttribute('data-density-pick') === state.density ? 'true' : 'false');
    }
    for (const btn of modePickButtons) {
      btn.setAttribute('aria-pressed', btn.getAttribute('data-mode-pick') === surfaceMode ? 'true' : 'false');
    }
  }

  for (const btn of themePickButtons) {
    btn.addEventListener('click', () => {
      const nextTheme = btn.getAttribute('data-theme-pick');
      prefs.set({ theme: nextTheme });
      toasts.show({
        title: `Theme: ${THEME_LABELS[nextTheme] || capitalize(nextTheme)}`,
        message: `Applied data-theme="${nextTheme}" across the sanctuary.`,
        tone: 'pos',
      });
    });
  }

  for (const btn of densityPickButtons) {
    btn.addEventListener('click', () => {
      const nextDensity = btn.getAttribute('data-density-pick');
      prefs.set({ density: nextDensity });
      toasts.show({
        title: `Density: ${capitalize(nextDensity)}`,
        message: `Row height scaled to ${DENSITY_ROWS[nextDensity] || '42px'}.`,
        tone: 'info',
      });
    });
  }

  for (const btn of modePickButtons) {
    btn.addEventListener('click', () => {
      const nextMode = btn.getAttribute('data-mode-pick');
      prefs.setSurfaceMode(nextMode);
      syncPrefReadouts();
      toasts.show({
        title: `Surface Mode: ${capitalize(nextMode)}`,
        message: nextMode === 'prosumer' ? 'Tactile blur & sanctuary pacing active.' : 'Crisp zero-blur enterprise speed active.',
        tone: 'info',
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
      btn.setAttribute('aria-selected', btn.getAttribute('data-tab') === tabId ? 'true' : 'false');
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

  // Section 02: DecisionCard + SettleGuard & ConfirmButton
  const decisionCard = createDecisionCard({
    container: $('#decision-card-mount'),
    ...DECISION_SAMPLE,
    onApprove: () => {
      toasts.show({ title: 'Decision approved', message: 'SettleGuard cleared and release promoted.', tone: 'pos' });
    },
    onReject: () => {
      toasts.show({ title: 'Held for review', message: 'Decision rejected safely without delay.', tone: 'warn' });
    },
  });

  $('#rearm-settle-btn')?.addEventListener('click', () => {
    decisionCard.resetSettle();
    toasts.show({ title: 'SettleGuard re-armed', message: 'Approve button locked for 600ms to prevent mis-clicks.', tone: 'info' });
  });

  const confirmNotesStatus = $('#confirm-notes-status');
  createConfirmButton({
    container: $('#confirm-notes-mount'),
    label: 'Clear Notes',
    armedLabel: 'Confirm Clear',
    armDurationMs: 4000,
    onArm: () => {
      if (confirmNotesStatus) confirmNotesStatus.textContent = 'Armed · click again within 4s or press Esc';
    },
    onDisarm: (reason) => {
      if (confirmNotesStatus) confirmNotesStatus.textContent = `Disarmed (${reason}) · safe, nothing deleted`;
    },
    onConfirm: () => {
      if (confirmNotesStatus) confirmNotesStatus.textContent = 'Cleared scratch notes in place · zero modal needed';
      toasts.show({ title: 'Scratch notes cleared', message: 'Executed via two-step in-place ConfirmButton.', tone: 'pos' });
    },
  });

  const confirmAnnStatus = $('#confirm-ann-status');
  createConfirmButton({
    container: $('#confirm-ann-mount'),
    label: 'Purge Demo',
    armedLabel: 'Confirm Purge',
    armDurationMs: 4000,
    onArm: () => {
      if (confirmAnnStatus) confirmAnnStatus.textContent = 'Armed · 4s countdown active';
    },
    onDisarm: (reason) => {
      if (confirmAnnStatus) confirmAnnStatus.textContent = `Disarmed (${reason}) · preserved`;
    },
    onConfirm: () => {
      if (confirmAnnStatus) confirmAnnStatus.textContent = 'Demo annotations purged cleanly';
      toasts.show({ title: 'Demo annotations purged', message: 'Confirmed in place.', tone: 'warn' });
    },
  });

  // Section 03: Split Read/Write Editorial Studio
  createSplitStudio({
    container: $('#split-studio-mount'),
    storageKey: 'craft-kit:showcase-studio',
    source: STUDIO_SOURCE,
    draft: STUDIO_DRAFT,
    onToast: (payload) => toasts.show(payload),
  });

  // Section 04: Spatial Board (Lanes | Compositor translate3d Spatial Canvas)
  createSpatialBoard({
    container: $('#spatial-board-mount'),
    storageKey: 'craft-kit:showcase-board',
    sections: BOARD_SECTIONS,
    cards: BOARD_CARDS,
    onToast: (payload) => toasts.show(payload),
  });

  // Section 05: Reader & Annotator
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

  // Section 06A: Signals Strip & Queue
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

  // Section 06B: First-Divergence Diff hydrated from /api/diff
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

  // Section 06C: FTS5 Trace Search & Live Secret Redaction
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
      renderTraceRows(query ? (data.matches || []) : (data.recentEvents || []), Boolean(query));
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

  // Section 07: Live Executable Invariants & Numeric Quality
  const invariantsTbody = $('#invariants-tbody');
  const invariantsSummaryBadge = $('#invariants-summary-badge');
  const kpiInvVal = $('#kpi-invariants-value');
  const kpiInvDelta = $('#kpi-invariants-delta');
  const kpiBundleVal = $('#kpi-bundle-value');
  const kpiBundleDelta = $('#kpi-bundle-delta');

  async function loadQuality() {
    try {
      const res = await fetch('/api/quality');
      if (!res.ok) return;
      const report = await res.json();
      const s = report.summary || {};
      if ($('#qual-files')) $('#qual-files').textContent = String(s.filesScanned ?? '—');
      if ($('#qual-lines')) $('#qual-lines').textContent = `${s.maxFileLines ?? '—'} / ${report.thresholds?.maxLines ?? 800}`;
      if ($('#qual-depth')) $('#qual-depth').textContent = String(s.maxNestingDepth ?? '—');
      if ($('#qual-cc')) $('#qual-cc').textContent = String(s.maxCyclomatic ?? '—');
      if ($('#qual-slop')) $('#qual-slop').textContent = `${s.scratchSlopCount ?? 0} stray`;
    } catch {
      // Non-blocking quality panel.
    }
  }

  async function loadInvariants(showToast = false) {
    try {
      const res = await fetch('/api/invariants');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const report = await res.json();

      const totalRules = report.rules.length;
      const passedRules = report.rules.filter((r) => r.status === 'pass').length;
      const totalKb = formatKb(report.metrics.totalBundleBytes);
      const gzipKb = `${(report.metrics.totalGzipBytes / 1024).toFixed(1)} KB`;
      const maxKb = formatKb(report.metrics.maxFileBytes);
      const durationMs = Math.round(report.durationMs);

      if (kpiInvVal) kpiInvVal.textContent = `${passedRules}/${totalRules} ${report.ok ? 'PASS' : 'FAIL'}`;
      if (kpiInvDelta) {
        kpiInvDelta.textContent = `${report.violations.length} violations · ${report.checkedFiles} files`;
        kpiInvDelta.setAttribute('data-tone', report.ok ? 'pos' : 'neg');
      }
      if (kpiBundleVal) kpiBundleVal.textContent = `${gzipKb} gz`;
      if (kpiBundleDelta) {
        kpiBundleDelta.textContent = `${totalKb} raw / 320 KB · max ${maxKb}`;
        kpiBundleDelta.setAttribute('data-tone', report.metrics.totalBundleBytes <= 327680 ? 'pos' : 'neg');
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
            ? `${meta.contract} (${totalKb} raw, ${gzipKb} gzip)`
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

  $('#rerun-invariants')?.addEventListener('click', () => {
    loadInvariants(true);
    loadQuality();
  });
  $('#diag-check-btn')?.addEventListener('click', () => {
    jumpToSection('invariants', 'invariants-section');
    loadInvariants(true);
  });
  $('#diag-ack-btn')?.addEventListener('click', () => {
    toasts.show({ title: 'Diagnostic acknowledged', message: 'Origin guard confirmed active.', tone: 'info' });
  });

  // Section 08: Controls, Portal Modal & Toast triggers
  $('#open-modal-btn')?.addEventListener('click', () => portalModal.open());
  $('#unclassed-demo-btn')?.addEventListener('click', () => {
    toasts.show({
      title: 'Unstyled-control shield',
      message: 'Native <button> inherited tactile scale(0.97) press and crisp focus rings.',
      tone: 'info',
    });
  });
  $('#ghost-demo-btn')?.addEventListener('click', () => {
    toasts.show({ title: 'Ghost action', message: 'Secondary action triggered cleanly.', tone: 'info' });
  });

  for (const btn of $$('[data-toast-tone]')) {
    btn.addEventListener('click', () => {
      const tone = btn.getAttribute('data-toast-tone');
      toasts.show(TOAST_SAMPLES[tone] || TOAST_SAMPLES.info);
    });
  }

  // Section 09: Copy buttons
  for (const btn of $$('[data-copy-target]')) {
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-copy-target');
      const el = document.getElementById(targetId);
      if (el) copyToClipboard(el.textContent.trim(), toasts, `Copied ${targetId} to clipboard.`);
    });
  }

  // Command Palette (Ctrl+K, 0ms instant motion)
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
        id: 'density-workspace',
        group: 'Workspace',
        label: 'Switch to Workspace Density (52px)',
        description: 'Generous fine-dining sanctuary cadence',
        keywords: ['density', 'workspace', '52px', 'utility', 'vault'],
        action: () => {
          prefs.set({ density: 'workspace' });
          toasts.show({ title: 'Density: Workspace', message: 'Row height scaled to 52px.', tone: 'pos' });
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
          toasts.show({ title: `Motion ${next.motion.toUpperCase()}`, message: next.motion === 'off' ? '0 running animations active.' : 'Semantic motion curves enabled.', tone: 'info' });
        },
      },
      {
        id: 'toggle-theme',
        group: 'Workspace',
        label: 'Toggle Dark / Light Theme',
        description: 'Switch surface & ink tokens instantly',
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
        description: 'Warm linen rag canvas, raised sanctuary panel & terracotta margin',
        keywords: ['paper', 'ink', 'editorial', 'serif', 'warm'],
        action: () => {
          prefs.set({ theme: 'paper' });
          toasts.show({ title: 'Theme: Paper & Ink', message: 'Fine-dining paper sanctuary active.', tone: 'pos' });
        },
      },
      {
        id: 'theme-charcoal',
        group: 'Workspace',
        label: 'Switch to Warm Charcoal Theme',
        description: 'Candlelight espresso surfaces with parchment ink & sage accents',
        keywords: ['charcoal', 'editorial', 'serif', 'warm', 'night'],
        action: () => {
          prefs.set({ theme: 'charcoal' });
          toasts.show({ title: 'Theme: Warm Charcoal', message: 'Candlelight charcoal sanctuary active.', tone: 'pos' });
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
        id: 'jump-trust',
        group: 'Navigate',
        label: 'Jump to DecisionCard & ConfirmButton',
        description: 'Verified facts vs unverified well + SettleGuard & 4s arming',
        keywords: ['decision', 'confirm', 'trust', 'settle'],
        action: () => jumpToSection('trust', 'trust-section'),
      },
      {
        id: 'jump-studio',
        group: 'Navigate',
        label: 'Jump to Split Read/Write Studio',
        description: 'Quote pinning, origin-aware marks & word diff',
        keywords: ['split', 'studio', 'write', 'marks', 'diffwords'],
        action: () => jumpToSection('studio', 'studio-section'),
      },
      {
        id: 'jump-board',
        group: 'Navigate',
        label: 'Jump to Spatial Board',
        description: 'Lanes | translate3d Spatial Canvas pinboard',
        keywords: ['board', 'spatial', 'canvas', 'lanes', 'cards'],
        action: () => jumpToSection('board', 'board-section'),
      },
      {
        id: 'jump-invariants',
        group: 'Navigate',
        label: 'Jump to Invariants & Quality',
        description: 'Inspect 12 live guardrails and numeric complexity metrics',
        keywords: ['invariants', 'rules', 'budget', 'quality', 'security'],
        action: () => jumpToSection('invariants', 'invariants-section'),
      },
      {
        id: 'open-modal',
        group: 'Actions',
        label: 'Open Portal Modal',
        description: 'Test @starting-style body portal',
        keywords: ['modal', 'portal', 'dialog'],
        action: () => portalModal.open(),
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
    if (netValue) netValue.textContent = `${externalCount} external`;
    if (netDelta) {
      netDelta.dataset.tone = externalCount === 0 ? 'pos' : 'neg';
      netDelta.textContent = `127.0.0.1:${port} · ${localCount} local resources`;
    }
  }

  fetch('/api/health')
    .then((r) => (r.ok ? r.json() : null))
    .then((info) => updateNetworkKpi(info?.port || window.location.port || 8798))
    .catch(() => updateNetworkKpi(window.location.port || 8798));

  Promise.all([loadInvariants(false), loadQuality(), loadDiff(), loadTraces('')]).finally(() => {
    updateNetworkKpi(window.location.port || 8798);
  });
});
