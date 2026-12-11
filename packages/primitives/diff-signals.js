/* @craft-kit/primitives — First-Divergence Diff & Filterable Signals Strip */

function canonicalValue(val) {
  if (val === null || val === undefined) return String(val);
  if (typeof val !== 'object') return JSON.stringify(val);
  if (Array.isArray(val)) {
    return `[${val.map((item) => canonicalValue(item)).join(',')}]`;
  }
  const keys = Object.keys(val).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalValue(val[k])}`).join(',')}}`;
}

function diffObjectFields(stepA, stepB) {
  if (!stepA && !stepB) return [];
  if (!stepA) return Object.keys(stepB || {});
  if (!stepB) return Object.keys(stepA || {});
  const keys = new Set([...Object.keys(stepA), ...Object.keys(stepB)]);
  const delta = [];
  for (const key of keys) {
    if (canonicalValue(stepA[key]) !== canonicalValue(stepB[key])) {
      delta.push(key);
    }
  }
  return delta;
}

export function computeFirstDivergence(stepsA = [], stepsB = []) {
  const listA = Array.isArray(stepsA) ? stepsA : [];
  const listB = Array.isArray(stepsB) ? stepsB : [];
  const totalSteps = Math.max(listA.length, listB.length);
  const rows = [];
  let firstDivergenceIndex = -1;
  let matchedCount = 0;

  for (let i = 0; i < totalSteps; i += 1) {
    const stepA = i < listA.length ? listA[i] : null;
    const stepB = i < listB.length ? listB[i] : null;
    const deltaFields = diffObjectFields(stepA, stepB);

    let status = 'match';
    if (!stepA && stepB) {
      status = firstDivergenceIndex === -1 ? 'first-divergence' : 'missing-a';
      if (firstDivergenceIndex === -1) firstDivergenceIndex = i;
    } else if (stepA && !stepB) {
      status = firstDivergenceIndex === -1 ? 'first-divergence' : 'missing-b';
      if (firstDivergenceIndex === -1) firstDivergenceIndex = i;
    } else if (deltaFields.length > 0) {
      status = firstDivergenceIndex === -1 ? 'first-divergence' : 'diverged';
      if (firstDivergenceIndex === -1) firstDivergenceIndex = i;
    } else {
      matchedCount += 1;
    }

    rows.push({
      index: i,
      stepA,
      stepB,
      status,
      deltaFields,
    });
  }

  return {
    identical: firstDivergenceIndex === -1,
    firstDivergenceIndex,
    matchedCount,
    totalSteps,
    rows,
  };
}

function summarizeStep(step) {
  if (!step) return '— (missing)';
  const parts = [];
  if (step.action || step.tool || step.name) {
    parts.push(step.action || step.tool || step.name);
  }
  if (step.status) {
    parts.push(`[${step.status}]`);
  }
  if (step.output !== undefined) {
    const out = typeof step.output === 'string' ? step.output : JSON.stringify(step.output);
    parts.push(out.length > 64 ? `${out.slice(0, 61)}...` : out);
  }
  return parts.length ? parts.join(' · ') : JSON.stringify(step);
}

export function createSignalsStrip({
  container,
  items = [],
  activeFilter = 'all',
  onFilter,
} = {}) {
  let currentItems = Array.isArray(items) ? [...items] : [];
  let currentFilter = activeFilter;

  const FILTERS = [
    { id: 'all', label: 'All' },
    { id: 'unread', label: 'Unread' },
    { id: 'changed', label: 'Changed' },
    { id: 'blocked', label: 'Blocked' },
  ];

  function matchesFilter(item, filter) {
    if (filter === 'all') return true;
    if (!item) return false;
    if (item.signal === filter || item.state === filter || item.status === filter) {
      return true;
    }
    if (Array.isArray(item.signals) && item.signals.includes(filter)) {
      return true;
    }
    return Boolean(item[filter]);
  }

  function getFiltered(filter = currentFilter) {
    return currentItems.filter((item) => matchesFilter(item, filter));
  }

  function render() {
    if (!container || typeof document === 'undefined') return;
    container.innerHTML = '';

    const strip = document.createElement('div');
    strip.className = 'ck-signals-strip';
    strip.setAttribute('role', 'group');
    strip.setAttribute('aria-label', 'Signal filters');

    for (const f of FILTERS) {
      const count = getFiltered(f.id).length;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ck-signal-pill';
      btn.setAttribute('data-filter', f.id);
      btn.setAttribute('aria-pressed', currentFilter === f.id ? 'true' : 'false');

      const labelSpan = document.createElement('span');
      labelSpan.textContent = f.label;

      const countSpan = document.createElement('span');
      countSpan.className = 'ck-signal-count';
      countSpan.textContent = String(count);

      btn.append(labelSpan, countSpan);
      btn.addEventListener('click', () => {
        setFilter(f.id);
      });

      strip.appendChild(btn);
    }

    container.appendChild(strip);
  }

  function setFilter(nextFilter) {
    currentFilter = nextFilter;
    render();
    if (typeof onFilter === 'function') {
      onFilter(currentFilter, getFiltered(currentFilter));
    }
  }

  render();

  return {
    setItems(nextItems) {
      currentItems = Array.isArray(nextItems) ? [...nextItems] : [];
      render();
    },
    setFilter,
    getFilter() {
      return currentFilter;
    },
    destroy() {
      if (container) container.innerHTML = '';
    },
  };
}

export function createFirstDivergenceDiff({
  container,
  runA = { label: 'Run A', steps: [] },
  runB = { label: 'Run B', steps: [] },
  onSelectStep,
} = {}) {
  let stateA = runA;
  let stateB = runB;
  let result = computeFirstDivergence(stateA?.steps, stateB?.steps);
  let firstRowEl = null;

  function statusTone(status) {
    if (status === 'match') return 'pos';
    if (status === 'first-divergence') return 'neg';
    return 'warn';
  }

  function statusLabel(status) {
    switch (status) {
      case 'match':
        return 'Match';
      case 'first-divergence':
        return 'First Divergence';
      case 'diverged':
        return 'Diverged';
      case 'missing-a':
        return 'Missing in A';
      case 'missing-b':
        return 'Missing in B';
      default:
        return status;
    }
  }

  function jumpToFirstDivergence() {
    if (firstRowEl && typeof firstRowEl.scrollIntoView === 'function') {
      firstRowEl.scrollIntoView({ block: 'center' });
    }
  }

  function render() {
    if (!container || typeof document === 'undefined') return;
    result = computeFirstDivergence(stateA?.steps, stateB?.steps);
    firstRowEl = null;
    container.innerHTML = '';

    const wrap = document.createElement('div');
    wrap.className = 'ck-diff-wrap';

    // Summary banner
    const banner = document.createElement('div');
    banner.className = 'ck-diff-banner';
    banner.setAttribute('data-diverged', result.identical ? 'false' : 'true');

    const bannerText = document.createElement('div');
    if (result.identical) {
      bannerText.textContent = `Runs are identical across all ${result.totalSteps} steps.`;
    } else {
      const stepNum = result.firstDivergenceIndex + 1;
      const firstRow = result.rows[result.firstDivergenceIndex];
      const fields = firstRow.deltaFields.length ? ` (${firstRow.deltaFields.join(', ')})` : '';
      bannerText.textContent = `First divergence at Step #${stepNum}${fields} — ${result.matchedCount}/${result.totalSteps} steps matched.`;
    }

    banner.appendChild(bannerText);

    if (!result.identical) {
      const jumpBtn = document.createElement('button');
      jumpBtn.type = 'button';
      jumpBtn.className = 'btn';
      jumpBtn.textContent = `Jump to Step #${result.firstDivergenceIndex + 1}`;
      jumpBtn.addEventListener('click', jumpToFirstDivergence);
      banner.appendChild(jumpBtn);
    }

    wrap.appendChild(banner);

    // Table
    const tableWrap = document.createElement('div');
    tableWrap.className = 'table-wrap';

    const table = document.createElement('table');
    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    for (const label of [
      'Step',
      stateA?.label || 'Run A',
      stateB?.label || 'Run B',
      'Status',
      'Field Delta',
    ]) {
      const th = document.createElement('th');
      th.textContent = label;
      headRow.appendChild(th);
    }
    thead.appendChild(headRow);

    const tbody = document.createElement('tbody');
    for (const row of result.rows) {
      const tr = document.createElement('tr');
      tr.className = 'ck-diff-row';
      tr.setAttribute('data-step-index', String(row.index));
      tr.setAttribute('data-status', row.status);
      if (row.status === 'first-divergence') {
        firstRowEl = tr;
      }

      const stepTd = document.createElement('td');
      stepTd.className = 'tnum';
      stepTd.textContent = `#${row.index + 1}`;

      const aTd = document.createElement('td');
      aTd.className = 'ck-diff-cell-code';
      aTd.textContent = summarizeStep(row.stepA);

      const bTd = document.createElement('td');
      bTd.className = 'ck-diff-cell-code';
      bTd.textContent = summarizeStep(row.stepB);

      const statusTd = document.createElement('td');
      const badge = document.createElement('span');
      badge.className = 'badge';
      badge.setAttribute('data-tone', statusTone(row.status));
      badge.textContent = statusLabel(row.status);
      statusTd.appendChild(badge);

      const deltaTd = document.createElement('td');
      if (row.deltaFields.length) {
        const deltaWrap = document.createElement('div');
        deltaWrap.className = 'ck-diff-delta';
        for (const field of row.deltaFields) {
          const pill = document.createElement('span');
          pill.className = 'badge';
          pill.setAttribute('data-tone', row.status === 'first-divergence' ? 'neg' : 'warn');
          pill.textContent = field;
          deltaWrap.appendChild(pill);
        }
        deltaTd.appendChild(deltaWrap);
      } else {
        deltaTd.textContent = '—';
      }

      tr.append(stepTd, aTd, bTd, statusTd, deltaTd);
      if (typeof onSelectStep === 'function') {
        tr.style.cursor = 'pointer';
        tr.addEventListener('click', () => onSelectStep(row));
      }
      tbody.appendChild(tr);
    }

    table.append(thead, tbody);
    tableWrap.appendChild(table);
    wrap.appendChild(tableWrap);
    container.appendChild(wrap);
  }

  render();

  return {
    update({ runA: nextA, runB: nextB } = {}) {
      if (nextA !== undefined) stateA = nextA;
      if (nextB !== undefined) stateB = nextB;
      render();
    },
    getResult() {
      return result;
    },
    jumpToFirstDivergence,
    destroy() {
      if (container) container.innerHTML = '';
    },
  };
}
