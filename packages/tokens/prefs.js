/* @craft-kit/tokens v0.3 — Preferences controller (Browser + Node compatible) */

export const DEFAULT_PREFS = Object.freeze({
  theme: 'light',
  density: 'comfortable',
  motion: 'on',
});

export const DENSITY_PROFILES = Object.freeze(['utility', 'vault', 'workspace']);
export const SURFACE_MODES = Object.freeze(['prosumer', 'enterprise']);

export const VALID_PREFS = Object.freeze({
  theme: Object.freeze(['light', 'dark', 'paper', 'charcoal']),
  density: Object.freeze(['comfortable', 'compact', 'utility', 'vault', 'workspace']),
  motion: Object.freeze(['on', 'off']),
});

const THEME_TOGGLE_PAIR = Object.freeze({
  light: 'dark',
  dark: 'light',
  paper: 'charcoal',
  charcoal: 'paper',
});

const DENSITY_TOGGLE_PAIR = Object.freeze({
  comfortable: 'compact',
  compact: 'comfortable',
  utility: 'vault',
  vault: 'workspace',
  workspace: 'utility',
});

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

export function getDefaultStorage() {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // Restricted storage contexts fall back to in-memory storage.
  }
  return createMemoryStorage();
}

function getDefaultRoot() {
  if (typeof document !== 'undefined' && document.documentElement) {
    return document.documentElement;
  }
  return null;
}

function sanitizePrefs(candidate, fallback) {
  const next = { ...fallback };
  if (!candidate || typeof candidate !== 'object') {
    return next;
  }
  for (const key of Object.keys(VALID_PREFS)) {
    const val = candidate[key];
    if (typeof val === 'string' && VALID_PREFS[key].includes(val)) {
      next[key] = val;
    }
  }
  return next;
}

function applyRootAttributes(root, prefs, surfaceMode) {
  if (!root) return;
  for (const key of Object.keys(VALID_PREFS)) {
    const value = prefs[key];
    if (typeof root.setAttribute === 'function') {
      root.setAttribute(`data-${key}`, value);
    }
    if (root.dataset && typeof root.dataset === 'object') {
      root.dataset[key] = value;
    }
  }
  if (surfaceMode && SURFACE_MODES.includes(surfaceMode)) {
    if (typeof root.setAttribute === 'function') {
      root.setAttribute('data-surface-mode', surfaceMode);
    }
    if (root.dataset && typeof root.dataset === 'object') {
      root.dataset.surfaceMode = surfaceMode;
    }
  }
}

function cancelDocumentAnimations(root) {
  const doc = (root && root.ownerDocument) || (typeof document !== 'undefined' ? document : null);
  if (doc && typeof doc.getAnimations === 'function') {
    try {
      for (const anim of doc.getAnimations()) {
        if (anim && typeof anim.cancel === 'function') {
          anim.cancel();
        }
      }
    } catch {
      // Ignore environments without Web Animations API support.
    }
  }
}

export function createPrefsController({
  storage = getDefaultStorage(),
  root = getDefaultRoot(),
  storageKey = 'craft-kit:prefs',
  surfaceMode: initialSurfaceMode = null,
  onChange,
} = {}) {
  const listeners = new Set();
  if (typeof onChange === 'function') {
    listeners.add(onChange);
  }

  let state = { ...DEFAULT_PREFS };
  let surfaceMode = SURFACE_MODES.includes(initialSurfaceMode) ? initialSurfaceMode : null;

  if (storage && typeof storage.getItem === 'function') {
    try {
      const raw = storage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        state = sanitizePrefs(parsed, DEFAULT_PREFS);
        if (parsed && SURFACE_MODES.includes(parsed.surfaceMode)) {
          surfaceMode = parsed.surfaceMode;
        }
      }
    } catch {
      state = { ...DEFAULT_PREFS };
    }
  }

  function persist() {
    if (storage && typeof storage.setItem === 'function') {
      try {
        const payload = surfaceMode ? { ...state, surfaceMode } : state;
        storage.setItem(storageKey, JSON.stringify(payload));
      } catch {
        // Ignore storage quota or serialization errors.
      }
    }
  }

  function applyAndNotify(prev, notify = true) {
    applyRootAttributes(root, state, surfaceMode);
    if (state.motion === 'off') {
      cancelDocumentAnimations(root);
    }
    if (!notify) return;
    const snapshot = { ...state };
    for (const fn of listeners) {
      fn(snapshot, prev);
    }
  }

  applyAndNotify({ ...state }, false);

  return {
    get() {
      return { ...state };
    },

    getSurfaceMode() {
      if (surfaceMode) return surfaceMode;
      return state.theme === 'paper' || state.theme === 'charcoal' ? 'prosumer' : 'enterprise';
    },

    setSurfaceMode(mode) {
      if (!SURFACE_MODES.includes(mode)) {
        return this.getSurfaceMode();
      }
      const prev = { ...state };
      const changed = surfaceMode !== mode;
      surfaceMode = mode;
      persist();
      applyAndNotify(prev, changed);
      return surfaceMode;
    },

    set(partial) {
      const prev = { ...state };
      const next = sanitizePrefs(partial, state);
      let modeChanged = false;
      if (partial && typeof partial === 'object' && SURFACE_MODES.includes(partial.surfaceMode)) {
        modeChanged = surfaceMode !== partial.surfaceMode;
        surfaceMode = partial.surfaceMode;
      }
      const changed = modeChanged || Object.keys(VALID_PREFS).some((k) => next[k] !== prev[k]);
      state = next;
      persist();
      applyAndNotify(prev, changed);
      return { ...state };
    },

    toggle(key) {
      const allowed = VALID_PREFS[key];
      if (!allowed) {
        return { ...state };
      }
      if (key === 'theme' && THEME_TOGGLE_PAIR[state.theme]) {
        return this.set({ theme: THEME_TOGGLE_PAIR[state.theme] });
      }
      if (key === 'density' && DENSITY_TOGGLE_PAIR[state.density]) {
        return this.set({ density: DENSITY_TOGGLE_PAIR[state.density] });
      }
      const idx = allowed.indexOf(state[key]);
      const nextValue = allowed[(idx + 1) % allowed.length];
      return this.set({ [key]: nextValue });
    },

    reset() {
      surfaceMode = null;
      return this.set({ ...DEFAULT_PREFS });
    },

    subscribe(fn) {
      if (typeof fn !== 'function') {
        return () => {};
      }
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
}
