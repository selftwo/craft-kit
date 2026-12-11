/* @craft-kit/primitives — Command Palette (fuzzy search, keyboard nav, portalled to body) */

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function mergeRanges(indices) {
  if (!indices.length) return [];
  const ranges = [];
  let start = indices[0];
  let end = start + 1;
  for (let i = 1; i < indices.length; i += 1) {
    if (indices[i] === end) {
      end += 1;
    } else {
      ranges.push([start, end]);
      start = indices[i];
      end = start + 1;
    }
  }
  ranges.push([start, end]);
  return ranges;
}

export function fuzzyScore(query, text) {
  const q = String(query ?? '').trim().toLowerCase();
  const raw = String(text ?? '');
  if (!q) {
    return { score: 1, ranges: [] };
  }
  const t = raw.toLowerCase();
  const matched = [];
  let qi = 0;
  let score = 0;
  let prevIdx = -2;

  for (let ti = 0; ti < t.length && qi < q.length; ti += 1) {
    if (t[ti] === q[qi]) {
      matched.push(ti);
      let bonus = 1;
      if (ti === prevIdx + 1) {
        bonus += 6;
      }
      if (ti === 0 || /[\s\-_/:.]/.test(raw[ti - 1])) {
        bonus += 5;
      }
      if (ti === qi) {
        bonus += 3;
      }
      score += bonus;
      prevIdx = ti;
      qi += 1;
    }
  }

  if (qi < q.length) {
    return { score: -1, ranges: [] };
  }

  if (t === q) {
    score += 40;
  } else if (t.startsWith(q)) {
    score += 18;
  }

  // Prefer tighter matches over long strings
  score -= Math.min(10, Math.floor((t.length - q.length) / 6));

  return {
    score: Math.max(1, score),
    ranges: mergeRanges(matched),
  };
}

export function highlightMatch(text, ranges = []) {
  const str = String(text ?? '');
  if (!ranges || !ranges.length) {
    return escapeHtml(str);
  }
  let out = '';
  let cursor = 0;
  for (const [start, end] of ranges) {
    if (start > cursor) {
      out += escapeHtml(str.slice(cursor, start));
    }
    out += `<mark>${escapeHtml(str.slice(start, end))}</mark>`;
    cursor = end;
  }
  if (cursor < str.length) {
    out += escapeHtml(str.slice(cursor));
  }
  return out;
}

export function createCommandPalette({
  commands = [],
  shortcut = 'Ctrl+K',
  placeholder = 'Search commands...',
  onSelect,
} = {}) {
  let commandList = Array.isArray(commands) ? [...commands] : [];
  let isOpen = false;
  let activeIndex = 0;
  let filtered = [];
  let previouslyFocused = null;
  let backdrop = null;
  let input = null;
  let listEl = null;

  function ensureDom() {
    if (backdrop || typeof document === 'undefined') return;

    backdrop = document.createElement('div');
    backdrop.className = 'ck-palette-backdrop';
    backdrop.hidden = true;
    backdrop.setAttribute('data-ck-palette', 'true');

    const dialog = document.createElement('div');
    dialog.className = 'ck-palette';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', 'Command Palette');

    const header = document.createElement('div');
    header.className = 'ck-palette-header';

    input = document.createElement('input');
    input.type = 'text';
    input.className = 'ck-palette-input';
    input.placeholder = placeholder;
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-expanded', 'true');

    const kbd = document.createElement('span');
    kbd.className = 'kbd';
    kbd.textContent = 'Esc';

    header.append(input, kbd);

    listEl = document.createElement('ul');
    listEl.className = 'ck-palette-list';
    listEl.setAttribute('role', 'listbox');

    const footer = document.createElement('div');
    footer.className = 'ck-palette-footer';
    footer.innerHTML =
      `<div class="ck-palette-hints">` +
      `<span><span class="kbd">↑</span> <span class="kbd">↓</span> Navigate</span>` +
      `<span><span class="kbd">Enter</span> Run</span>` +
      `<span><span class="kbd">Esc</span> Close</span>` +
      `</div>` +
      `<span><span class="kbd">${escapeHtml(shortcut)}</span></span>`;

    dialog.append(header, listEl, footer);
    backdrop.appendChild(dialog);
    document.body.appendChild(backdrop);

    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) {
        close();
      }
    });

    input.addEventListener('input', () => {
      activeIndex = 0;
      renderList();
    });

    input.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        if (filtered.length) {
          activeIndex = (activeIndex + 1) % filtered.length;
          updateSelection();
        }
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        if (filtered.length) {
          activeIndex = (activeIndex - 1 + filtered.length) % filtered.length;
          updateSelection();
        }
      } else if (event.key === 'Enter') {
        event.preventDefault();
        if (filtered[activeIndex]) {
          execute(filtered[activeIndex].cmd);
        }
      } else if (event.key === 'Escape') {
        event.preventDefault();
        close();
      }
    });
  }

  function computeFiltered(query) {
    const scored = [];
    for (const cmd of commandList) {
      const label = cmd.label || cmd.title || '';
      const keywords = Array.isArray(cmd.keywords) ? cmd.keywords.join(' ') : (cmd.description || '');
      const titleMatch = fuzzyScore(query, label);
      const extraMatch = keywords ? fuzzyScore(query, `${label} ${keywords}`) : { score: -1, ranges: [] };
      const bestScore = Math.max(titleMatch.score, extraMatch.score > 0 ? extraMatch.score - 2 : -1);
      if (bestScore > 0) {
        scored.push({
          cmd,
          score: bestScore,
          ranges: titleMatch.score > 0 ? titleMatch.ranges : [],
        });
      }
    }
    if (String(query).trim()) {
      scored.sort((a, b) => b.score - a.score);
    }
    return scored;
  }

  function renderList() {
    if (!listEl || !input) return;
    filtered = computeFiltered(input.value);
    if (activeIndex >= filtered.length) {
      activeIndex = 0;
    }

    listEl.innerHTML = '';
    if (!filtered.length) {
      const empty = document.createElement('li');
      empty.className = 'ck-palette-empty';
      empty.textContent = 'No matching commands.';
      listEl.appendChild(empty);
      return;
    }

    let lastGroup = null;
    filtered.forEach((entry, idx) => {
      const groupName = entry.cmd.group || null;
      if (groupName && groupName !== lastGroup) {
        lastGroup = groupName;
        const groupEl = document.createElement('li');
        groupEl.className = 'ck-palette-group';
        groupEl.setAttribute('role', 'presentation');
        groupEl.textContent = groupName;
        listEl.appendChild(groupEl);
      }

      const li = document.createElement('li');
      li.className = 'ck-palette-item';
      li.setAttribute('role', 'option');
      li.setAttribute('data-index', String(idx));
      li.setAttribute('aria-selected', idx === activeIndex ? 'true' : 'false');

      const main = document.createElement('div');
      main.className = 'ck-palette-item-main';

      const title = document.createElement('span');
      title.className = 'ck-palette-item-title';
      title.innerHTML = highlightMatch(entry.cmd.label || entry.cmd.title || '', entry.ranges);
      main.appendChild(title);

      if (entry.cmd.description) {
        const desc = document.createElement('span');
        desc.className = 'ck-palette-item-desc';
        desc.textContent = entry.cmd.description;
        main.appendChild(desc);
      }

      li.appendChild(main);

      if (entry.cmd.shortcut) {
        const sc = document.createElement('span');
        sc.className = 'kbd';
        sc.textContent = entry.cmd.shortcut;
        li.appendChild(sc);
      }

      li.addEventListener('mouseenter', () => {
        activeIndex = idx;
        updateSelection(false);
      });

      li.addEventListener('click', () => {
        execute(entry.cmd);
      });

      listEl.appendChild(li);
    });
  }

  function updateSelection(scroll = true) {
    if (!listEl) return;
    const items = listEl.querySelectorAll('.ck-palette-item');
    items.forEach((el) => {
      const idx = Number(el.getAttribute('data-index'));
      const selected = idx === activeIndex;
      el.setAttribute('aria-selected', selected ? 'true' : 'false');
      if (selected && scroll && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ block: 'nearest' });
      }
    });
  }

  function execute(cmd) {
    close();
    if (typeof cmd.action === 'function') {
      cmd.action(cmd);
    }
    if (typeof onSelect === 'function') {
      onSelect(cmd);
    }
  }

  function open() {
    ensureDom();
    if (!backdrop || isOpen) return;
    previouslyFocused = document.activeElement;
    isOpen = true;
    backdrop.hidden = false;
    input.value = '';
    activeIndex = 0;
    renderList();
    input.focus();
  }

  function close() {
    if (!backdrop || !isOpen) return;
    isOpen = false;
    backdrop.hidden = true;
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
    const key = (event.key || '').toLowerCase();
    if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && key === 'k') {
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
    setCommands(nextCommands) {
      commandList = Array.isArray(nextCommands) ? [...nextCommands] : [];
      if (isOpen) {
        renderList();
      }
    },
    destroy() {
      if (typeof window !== 'undefined') {
        window.removeEventListener('keydown', onGlobalKeydown);
      }
      if (backdrop && backdrop.parentNode) {
        backdrop.parentNode.removeChild(backdrop);
      }
      backdrop = null;
      input = null;
      listEl = null;
      isOpen = false;
    },
  };
}
