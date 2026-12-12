/* @craft-kit/primitives v0.3 — Portalled Modal (interruptible @starting-style) & Sonner-principle Toast Manager */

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

function isMotionOff() {
  if (typeof document === 'undefined' || !document.documentElement) return true;
  return document.documentElement.getAttribute('data-motion') === 'off';
}

function setContent(target, content) {
  target.innerHTML = '';
  if (content == null) return;
  if (typeof content === 'string') {
    target.innerHTML = content;
  } else if (typeof Node !== 'undefined' && content instanceof Node) {
    target.appendChild(content);
  } else if (Array.isArray(content)) {
    for (const item of content) {
      if (typeof item === 'string') {
        target.appendChild(document.createTextNode(item));
      } else if (typeof Node !== 'undefined' && item instanceof Node) {
        target.appendChild(item);
      }
    }
  }
}

export function createPortalModal({
  title = '',
  body = '',
  footer = null,
  size = 'md',
  onClose,
} = {}) {
  let isOpen = false;
  let closeTimer = null;
  let previouslyFocused = null;
  let backdrop = null;
  let modal = null;
  let bodyEl = null;

  function ensureDom() {
    if (backdrop || typeof document === 'undefined') return;

    backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.hidden = true;
    backdrop.setAttribute('data-ck-portal-modal', 'true');

    modal = document.createElement('div');
    modal.className = 'modal';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('data-size', size);

    const header = document.createElement('div');
    header.className = 'modal-header';

    const titleEl = document.createElement('h2');
    titleEl.className = 'modal-title';
    titleEl.textContent = title;

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'btn btn-ghost';
    closeBtn.textContent = 'Close';
    closeBtn.setAttribute('aria-label', 'Close modal');
    closeBtn.addEventListener('click', close);

    header.append(titleEl, closeBtn);

    bodyEl = document.createElement('div');
    bodyEl.className = 'modal-body';
    setContent(bodyEl, body);

    modal.append(header, bodyEl);

    if (footer !== null) {
      const footerEl = document.createElement('div');
      footerEl.className = 'modal-footer';
      setContent(footerEl, footer);
      modal.appendChild(footerEl);
    }

    backdrop.appendChild(modal);
    // Always portal directly to document.body to stay immune to ancestor stacking contexts.
    document.body.appendChild(backdrop);

    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) {
        close();
      }
    });

    modal.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
        return;
      }
      if (event.key === 'Tab') {
        const focusables = getFocusable(modal);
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
  }

  function open() {
    ensureDom();
    if (!backdrop) return;
    if (closeTimer !== null) {
      clearTimeout(closeTimer);
      closeTimer = null;
      backdrop.removeAttribute('data-state');
    }
    if (isOpen) return;
    previouslyFocused = document.activeElement;
    isOpen = true;
    backdrop.removeAttribute('data-state');
    backdrop.hidden = false;
    const focusables = getFocusable(modal);
    if (focusables[0]) {
      focusables[0].focus();
    }
  }

  function finishClose() {
    if (!backdrop) return;
    backdrop.hidden = true;
    backdrop.removeAttribute('data-state');
    if (previouslyFocused && typeof previouslyFocused.focus === 'function') {
      previouslyFocused.focus();
    }
    previouslyFocused = null;
    if (typeof onClose === 'function') {
      onClose();
    }
  }

  function close() {
    if (!backdrop || !isOpen) return;
    isOpen = false;
    if (closeTimer !== null) {
      clearTimeout(closeTimer);
      closeTimer = null;
    }
    if (isMotionOff()) {
      finishClose();
      return;
    }
    backdrop.setAttribute('data-state', 'closing');
    closeTimer = setTimeout(() => {
      closeTimer = null;
      finishClose();
    }, 150);
  }

  return {
    open,
    close,
    setBody(nextBody) {
      ensureDom();
      if (bodyEl) {
        setContent(bodyEl, nextBody);
      }
    },
    destroy() {
      if (closeTimer !== null) {
        clearTimeout(closeTimer);
        closeTimer = null;
      }
      if (backdrop && backdrop.parentNode) {
        backdrop.parentNode.removeChild(backdrop);
      }
      backdrop = null;
      modal = null;
      bodyEl = null;
      isOpen = false;
    },
  };
}

export function createToastManager({
  maxVisible = 4,
  defaultDuration = 3600,
} = {}) {
  let stackEl = null;
  let seq = 0;
  let isPaused = false;
  let visibilityBound = false;
  const active = new Map();

  function pauseEntry(entry) {
    if (!entry || entry.closing || entry.timer === null) return;
    clearTimeout(entry.timer);
    entry.timer = null;
    if (entry.startedAt !== null) {
      entry.remainingMs = Math.max(0, entry.remainingMs - (Date.now() - entry.startedAt));
      entry.startedAt = null;
    }
  }

  function resumeEntry(entry) {
    if (!entry || entry.closing || isPaused) return;
    if (entry.timer !== null || !Number.isFinite(entry.remainingMs) || entry.remainingMs <= 0) return;
    entry.startedAt = Date.now();
    entry.timer = setTimeout(() => {
      entry.timer = null;
      dismiss(entry.id);
    }, entry.remainingMs);
  }

  function pauseAll() {
    if (isPaused) return;
    isPaused = true;
    for (const entry of active.values()) pauseEntry(entry);
  }

  function resumeAll() {
    if (!isPaused) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    isPaused = false;
    for (const entry of active.values()) resumeEntry(entry);
  }

  function onVisibilityChange() {
    if (typeof document === 'undefined') return;
    if (document.hidden) pauseAll();
    else resumeAll();
  }

  function ensureStack() {
    if (stackEl || typeof document === 'undefined') return;
    stackEl = document.createElement('div');
    stackEl.className = 'ck-toast-stack';
    stackEl.setAttribute('role', 'region');
    stackEl.setAttribute('aria-live', 'polite');
    stackEl.setAttribute('aria-label', 'Notifications');
    stackEl.addEventListener('mouseenter', pauseAll);
    stackEl.addEventListener('mouseleave', resumeAll);
    stackEl.addEventListener('focusin', pauseAll);
    stackEl.addEventListener('focusout', (event) => {
      if (!stackEl || !stackEl.contains(event.relatedTarget)) {
        resumeAll();
      }
    });
    document.body.appendChild(stackEl);
    if (!visibilityBound) {
      document.addEventListener('visibilitychange', onVisibilityChange);
      visibilityBound = true;
    }
  }

  function attachSwipeDismiss(toastEl, id) {
    let activePointerId = null;
    let startX = 0;
    let startTime = 0;
    let dx = 0;

    toastEl.addEventListener('pointerdown', (event) => {
      if (activePointerId !== null) return;
      if (event.target.closest('button')) return;
      activePointerId = event.pointerId;
      startX = event.clientX;
      startTime = Date.now();
      dx = 0;
      toastEl.style.transition = 'none';
      if (typeof toastEl.setPointerCapture === 'function') {
        try { toastEl.setPointerCapture(event.pointerId); } catch { /* ignore */ }
      }
    });

    toastEl.addEventListener('pointermove', (event) => {
      if (event.pointerId !== activePointerId) return;
      dx = event.clientX - startX;
      toastEl.style.transform = `translate3d(${Math.round(dx)}px, 0, 0)`;
      toastEl.style.opacity = String(Math.max(0.25, 1 - Math.abs(dx) / 260));
    });

    function finishSwipe(event) {
      if (event.pointerId !== activePointerId) return;
      activePointerId = null;
      const elapsed = Math.max(1, Date.now() - startTime);
      const velocity = Math.abs(dx) / elapsed;
      if (Math.abs(dx) >= 60 || velocity > 0.11) {
        const dir = dx >= 0 ? 110 : -110;
        toastEl.style.transition = 'transform 180ms var(--ease-out), opacity 180ms var(--ease-out)';
        toastEl.style.transform = `translate3d(${dir}%, 0, 0)`;
        toastEl.style.opacity = '0';
        dismiss(id);
      } else {
        toastEl.style.transition = '';
        toastEl.style.transform = '';
        toastEl.style.opacity = '';
      }
    }

    toastEl.addEventListener('pointerup', finishSwipe);
    toastEl.addEventListener('pointercancel', finishSwipe);
  }

  function removeEntryNow(entry) {
    if (entry.timer !== null) {
      clearTimeout(entry.timer);
      entry.timer = null;
    }
    if (entry.exitTimer !== null) {
      clearTimeout(entry.exitTimer);
      entry.exitTimer = null;
    }
    if (entry.el && entry.el.parentNode) {
      entry.el.parentNode.removeChild(entry.el);
    }
    active.delete(entry.id);
  }

  function dismiss(id, { immediate = false } = {}) {
    const entry = active.get(id);
    if (!entry) return;
    if (entry.timer !== null) {
      clearTimeout(entry.timer);
      entry.timer = null;
    }
    if (immediate || isMotionOff()) {
      removeEntryNow(entry);
      return;
    }
    if (entry.closing) return;
    entry.closing = true;
    entry.el.setAttribute('data-state', 'closing');
    entry.exitTimer = setTimeout(() => {
      removeEntryNow(entry);
    }, 185);
  }

  function show({
    title = '',
    message = '',
    tone = 'info',
    duration = defaultDuration,
  } = {}) {
    ensureStack();
    const id = `ck-toast-${++seq}`;
    if (!stackEl) return id;

    while (active.size >= maxVisible) {
      const oldestId = active.keys().next().value;
      dismiss(oldestId, { immediate: true });
    }

    const toastEl = document.createElement('div');
    toastEl.className = 'ck-toast';
    toastEl.setAttribute('role', 'status');
    toastEl.setAttribute('data-tone', tone);
    toastEl.setAttribute('data-toast-id', id);

    const body = document.createElement('div');
    body.className = 'ck-toast-body';

    if (title) {
      const titleEl = document.createElement('div');
      titleEl.className = 'ck-toast-title';
      titleEl.textContent = title;
      body.appendChild(titleEl);
    }

    if (message) {
      const msgEl = document.createElement('div');
      msgEl.className = 'ck-toast-msg';
      msgEl.textContent = message;
      body.appendChild(msgEl);
    }

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ck-toast-dismiss';
    closeBtn.setAttribute('aria-label', 'Dismiss notification');
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => dismiss(id));

    toastEl.append(body, closeBtn);
    attachSwipeDismiss(toastEl, id);
    stackEl.appendChild(toastEl);

    const entry = {
      id,
      el: toastEl,
      timer: null,
      exitTimer: null,
      closing: false,
      startedAt: null,
      remainingMs: typeof duration === 'number' && duration > 0 ? duration : 0,
    };
    active.set(id, entry);
    resumeEntry(entry);
    return id;
  }

  function clear() {
    for (const id of Array.from(active.keys())) {
      dismiss(id, { immediate: true });
    }
  }

  return {
    show,
    dismiss,
    clear,
    pauseAll,
    resumeAll,
    destroy() {
      clear();
      if (visibilityBound && typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
        visibilityBound = false;
      }
      if (stackEl && stackEl.parentNode) {
        stackEl.parentNode.removeChild(stackEl);
      }
      stackEl = null;
    },
  };
}
