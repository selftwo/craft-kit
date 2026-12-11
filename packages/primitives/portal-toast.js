/* @craft-kit/primitives — Portalled Modal (always mounted on document.body) and Toast Manager */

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
    if (!backdrop || isOpen) return;
    previouslyFocused = document.activeElement;
    isOpen = true;
    backdrop.hidden = false;
    const focusables = getFocusable(modal);
    if (focusables[0]) {
      focusables[0].focus();
    }
  }

  function close() {
    if (!backdrop || !isOpen) return;
    isOpen = false;
    backdrop.hidden = true;
    if (previouslyFocused && typeof previouslyFocused.focus === 'function') {
      previouslyFocused.focus();
    }
    previouslyFocused = null;
    if (typeof onClose === 'function') {
      onClose();
    }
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
  const active = new Map();

  function ensureStack() {
    if (stackEl || typeof document === 'undefined') return;
    stackEl = document.createElement('div');
    stackEl.className = 'ck-toast-stack';
    stackEl.setAttribute('role', 'region');
    stackEl.setAttribute('aria-live', 'polite');
    stackEl.setAttribute('aria-label', 'Notifications');
    document.body.appendChild(stackEl);
  }

  function dismiss(id) {
    const entry = active.get(id);
    if (!entry) return;
    if (entry.timer) {
      clearTimeout(entry.timer);
    }
    if (entry.el && entry.el.parentNode) {
      entry.el.parentNode.removeChild(entry.el);
    }
    active.delete(id);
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
      dismiss(oldestId);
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
    stackEl.appendChild(toastEl);

    let timer = null;
    if (typeof duration === 'number' && duration > 0) {
      timer = setTimeout(() => dismiss(id), duration);
    }

    active.set(id, { el: toastEl, timer });
    return id;
  }

  function clear() {
    for (const id of Array.from(active.keys())) {
      dismiss(id);
    }
  }

  return {
    show,
    dismiss,
    clear,
    destroy() {
      clear();
      if (stackEl && stackEl.parentNode) {
        stackEl.parentNode.removeChild(stackEl);
      }
      stackEl = null;
    },
  };
}
