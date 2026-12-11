/* @craft-kit/tokens — Preferences controller (Browser + Node compatible) */

export const DEFAULT_PREFS = Object.freeze({
  theme: 'light',
  density: 'comfortable',
  motion: 'on',
});

export const VALID_PREFS = Object.freeze({
  theme: Object.freeze(['light', 'dark', 'paper', 'charcoal']),
  density: Object.freeze(['comfortable', 'compact']),
  motion: Object.freeze(['on', 'off']),
});

const THEME_TOGGLE_PAIR = Object.freeze({
  light: 'dark',
  dark: 'light',
  paper: 'charcoal',
  charcoal: 'paper',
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

function applyRootAttributes(root, prefs) {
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
  onChange,
} = {}) {
  const listeners = new Set();
  if (typeof onChange === 'function') {
    listeners.add(onChange);
  }

  let state = { ...DEFAULT_PREFS };

  if (storage && typeof storage.getItem === 'function') {
    try {
      const raw = storage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        state = sanitizePrefs(parsed, DEFAULT_PREFS);
      }
    } catch {
      state = { ...DEFAULT_PREFS };
    }
  }

  function persist() {
    if (storage && typeof storage.setItem === 'function') {
      try {
        storage.setItem(storageKey, JSON.stringify(state));
      } catch {
        // Ignore storage quota or serialization errors.
      }
    }
  }

  function applyAndNotify(prev, notify = true) {
    applyRootAttributes(root, state);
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

    set(partial) {
      const prev = { ...state };
      const next = sanitizePrefs(partial, state);
      const changed = Object.keys(VALID_PREFS).some((k) => next[k] !== prev[k]);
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
      const idx = allowed.indexOf(state[key]);
      const nextValue = allowed[(idx + 1) % allowed.length];
      return this.set({ [key]: nextValue });
    },

    reset() {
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
