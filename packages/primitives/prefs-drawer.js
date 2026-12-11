/* @craft-kit/primitives — DialKit Preferences Drawer (340px right slide-over, focus-trapped, portalled) */

function getFocusable(container) {
  if (!container) return [];
  const selector = [
    'button:not([disabled])',
    '[href]',
    'input:not([disabled])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])',
  ].join(',');
  return Array.from(container.querySelectorAll(selector));
}

export function createPrefsDrawer({
  prefs,
  title = 'Workspace Preferences',
  shortcuts = true,
  extraControls = [],
} = {}) {
  let isOpen = false;
  let previouslyFocused = null;
  let scrim = null;
  let drawer = null;
  let readoutEl = null;
  let unsubscribe = null;
  const segmentedButtons = new Map();

  function readTokenSnapshot() {
    const current = prefs && typeof prefs.get === 'function'
      ? prefs.get()
      : { theme: 'light', density: 'comfortable', motion: 'on' };

    let rowH = '--';
    let cellPy = '--';
    let agent = '--';
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      const style = window.getComputedStyle(document.documentElement);
      rowH = style.getPropertyValue('--row-h').trim() || '--';
      cellPy = style.getPropertyValue('--cell-py').trim() || '--';
      agent = style.getPropertyValue('--agent').trim() || '--';
    }
    return {
      '--row-h': rowH,
      '--cell-py': cellPy,
      '--agent': agent,
      'data-theme': current.theme,
      'data-density': current.density,
      'data-motion': current.motion,
    };
  }

  function syncUi() {
    if (!drawer) return;
    const current = prefs && typeof prefs.get === 'function'
      ? prefs.get()
      : { theme: 'light', density: 'comfortable', motion: 'on' };

    for (const [key, entries] of segmentedButtons.entries()) {
      for (const { value, btn } of entries) {
        btn.setAttribute('aria-pressed', current[key] === value ? 'true' : 'false');
      }
    }

    if (readoutEl) {
      const snapshot = readTokenSnapshot();
      readoutEl.innerHTML = '';
      for (const [k, v] of Object.entries(snapshot)) {
        const dt = document.createElement('dt');
        dt.textContent = k;
        const dd = document.createElement('dd');
        dd.textContent = v;
        readoutEl.append(dt, dd);
      }
    }
  }

  function makeSegmentedGroup(key, label, options) {
    const group = document.createElement('div');
    group.className = 'ck-drawer-group';

    const lbl = document.createElement('div');
    lbl.className = 'ck-drawer-label';
    lbl.textContent = label;

    const seg = document.createElement('div');
    seg.className = options.length > 2 ? 'ck-seg ck-seg-grid' : 'ck-seg';
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', label);

    const buttons = [];
    for (const opt of options) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ck-seg-btn';
      btn.textContent = opt.label;
      btn.setAttribute('data-pref-key', key);
      btn.setAttribute('data-pref-value', opt.value);
      btn.setAttribute('aria-pressed', 'false');
      btn.addEventListener('click', () => {
        if (prefs && typeof prefs.set === 'function') {
          prefs.set({ [key]: opt.value });
        }
        syncUi();
      });
      seg.appendChild(btn);
      buttons.push({ value: opt.value, btn });
    }
    segmentedButtons.set(key, buttons);
    group.append(lbl, seg);
    return group;
  }

  function ensureDom() {
    if (scrim || typeof document === 'undefined') return;

    scrim = document.createElement('div');
    scrim.className = 'ck-drawer-scrim';
    scrim.hidden = true;
    scrim.setAttribute('data-ck-prefs-drawer', 'true');

    drawer = document.createElement('aside');
    drawer.className = 'ck-drawer';
    drawer.setAttribute('role', 'dialog');
    drawer.setAttribute('aria-modal', 'true');
    drawer.setAttribute('aria-label', title);

    const header = document.createElement('div');
    header.className = 'ck-drawer-header';

    const heading = document.createElement('h2');
    heading.className = 'ck-drawer-title';
    heading.textContent = title;

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'btn btn-ghost';
    closeBtn.textContent = 'Close';
    closeBtn.setAttribute('aria-label', 'Close preferences drawer');
    closeBtn.addEventListener('click', close);

    header.append(heading, closeBtn);

    const body = document.createElement('div');
    body.className = 'ck-drawer-body';

    body.append(
      makeSegmentedGroup('theme', 'Theme', [
        { value: 'light', label: 'Light' },
        { value: 'dark', label: 'Dark' },
        { value: 'paper', label: 'Paper' },
        { value: 'charcoal', label: 'Charcoal' },
      ]),
      makeSegmentedGroup('density', 'Density', [
        { value: 'comfortable', label: 'Comfortable' },
        { value: 'compact', label: 'Compact' },
      ]),
      makeSegmentedGroup('motion', 'Motion', [
        { value: 'on', label: 'ON' },
        { value: 'off', label: 'OFF' },
      ]),
    );

    if (Array.isArray(extraControls) && extraControls.length) {
      for (const ctrl of extraControls) {
        const group = document.createElement('div');
        group.className = 'ck-drawer-group';
        if (ctrl.label) {
          const lbl = document.createElement('div');
          lbl.className = 'ck-drawer-label';
          lbl.textContent = ctrl.label;
          group.appendChild(lbl);
        }
        if (typeof ctrl.render === 'function') {
          const node = ctrl.render();
          if (node) group.appendChild(node);
        } else if (typeof ctrl.action === 'function') {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'btn';
          btn.textContent = ctrl.buttonText || ctrl.label || 'Run';
          btn.addEventListener('click', ctrl.action);
          group.appendChild(btn);
        }
        body.appendChild(group);
      }
    }

    const readoutGroup = document.createElement('div');
    readoutGroup.className = 'ck-drawer-group';
    const readoutLabel = document.createElement('div');
    readoutLabel.className = 'ck-drawer-label';
    readoutLabel.textContent = 'Active Tokens';
    readoutEl = document.createElement('dl');
    readoutEl.className = 'ck-token-readout';
    readoutGroup.append(readoutLabel, readoutEl);
    body.appendChild(readoutGroup);

    const footer = document.createElement('div');
    footer.className = 'ck-drawer-footer';

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'btn';
    resetBtn.textContent = 'Reset defaults';
    resetBtn.addEventListener('click', () => {
      if (prefs && typeof prefs.reset === 'function') {
        prefs.reset();
      }
      syncUi();
    });

    const hint = document.createElement('span');
    hint.className = 'kbd';
    hint.textContent = 'Ctrl+Shift+L';

    footer.append(resetBtn, hint);

    drawer.append(header, body, footer);
    scrim.appendChild(drawer);
    document.body.appendChild(scrim);

    scrim.addEventListener('click', (event) => {
      if (event.target === scrim) {
        close();
      }
    });

    drawer.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
        return;
      }
      if (event.key === 'Tab') {
        const focusables = getFocusable(drawer);
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    });

    if (prefs && typeof prefs.subscribe === 'function') {
      unsubscribe = prefs.subscribe(() => {
        syncUi();
      });
    }

    syncUi();
  }

  function open() {
    ensureDom();
    if (!scrim || isOpen) return;
    previouslyFocused = document.activeElement;
    isOpen = true;
    scrim.hidden = false;
    syncUi();
    const focusables = getFocusable(drawer);
    if (focusables[0]) {
      focusables[0].focus();
    }
  }

  function close() {
    if (!scrim || !isOpen) return;
    isOpen = false;
    scrim.hidden = true;
    if (previouslyFocused && typeof previouslyFocused.focus === 'function') {
      previouslyFocused.focus();
    }
    previouslyFocused = null;
  }

  function toggle() {
    if (isOpen) close();
    else open();
  }

  function onGlobalKeydown(event) {
    if (!shortcuts) return;
    const key = (event.key || '').toLowerCase();
    if ((event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey && key === 'l') {
      event.preventDefault();
      toggle();
    }
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', onGlobalKeydown);
  }

  return {
    open,
    close,
    toggle,
    destroy() {
      if (typeof window !== 'undefined') {
        window.removeEventListener('keydown', onGlobalKeydown);
      }
      if (unsubscribe) {
        unsubscribe();
        unsubscribe = null;
      }
      if (scrim && scrim.parentNode) {
        scrim.parentNode.removeChild(scrim);
      }
      segmentedButtons.clear();
      scrim = null;
      drawer = null;
      readoutEl = null;
      isOpen = false;
    },
  };
}
