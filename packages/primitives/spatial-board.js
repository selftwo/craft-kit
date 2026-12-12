/* @craft-kit/primitives v0.3 — Lanes | Spatial Canvas Pinboard (compositor translate3d + rubber-band drag) */

export const CARD_KINDS = Object.freeze(['prose', 'quote', 'question', 'figure']);
export const CARD_STAGES = Object.freeze(['idea', 'sketched', 'final']);

export function nextCardStage(stage) {
  const idx = CARD_STAGES.indexOf(stage);
  return CARD_STAGES[(idx + 1 + CARD_STAGES.length) % CARD_STAGES.length];
}

export function rubberband(over, dim, c = 0.55) {
  if (!Number.isFinite(over) || !Number.isFinite(dim) || dim <= 0) return 0;
  return (over * dim * c) / (dim + c * Math.abs(over));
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

function normalizeCard(card, index = 0) {
  const kind = CARD_KINDS.includes(card?.kind) ? card.kind : 'prose';
  const stage = CARD_STAGES.includes(card?.stage) ? card.stage : 'idea';
  return {
    id: String(card?.id || `card-${Date.now()}-${index}`),
    title: String(card?.title || 'Untitled card').trim(),
    body: String(card?.body || '').trim(),
    kind,
    stage,
    x: Number.isFinite(card?.x) ? Math.max(8, Math.round(card.x)) : 20 + (index % 3) * 268,
    y: Number.isFinite(card?.y) ? Math.max(44, Math.round(card.y)) : 64 + Math.floor(index / 3) * 168,
  };
}

function normalizeSection(sec, index = 0) {
  return {
    id: String(sec?.id || `sec-${Date.now()}-${index}`),
    title: String(sec?.title || 'Untitled Section').trim(),
    x: Number.isFinite(sec?.x) ? Math.max(8, Math.round(sec.x)) : 20 + index * 320,
    y: Number.isFinite(sec?.y) ? Math.max(8, Math.round(sec.y)) : 16,
  };
}

export function createBoardStore({
  initialCards = [],
  initialSections = [],
  initialViewMode = 'lanes',
  storage,
  storageKey = 'craft-kit:spatial-board',
} = {}) {
  const store = getStorage(storage);

  function load() {
    try {
      const raw = store.getItem(storageKey);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  const saved = load();
  let state = {
    viewMode: ['lanes', 'canvas'].includes(saved?.viewMode) ? saved.viewMode : initialViewMode,
    cards: Array.isArray(saved?.cards)
      ? saved.cards.map(normalizeCard)
      : initialCards.map(normalizeCard),
    sections: Array.isArray(saved?.sections)
      ? saved.sections.map(normalizeSection)
      : initialSections.map(normalizeSection),
  };

  function persist() {
    try {
      store.setItem(storageKey, JSON.stringify(state));
    } catch {
      // Ignore quota errors.
    }
  }

  return {
    getState() {
      return {
        viewMode: state.viewMode,
        cards: state.cards.map((c) => ({ ...c })),
        sections: state.sections.map((s) => ({ ...s })),
      };
    },
    setViewMode(mode) {
      if (!['lanes', 'canvas'].includes(mode)) return this.getState();
      state = { ...state, viewMode: mode };
      persist();
      return this.getState();
    },
    addCard(cardInput) {
      const card = normalizeCard({
        id: cardInput?.id || `card-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        ...cardInput,
      }, state.cards.length);
      state = { ...state, cards: [...state.cards, card] };
      persist();
      return card;
    },
    updateCard(cardId, patch) {
      state = {
        ...state,
        cards: state.cards.map((c, idx) => (c.id === cardId ? normalizeCard({ ...c, ...patch, id: c.id }, idx) : c)),
      };
      persist();
      return state.cards.find((c) => c.id === cardId) || null;
    },
    moveCard(cardId, { stage, x, y } = {}) {
      const patch = {};
      if (stage && CARD_STAGES.includes(stage)) patch.stage = stage;
      if (Number.isFinite(x)) patch.x = Math.max(8, Math.round(x));
      if (Number.isFinite(y)) patch.y = Math.max(8, Math.round(y));
      return this.updateCard(cardId, patch);
    },
    cycleStage(cardId) {
      const card = state.cards.find((c) => c.id === cardId);
      if (!card) return null;
      return this.updateCard(cardId, { stage: nextCardStage(card.stage) });
    },
    deleteCard(cardId) {
      state = { ...state, cards: state.cards.filter((c) => c.id !== cardId) };
      persist();
    },
    addSection(secInput) {
      const sec = normalizeSection({
        id: secInput?.id || `sec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        ...secInput,
      }, state.sections.length);
      state = { ...state, sections: [...state.sections, sec] };
      persist();
      return sec;
    },
    moveSection(secId, { x, y } = {}) {
      state = {
        ...state,
        sections: state.sections.map((s) => (s.id === secId
          ? {
            ...s,
            x: Number.isFinite(x) ? Math.max(8, Math.round(x)) : s.x,
            y: Number.isFinite(y) ? Math.max(8, Math.round(y)) : s.y,
          }
          : s)),
      };
      persist();
      return state.sections.find((s) => s.id === secId) || null;
    },
    deleteSection(secId) {
      state = { ...state, sections: state.sections.filter((s) => s.id !== secId) };
      persist();
    },
    reset({ cards = initialCards, sections = initialSections } = {}) {
      state = {
        ...state,
        cards: cards.map(normalizeCard),
        sections: sections.map(normalizeSection),
      };
      persist();
      return this.getState();
    },
  };
}

const KIND_LABELS = Object.freeze({
  prose: 'Prose',
  quote: 'Quote',
  question: 'Question',
  figure: 'Figure',
});

const STAGE_LABELS = Object.freeze({
  idea: 'Idea',
  sketched: 'Sketched',
  final: 'Final',
});

function setTranslate(el, x, y, lifting = false) {
  el.style.transform = lifting
    ? `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0) scale(1.015)`
    : `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
}

export function createSpatialBoard({
  container,
  cards = [],
  sections = [],
  viewMode = 'lanes',
  storage,
  storageKey = 'craft-kit:spatial-board',
  onChange,
  onToast,
} = {}) {
  const board = createBoardStore({
    initialCards: cards,
    initialSections: sections,
    initialViewMode: viewMode,
    storage,
    storageKey,
  });

  let kindFilter = 'all';
  let composerOpen = false;
  let draggedCardId = null;

  function notify() {
    if (typeof onChange === 'function') {
      onChange(board.getState());
    }
  }

  function toast(title, message, tone = 'info') {
    if (typeof onToast === 'function') {
      onToast({ title, message, tone });
    }
  }

  function attachSpatialDrag(el, canvasEl, initialPos, onDrop) {
    let posX = initialPos.x;
    let posY = initialPos.y;
    let activePointerId = null;

    el.addEventListener('pointerdown', (event) => {
      if (activePointerId !== null) return;
      if (event.button !== undefined && event.button !== 0) return;
      if (event.target.closest('button, input, select, textarea')) return;
      event.preventDefault();

      activePointerId = event.pointerId;
      // Cache geometry once on pointerdown — zero layout reads inside pointermove
      const canvasRect = canvasEl.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      const canvasW = Math.max(1, canvasEl.clientWidth || canvasRect.width);
      const canvasH = Math.max(1, canvasEl.clientHeight || canvasRect.height);
      const maxX = Math.max(8, canvasW - el.offsetWidth - 8);
      const maxY = Math.max(8, canvasH - el.offsetHeight - 8);
      const offsetX = event.clientX - elRect.left;
      const offsetY = event.clientY - elRect.top;

      let clampedX = posX;
      let clampedY = posY;

      el.style.transition = 'none';
      el.setAttribute('data-dragging', 'true');
      setTranslate(el, posX, posY, true);
      if (typeof el.setPointerCapture === 'function') {
        try { el.setPointerCapture(event.pointerId); } catch { /* ignore */ }
      }

      function onMove(moveEvent) {
        if (moveEvent.pointerId !== activePointerId) return;
        const rawX = moveEvent.clientX - canvasRect.left - offsetX;
        const rawY = moveEvent.clientY - canvasRect.top - offsetY;

        let displayX = rawX;
        if (rawX < 8) displayX = 8 - rubberband(8 - rawX, canvasW);
        else if (rawX > maxX) displayX = maxX + rubberband(rawX - maxX, canvasW);

        let displayY = rawY;
        if (rawY < 8) displayY = 8 - rubberband(8 - rawY, canvasH);
        else if (rawY > maxY) displayY = maxY + rubberband(rawY - maxY, canvasH);

        clampedX = Math.min(maxX, Math.max(8, rawX));
        clampedY = Math.min(maxY, Math.max(8, rawY));
        setTranslate(el, displayX, displayY, true);
      }

      function finish(endEvent) {
        if (endEvent && endEvent.pointerId !== activePointerId) return;
        activePointerId = null;
        el.removeAttribute('data-dragging');
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', finish);
        window.removeEventListener('pointercancel', finish);

        posX = Math.round(clampedX);
        posY = Math.round(clampedY);
        el.style.transition = 'transform 220ms var(--ease-out)';
        setTranslate(el, posX, posY, false);

        const coordEl = el.querySelector('.ck-board-coord');
        if (coordEl) coordEl.textContent = `${posX}, ${posY}`;
        onDrop({ x: posX, y: posY });
      }

      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', finish);
      window.addEventListener('pointercancel', finish);
    });
  }

  function buildCardElement(card, inCanvas, canvasEl) {
    const el = document.createElement('article');
    el.className = inCanvas ? 'ck-board-card ck-board-card-spatial' : 'ck-board-card';
    el.setAttribute('data-card-id', card.id);
    el.setAttribute('data-kind', card.kind);
    el.setAttribute('data-stage', card.stage);

    if (inCanvas) {
      setTranslate(el, card.x, card.y, false);
      attachSpatialDrag(el, canvasEl, { x: card.x, y: card.y }, ({ x, y }) => {
        board.moveCard(card.id, { x, y });
        notify();
      });
    } else {
      el.draggable = true;
      el.addEventListener('dragstart', (event) => {
        draggedCardId = card.id;
        el.setAttribute('data-dragging', 'true');
        if (event.dataTransfer) {
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData('text/plain', card.id);
        }
      });
      el.addEventListener('dragend', () => {
        draggedCardId = null;
        el.removeAttribute('data-dragging');
      });
    }

    const head = document.createElement('div');
    head.className = 'ck-board-card-head';

    const kindBadge = document.createElement('span');
    kindBadge.className = 'ck-kind-pill';
    kindBadge.setAttribute('data-kind', card.kind);
    kindBadge.textContent = KIND_LABELS[card.kind] || card.kind;

    const stageBtn = document.createElement('button');
    stageBtn.type = 'button';
    stageBtn.className = 'ck-stage-btn';
    stageBtn.setAttribute('data-stage', card.stage);
    stageBtn.setAttribute('data-action', 'cycle-stage');
    stageBtn.title = `Cycle stage (${card.stage} -> ${nextCardStage(card.stage)})`;
    stageBtn.textContent = `${STAGE_LABELS[card.stage]} ->`;
    stageBtn.addEventListener('click', () => {
      const updated = board.cycleStage(card.id);
      if (updated) {
        notify();
        toast('Card stage updated', `"${updated.title}" -> ${STAGE_LABELS[updated.stage]}.`, 'pos');
        render();
      }
    });

    head.append(kindBadge, stageBtn);

    const title = document.createElement('h4');
    title.className = 'ck-board-card-title';
    title.textContent = card.title;

    const body = document.createElement('p');
    body.className = 'ck-board-card-body';
    body.textContent = card.body;

    const foot = document.createElement('div');
    foot.className = 'ck-board-card-foot';
    const coord = document.createElement('span');
    coord.className = 'ck-board-coord tnum';
    coord.textContent = inCanvas ? `${card.x}, ${card.y}` : card.stage;

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'ck-chip-remove';
    delBtn.setAttribute('aria-label', `Delete ${card.title}`);
    delBtn.textContent = '×';
    delBtn.addEventListener('click', () => {
      board.deleteCard(card.id);
      notify();
      render();
    });

    foot.append(coord, delBtn);
    el.append(head, title, body, foot);
    return el;
  }

  function render() {
    if (!container || typeof document === 'undefined') return;
    const state = board.getState();
    const visibleCards = kindFilter === 'all'
      ? state.cards
      : state.cards.filter((c) => c.kind === kindFilter);

    container.innerHTML = '';
    const root = document.createElement('div');
    root.className = 'ck-board';
    root.setAttribute('data-view-mode', state.viewMode);
    root.setAttribute('data-testid', 'spatial-board');

    // Toolbar
    const bar = document.createElement('div');
    bar.className = 'ck-board-bar';

    const modeSeg = document.createElement('div');
    modeSeg.className = 'ck-seg';
    modeSeg.setAttribute('role', 'group');
    modeSeg.setAttribute('aria-label', 'Board view mode');
    modeSeg.setAttribute('data-seg-count', '2');
    modeSeg.setAttribute('data-active-index', state.viewMode === 'canvas' ? '1' : '0');
    const modeThumb = document.createElement('span');
    modeThumb.className = 'ck-seg-thumb';
    modeThumb.setAttribute('aria-hidden', 'true');
    modeSeg.appendChild(modeThumb);
    for (const opt of [
      { id: 'lanes', label: 'Lanes' },
      { id: 'canvas', label: 'Spatial Canvas' },
    ]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ck-seg-btn';
      btn.setAttribute('data-board-mode', opt.id);
      btn.setAttribute('aria-pressed', state.viewMode === opt.id ? 'true' : 'false');
      btn.textContent = opt.label;
      btn.addEventListener('click', () => {
        board.setViewMode(opt.id);
        notify();
        render();
      });
      modeSeg.appendChild(btn);
    }

    const filterGroup = document.createElement('div');
    filterGroup.className = 'ck-board-filters';
    for (const key of ['all', ...CARD_KINDS]) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ck-signal-pill';
      btn.setAttribute('data-kind-filter', key);
      btn.setAttribute('aria-pressed', kindFilter === key ? 'true' : 'false');
      const count = key === 'all'
        ? state.cards.length
        : state.cards.filter((c) => c.kind === key).length;
      btn.innerHTML = `<span>${key === 'all' ? 'All' : KIND_LABELS[key]}</span><span class="ck-signal-count">${count}</span>`;
      btn.addEventListener('click', () => {
        kindFilter = key;
        render();
      });
      filterGroup.appendChild(btn);
    }

    const barActions = document.createElement('div');
    barActions.className = 'ck-board-actions';

    const addCardBtn = document.createElement('button');
    addCardBtn.type = 'button';
    addCardBtn.className = 'btn btn-primary';
    addCardBtn.setAttribute('data-action', 'toggle-composer');
    addCardBtn.textContent = composerOpen ? 'Close Form' : '+ Card';
    addCardBtn.addEventListener('click', () => {
      composerOpen = !composerOpen;
      render();
    });

    const addSecBtn = document.createElement('button');
    addSecBtn.type = 'button';
    addSecBtn.className = 'btn';
    addSecBtn.setAttribute('data-action', 'add-section');
    addSecBtn.textContent = '+ Section';
    addSecBtn.addEventListener('click', () => {
      const nextNum = state.sections.length + 1;
      board.addSection({
        title: `Section ${nextNum}`,
        x: 24 + ((nextNum - 1) % 3) * 290,
        y: 16,
      });
      if (state.viewMode !== 'canvas') {
        board.setViewMode('canvas');
      }
      notify();
      toast('Section added', `Placed floating header "Section ${nextNum}" on canvas.`, 'pos');
      render();
    });

    barActions.append(addCardBtn, addSecBtn);
    bar.append(modeSeg, filterGroup, barActions);
    root.appendChild(bar);

    if (composerOpen) {
      const form = document.createElement('form');
      form.className = 'ck-composer ck-board-composer';

      const kindSel = document.createElement('select');
      kindSel.setAttribute('aria-label', 'Card kind');
      for (const k of CARD_KINDS) {
        const o = document.createElement('option');
        o.value = k;
        o.textContent = KIND_LABELS[k];
        kindSel.appendChild(o);
      }

      const stageSel = document.createElement('select');
      stageSel.setAttribute('aria-label', 'Card stage');
      for (const s of CARD_STAGES) {
        const o = document.createElement('option');
        o.value = s;
        o.textContent = STAGE_LABELS[s];
        stageSel.appendChild(o);
      }

      const titleIn = document.createElement('input');
      titleIn.type = 'text';
      titleIn.placeholder = 'Card title...';
      titleIn.required = true;

      const bodyIn = document.createElement('input');
      bodyIn.type = 'text';
      bodyIn.placeholder = 'Concise note, quote, or open question...';

      const submitBtn = document.createElement('button');
      submitBtn.type = 'submit';
      submitBtn.className = 'btn btn-primary';
      submitBtn.textContent = 'Add Card';

      form.addEventListener('submit', (event) => {
        event.preventDefault();
        if (!titleIn.value.trim()) return;
        board.addCard({
          title: titleIn.value.trim(),
          body: bodyIn.value.trim(),
          kind: kindSel.value,
          stage: stageSel.value,
        });
        composerOpen = false;
        notify();
        toast('Card pinned', `Added "${titleIn.value.trim()}" (${KIND_LABELS[kindSel.value]}).`, 'pos');
        render();
      });

      form.append(kindSel, stageSel, titleIn, bodyIn, submitBtn);
      root.appendChild(form);
    }

    if (state.viewMode === 'lanes') {
      const lanes = document.createElement('div');
      lanes.className = 'ck-board-lanes';

      for (const stage of CARD_STAGES) {
        const lane = document.createElement('section');
        lane.className = 'ck-board-lane';
        lane.setAttribute('data-lane-stage', stage);

        const laneCards = visibleCards.filter((c) => c.stage === stage);

        const laneHead = document.createElement('div');
        laneHead.className = 'ck-board-lane-head';
        laneHead.innerHTML = `<span class="ck-board-lane-title">${STAGE_LABELS[stage]}</span><span class="badge tnum">${laneCards.length}</span>`;

        const laneList = document.createElement('div');
        laneList.className = 'ck-board-lane-list';

        lane.addEventListener('dragover', (event) => {
          event.preventDefault();
          lane.setAttribute('data-drop-target', 'true');
        });
        lane.addEventListener('dragleave', () => {
          lane.removeAttribute('data-drop-target');
        });
        lane.addEventListener('drop', (event) => {
          event.preventDefault();
          lane.removeAttribute('data-drop-target');
          const id = draggedCardId || event.dataTransfer?.getData('text/plain');
          if (!id) return;
          board.moveCard(id, { stage });
          notify();
          render();
        });

        for (const card of laneCards) {
          laneList.appendChild(buildCardElement(card, false, null));
        }
        if (!laneCards.length) {
          const empty = document.createElement('div');
          empty.className = 'ck-board-empty';
          empty.textContent = `Drop cards into ${STAGE_LABELS[stage]}`;
          laneList.appendChild(empty);
        }

        lane.append(laneHead, laneList);
        lanes.appendChild(lane);
      }

      root.appendChild(lanes);
    } else {
      const canvas = document.createElement('div');
      canvas.className = 'ck-board-canvas';
      canvas.setAttribute('aria-label', 'Spatial canvas pinboard');

      for (const sec of state.sections) {
        const headerEl = document.createElement('div');
        headerEl.className = 'ck-board-section';
        headerEl.setAttribute('data-section-id', sec.id);
        setTranslate(headerEl, sec.x, sec.y, false);

        const label = document.createElement('span');
        label.className = 'ck-board-section-label';
        label.textContent = sec.title;

        const rmBtn = document.createElement('button');
        rmBtn.type = 'button';
        rmBtn.className = 'ck-chip-remove';
        rmBtn.setAttribute('aria-label', `Remove ${sec.title}`);
        rmBtn.textContent = '×';
        rmBtn.addEventListener('click', () => {
          board.deleteSection(sec.id);
          notify();
          render();
        });

        headerEl.append(label, rmBtn);
        attachSpatialDrag(headerEl, canvas, { x: sec.x, y: sec.y }, ({ x, y }) => {
          board.moveSection(sec.id, { x, y });
          notify();
        });
        canvas.appendChild(headerEl);
      }

      for (const card of visibleCards) {
        canvas.appendChild(buildCardElement(card, true, canvas));
      }

      root.appendChild(canvas);
    }

    container.appendChild(root);
  }

  render();

  return {
    render,
    getState: () => board.getState(),
    setViewMode(mode) {
      board.setViewMode(mode);
      notify();
      render();
    },
    addCard(cardInput) {
      const added = board.addCard(cardInput);
      notify();
      render();
      return added;
    },
    cycleStage(cardId) {
      const updated = board.cycleStage(cardId);
      notify();
      render();
      return updated;
    },
    moveCard(cardId, pos) {
      const updated = board.moveCard(cardId, pos);
      notify();
      render();
      return updated;
    },
    destroy() {
      if (container) container.innerHTML = '';
    },
  };
}
