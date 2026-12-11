/* @craft-kit/primitives — Reader & Annotator (Scan/Full, Freshness Hash, Inline Directives, Agent Handoff) */

const FNV_OFFSET_BASIS = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const MASK_64 = 0xffffffffffffffffn;

const UTF8_ENCODER = new TextEncoder();

export function hashContent(text) {
  const bytes = UTF8_ENCODER.encode(String(text ?? ''));
  let hash = FNV_OFFSET_BASIS;
  for (let i = 0; i < bytes.length; i += 1) {
    hash ^= BigInt(bytes[i]);
    hash = (hash * FNV_PRIME) & MASK_64;
  }
  return hash.toString(16).padStart(16, '0');
}

export function computeFreshness({ docId, content, seenMap = {} } = {}) {
  const hash = hashContent(content);
  const record = seenMap && docId ? seenMap[docId] : null;
  if (!record || !record.hash) {
    return {
      state: 'unread',
      hash,
      seenHash: null,
      seenAt: null,
    };
  }
  if (record.hash === hash) {
    return {
      state: 'seen',
      hash,
      seenHash: record.hash,
      seenAt: record.seenAt || null,
    };
  }
  return {
    state: 'changed',
    hash,
    seenHash: record.hash,
    seenAt: record.seenAt || null,
  };
}

export function formatDirective(type, text) {
  const clean = String(text ?? '').trim();
  if (type === 'freeze') {
    return `[FREEZE: ${clean}]`;
  }
  if (type === 'question') {
    return `[? ${clean}]`;
  }
  return `(( ${clean} ))`;
}

export function exportAnnotationsJSON({
  docId = '',
  title = '',
  contentHash = '',
  annotations = [],
} = {}) {
  const payload = {
    schema: 'craft-kit.reader-handoff.v1',
    docId,
    title,
    contentHash,
    annotationCount: annotations.length,
    annotations: annotations.map((ann) => ({
      id: ann.id,
      blockId: ann.blockId,
      blockHeading: ann.blockHeading || '',
      type: ann.type,
      text: ann.text,
      formatted: formatDirective(ann.type, ann.text),
      createdAt: ann.createdAt || null,
    })),
  };
  return JSON.stringify(payload, null, 2);
}

export function exportAnnotationsMarkdown({
  docId = '',
  title = '',
  contentHash = '',
  annotations = [],
} = {}) {
  const lines = [
    `# Reader Handoff: ${title || docId || 'Untitled Document'}`,
    '',
    `- Document ID: \`${docId}\``,
    `- Content Hash: \`${contentHash}\``,
    `- Annotations: ${annotations.length}`,
    '',
  ];

  if (!annotations.length) {
    lines.push('_No annotations recorded._');
    return lines.join('\n');
  }

  for (const ann of annotations) {
    const scope = ann.blockHeading ? `${ann.blockHeading} (\`${ann.blockId}\`)` : `\`${ann.blockId}\``;
    lines.push(`- **${scope}**: ${formatDirective(ann.type, ann.text)}`);
  }

  return lines.join('\n');
}

function getStorage(customStorage) {
  if (customStorage) return customStorage;
  try {
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // Fallback to ephemeral in-memory map
  }
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
  };
}

function countWords(text) {
  const clean = String(text ?? '').trim();
  if (!clean) return 0;
  return clean.split(/\s+/).length;
}

function serializeDocContent(doc) {
  if (!doc || !Array.isArray(doc.blocks)) return '';
  return doc.blocks
    .map((b) => `${b.id}|${b.heading || ''}|${b.summary || ''}|${b.full || ''}`)
    .join('\n');
}

async function copyText(text) {
  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function createReaderAnnotator({
  container,
  doc,
  storage,
  storageKey = 'craft-kit:reader',
  onExport,
  onToast,
} = {}) {
  const store = getStorage(storage);
  let currentDoc = doc || { id: 'doc', title: 'Document', blocks: [] };
  let mode = 'scan';
  let openComposerBlockId = null;

  function loadPersisted() {
    try {
      const raw = store.getItem(storageKey);
      if (!raw) return { seenMap: {}, annotationsByDoc: {} };
      const parsed = JSON.parse(raw);
      return {
        seenMap: parsed && typeof parsed.seenMap === 'object' ? parsed.seenMap : {},
        annotationsByDoc: parsed && typeof parsed.annotationsByDoc === 'object' ? parsed.annotationsByDoc : {},
      };
    } catch {
      return { seenMap: {}, annotationsByDoc: {} };
    }
  }

  let persisted = loadPersisted();

  function savePersisted() {
    try {
      store.setItem(storageKey, JSON.stringify(persisted));
    } catch {
      // Ignore quota errors
    }
  }

  function getDocAnnotations() {
    const list = persisted.annotationsByDoc[currentDoc.id];
    return Array.isArray(list) ? list : [];
  }

  function setDocAnnotations(nextList) {
    persisted.annotationsByDoc[currentDoc.id] = nextList;
    savePersisted();
  }

  function getFreshness() {
    return computeFreshness({
      docId: currentDoc.id,
      content: serializeDocContent(currentDoc),
      seenMap: persisted.seenMap,
    });
  }

  function computeCompressionPct() {
    const blocks = currentDoc.blocks || [];
    let summaryWords = 0;
    let fullWords = 0;
    for (const b of blocks) {
      summaryWords += countWords(b.summary);
      fullWords += countWords(b.full);
    }
    if (!fullWords || summaryWords >= fullWords) return 0;
    return Math.round(((fullWords - summaryWords) / fullWords) * 100);
  }

  function emitToast(title, message, tone = 'info') {
    if (typeof onToast === 'function') {
      onToast({ title, message, tone });
    }
  }

  function render() {
    if (!container || typeof document === 'undefined') return;
    const freshness = getFreshness();
    const annotations = getDocAnnotations();
    const pct = computeCompressionPct();

    container.innerHTML = '';

    const root = document.createElement('section');
    root.className = 'ck-reader';
    root.setAttribute('data-doc-id', currentDoc.id);
    root.setAttribute('data-reader-mode', mode);

    // Toolbar
    const toolbar = document.createElement('div');
    toolbar.className = 'ck-reader-toolbar';

    const meta = document.createElement('div');
    meta.className = 'ck-reader-meta';

    const titleEl = document.createElement('h3');
    titleEl.className = 'ck-reader-title';
    titleEl.textContent = currentDoc.title || currentDoc.id;

    const freshBadge = document.createElement('span');
    freshBadge.className = 'ck-freshness';
    freshBadge.setAttribute('data-state', freshness.state);
    freshBadge.textContent =
      freshness.state === 'seen'
        ? 'Seen'
        : freshness.state === 'changed'
          ? 'Changed since last read'
          : 'Unread';

    meta.append(titleEl, freshBadge);

    const controls = document.createElement('div');
    controls.className = 'ck-reader-controls';

    const seg = document.createElement('div');
    seg.className = 'ck-seg';
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', 'Reading density');

    const scanBtn = document.createElement('button');
    scanBtn.type = 'button';
    scanBtn.className = 'ck-seg-btn';
    scanBtn.setAttribute('data-mode', 'scan');
    scanBtn.setAttribute('aria-pressed', mode === 'scan' ? 'true' : 'false');
    scanBtn.textContent = pct > 0 ? `Scan (${pct}% shorter)` : 'Scan';
    scanBtn.addEventListener('click', () => {
      mode = 'scan';
      render();
    });

    const fullBtn = document.createElement('button');
    fullBtn.type = 'button';
    fullBtn.className = 'ck-seg-btn';
    fullBtn.setAttribute('data-mode', 'full');
    fullBtn.setAttribute('aria-pressed', mode === 'full' ? 'true' : 'false');
    fullBtn.textContent = 'Full';
    fullBtn.addEventListener('click', () => {
      mode = 'full';
      render();
    });

    seg.append(scanBtn, fullBtn);

    const markSeenBtn = document.createElement('button');
    markSeenBtn.type = 'button';
    markSeenBtn.className = 'btn';
    markSeenBtn.setAttribute('data-action', 'mark-seen');
    markSeenBtn.textContent = freshness.state === 'seen' ? 'Seen' : 'Mark seen';
    markSeenBtn.disabled = freshness.state === 'seen';
    markSeenBtn.addEventListener('click', () => {
      markSeen();
    });

    controls.append(seg, markSeenBtn);
    toolbar.append(meta, controls);
    root.appendChild(toolbar);

    // Blocks
    const blocksWrap = document.createElement('div');
    blocksWrap.className = 'ck-reader-blocks';

    for (const block of currentDoc.blocks || []) {
      const blockEl = document.createElement('article');
      blockEl.className = 'ck-reader-block';
      blockEl.setAttribute('data-block-id', block.id);

      const head = document.createElement('div');
      head.className = 'ck-reader-block-head';

      const heading = document.createElement('h4');
      heading.className = 'ck-reader-block-heading';
      heading.textContent = block.heading || block.id;

      const annotateBtn = document.createElement('button');
      annotateBtn.type = 'button';
      annotateBtn.className = 'btn btn-ghost ck-reader-annotate-btn';
      annotateBtn.textContent = openComposerBlockId === block.id ? 'Cancel' : 'Annotate';
      annotateBtn.addEventListener('click', () => {
        openComposerBlockId = openComposerBlockId === block.id ? null : block.id;
        render();
      });

      head.append(heading, annotateBtn);

      const textEl = document.createElement('p');
      textEl.className = 'ck-reader-block-text';
      textEl.textContent = mode === 'scan' ? (block.summary || block.full || '') : (block.full || block.summary || '');

      blockEl.append(head, textEl);

      // Existing annotations for this block
      const blockAnns = annotations.filter((a) => a.blockId === block.id);
      if (blockAnns.length) {
        const chips = document.createElement('div');
        chips.className = 'ck-reader-chips';
        for (const ann of blockAnns) {
          const chip = document.createElement('span');
          chip.className = 'ck-chip';
          chip.setAttribute('data-type', ann.type);
          chip.setAttribute('data-annotation-id', ann.id);

          const label = document.createElement('span');
          label.textContent = formatDirective(ann.type, ann.text);

          const rm = document.createElement('button');
          rm.type = 'button';
          rm.className = 'ck-chip-remove';
          rm.setAttribute('aria-label', 'Remove annotation');
          rm.textContent = '×';
          rm.addEventListener('click', () => {
            const next = getDocAnnotations().filter((item) => item.id !== ann.id);
            setDocAnnotations(next);
            render();
          });

          chip.append(label, rm);
          chips.appendChild(chip);
        }
        blockEl.appendChild(chips);
      }

      // Inline composer
      if (openComposerBlockId === block.id) {
        const form = document.createElement('form');
        form.className = 'ck-composer';

        const select = document.createElement('select');
        select.setAttribute('aria-label', 'Annotation type');
        for (const opt of [
          { value: 'directive', label: 'Directive (( ... ))' },
          { value: 'freeze', label: 'Freeze [FREEZE: ...]' },
          { value: 'question', label: 'Question [? ...]' },
        ]) {
          const o = document.createElement('option');
          o.value = opt.value;
          o.textContent = opt.label;
          select.appendChild(o);
        }

        const input = document.createElement('input');
        input.type = 'text';
        input.placeholder = 'Write a directive, freeze, or question...';
        input.required = true;

        const saveBtn = document.createElement('button');
        saveBtn.type = 'submit';
        saveBtn.className = 'btn btn-primary';
        saveBtn.textContent = 'Save';

        form.addEventListener('submit', (event) => {
          event.preventDefault();
          const text = input.value.trim();
          if (!text) return;
          const next = [
            ...getDocAnnotations(),
            {
              id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              blockId: block.id,
              blockHeading: block.heading || block.id,
              type: select.value,
              text,
              createdAt: new Date().toISOString(),
            },
          ];
          setDocAnnotations(next);
          openComposerBlockId = null;
          emitToast('Annotation saved', formatDirective(select.value, text), 'pos');
          render();
        });

        form.append(select, input, saveBtn);
        blockEl.appendChild(form);
        queueMicrotask(() => input.focus());
      }

      blocksWrap.appendChild(blockEl);
    }

    root.appendChild(blocksWrap);

    // Export / Agent Handoff bar
    const handoffBar = document.createElement('div');
    handoffBar.className = 'ck-handoff-bar';

    const countInfo = document.createElement('span');
    countInfo.className = 'badge tnum';
    countInfo.textContent = `${annotations.length} annotation${annotations.length === 1 ? '' : 's'} · hash ${freshness.hash.slice(0, 8)}`;

    const actions = document.createElement('div');
    actions.className = 'ck-handoff-actions';

    const mdPayload = exportAnnotationsMarkdown({
      docId: currentDoc.id,
      title: currentDoc.title,
      contentHash: freshness.hash,
      annotations,
    });
    const jsonPayload = exportAnnotationsJSON({
      docId: currentDoc.id,
      title: currentDoc.title,
      contentHash: freshness.hash,
      annotations,
    });

    // Live handoff preview disclosure (created before buttons so fallback can reveal it)
    const details = document.createElement('details');
    details.className = 'disclosure';
    const summary = document.createElement('summary');
    summary.textContent = 'Agent Handoff Payload Preview';
    const body = document.createElement('div');
    body.className = 'disclosure-body';
    const pre = document.createElement('pre');
    pre.className = 'ck-handoff-pre';
    pre.textContent = mdPayload;
    body.appendChild(pre);
    details.append(summary, body);

    const copyMdBtn = document.createElement('button');
    copyMdBtn.type = 'button';
    copyMdBtn.className = 'btn';
    copyMdBtn.textContent = 'Copy Markdown';
    copyMdBtn.addEventListener('click', async () => {
      pre.textContent = mdPayload;
      const copied = await copyText(mdPayload);
      if (typeof onExport === 'function') {
        onExport({ format: 'markdown', payload: mdPayload, copied });
      }
      if (copied) {
        emitToast('Copied Markdown', 'Agent handoff copied to clipboard.', 'pos');
      } else {
        details.open = true;
        emitToast('Clipboard unavailable', 'Markdown handoff opened below for manual copy.', 'warn');
      }
    });

    const copyJsonBtn = document.createElement('button');
    copyJsonBtn.type = 'button';
    copyJsonBtn.className = 'btn btn-primary';
    copyJsonBtn.textContent = 'Copy JSON';
    copyJsonBtn.addEventListener('click', async () => {
      pre.textContent = jsonPayload;
      const copied = await copyText(jsonPayload);
      if (typeof onExport === 'function') {
        onExport({ format: 'json', payload: jsonPayload, copied });
      }
      if (copied) {
        emitToast('Copied JSON', 'Structured handoff copied to clipboard.', 'pos');
      } else {
        details.open = true;
        emitToast('Clipboard unavailable', 'JSON handoff opened below for manual copy.', 'warn');
      }
    });

    actions.append(copyMdBtn, copyJsonBtn);
    handoffBar.append(countInfo, actions);
    root.appendChild(handoffBar);
    root.appendChild(details);

    container.appendChild(root);
  }

  function markSeen() {
    const hash = hashContent(serializeDocContent(currentDoc));
    persisted.seenMap[currentDoc.id] = {
      hash,
      seenAt: new Date().toISOString(),
    };
    savePersisted();
    emitToast('Marked as seen', `Recorded content hash ${hash.slice(0, 8)}.`, 'pos');
    render();
  }

  function updateDoc(nextDoc) {
    currentDoc = nextDoc;
    openComposerBlockId = null;
    render();
  }

  render();

  return {
    render,
    markSeen,
    updateDoc,
    getState() {
      return {
        mode,
        freshness: getFreshness(),
        annotations: getDocAnnotations(),
      };
    },
    destroy() {
      if (container) {
        container.innerHTML = '';
      }
    },
  };
}
