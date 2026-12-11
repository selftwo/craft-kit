import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPrefsController } from '../packages/tokens/prefs.js';
import {
  fuzzyScore, highlightMatch, hashContent, computeFreshness, formatDirective,
  exportAnnotationsJSON, exportAnnotationsMarkdown, computeFirstDivergence,
} from '../packages/primitives/index.js';

const defaults = { theme: 'light', density: 'comfortable', motion: 'on' };

function mockStorage() {
  const items = new Map();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => items.set(key, String(value)),
    removeItem: (key) => items.delete(key),
  };
}

function mockRoot(animations = []) {
  const attributes = {};
  return {
    attributes,
    dataset: {},
    setAttribute: (name, value) => { attributes[name] = value; },
    ownerDocument: { getAnimations: () => animations },
  };
}

test('preferences apply defaults and accept only valid keys and values', () => {
  const root = mockRoot();
  const prefs = createPrefsController({ storage: mockStorage(), root });
  assert.deepEqual(prefs.get(), defaults);
  assert.deepEqual(root.dataset, defaults);
  assert.deepEqual(root.attributes, {
    'data-theme': 'light', 'data-density': 'comfortable', 'data-motion': 'on',
  });
  const compact = { ...defaults, density: 'compact' };
  assert.deepEqual(prefs.set({ density: 'compact', theme: 'neon', motion: false, other: 'ignored' }), compact);
  assert.deepEqual(prefs.set(null), compact);
  assert.deepEqual(prefs.set({ density: 'tiny' }), compact);
  assert.deepEqual(root.dataset, compact);
  assert.equal(root.attributes['data-density'], 'compact');
  assert.equal(root.attributes['data-other'], undefined);
});

test('each preference toggles both ways; unknown toggles do nothing and reset restores defaults', () => {
  const prefs = createPrefsController({ storage: mockStorage(), root: mockRoot() });
  for (const [key, alternate] of Object.entries({ theme: 'dark', density: 'compact', motion: 'off' })) {
    assert.equal(prefs.toggle(key)[key], alternate);
    assert.equal(prefs.toggle(key)[key], defaults[key]);
  }
  assert.deepEqual(prefs.toggle('missing'), defaults);
  prefs.set({ theme: 'dark', density: 'compact', motion: 'off' });
  assert.deepEqual(prefs.reset(), defaults);
});

test('subscriptions receive next and previous state once per change until unsubscribed', () => {
  const prefs = createPrefsController({ storage: mockStorage(), root: mockRoot() });
  const calls = [];
  const unsubscribe = prefs.subscribe((next, previous) => calls.push([next, previous]));
  prefs.set({ theme: 'dark' });
  prefs.set({ theme: 'dark', density: 'invalid' });
  assert.deepEqual(calls, [[{ ...defaults, theme: 'dark' }, defaults]]);
  unsubscribe();
  prefs.toggle('density');
  assert.equal(calls.length, 1);
});

test('a new controller loads saved preferences and applies them to its own root', () => {
  const storage = mockStorage();
  const first = createPrefsController({ storage, root: mockRoot() });
  const saved = { theme: 'dark', density: 'compact', motion: 'off' };
  first.set(saved);
  const secondRoot = mockRoot();
  const second = createPrefsController({ storage, root: secondRoot });
  assert.deepEqual(second.get(), saved);
  assert.deepEqual(secondRoot.dataset, saved);
  assert.equal(secondRoot.attributes['data-motion'], 'off');
});

test('turning motion off cancels every active animation', () => {
  const calls = [];
  const root = mockRoot([
    { playState: 'running', cancel: () => calls.push('transition') },
    { playState: 'running', cancel: () => calls.push('animation') },
  ]);
  const prefs = createPrefsController({ storage: mockStorage(), root });
  assert.deepEqual(calls, []);
  prefs.set({ motion: 'off' });
  assert.deepEqual(calls, ['transition', 'animation']);
  assert.equal(root.attributes['data-motion'], 'off');
});

test('fuzzyScore ranks exact matches over subsequences and returns mark ranges', () => {
  const exact = fuzzyScore(' DARK ', 'Dark');
  const scattered = fuzzyScore('dark', 'Do a riddle, okay');
  assert.deepEqual(exact.ranges, [[0, 4]]);
  assert.deepEqual(scattered.ranges, [[0, 1], [3, 4], [5, 6], [14, 15]]);
  assert.ok(exact.score > scattered.score && scattered.score > 0);
  assert.deepEqual(fuzzyScore('xyz', 'Dark'), { score: -1, ranges: [] });
  assert.deepEqual(fuzzyScore('', 'Dark'), { score: 1, ranges: [] });
});

test('highlightMatch marks each range and escapes matched and unmatched text', () => {
  assert.equal(highlightMatch('<A&B>', [[0, 1], [2, 4]]), '<mark>&lt;</mark>A<mark>&amp;B</mark>&gt;');
  assert.equal(highlightMatch('"unmarked"'), '&quot;unmarked&quot;');
});

test('hashContent is stable and freshness distinguishes unread, seen and changed', () => {
  const docId = 'brief';
  const content = 'hello';
  const hash = 'a430d84680aabd0b';
  const seenAt = '2026-01-01T00:00:00Z';
  const seenMap = { [docId]: { hash, seenAt } };
  assert.equal(hashContent(content), hash);
  assert.notEqual(hashContent('hello!'), hash);
  assert.deepEqual(computeFreshness({ docId, content }), { state: 'unread', hash, seenHash: null, seenAt: null });
  assert.deepEqual(computeFreshness({ docId, content, seenMap }), { state: 'seen', hash, seenHash: hash, seenAt });
  assert.deepEqual(computeFreshness({ docId, content: 'hello!', seenMap }), {
    state: 'changed', hash: hashContent('hello!'), seenHash: hash, seenAt,
  });
});

test('formatDirective trims text and preserves the three annotation formats', () => {
  assert.equal(formatDirective('directive', ' keep this '), '(( keep this ))');
  assert.equal(formatDirective('freeze', ' keep this '), '[FREEZE: keep this]');
  assert.equal(formatDirective('question', ' keep this? '), '[? keep this?]');
});

const handoff = {
  docId: 'brief', title: 'Build brief', contentHash: 'hash1',
  annotations: [
    { id: 'a1', blockId: 'intro', blockHeading: 'Introduction', type: 'directive', text: 'Keep it short' },
    { id: 'a2', blockId: 'conclusion', type: 'question', text: 'What changed?' },
  ],
};

test('JSON handoff includes document identity and block-scoped, formatted annotations', () => {
  assert.deepEqual(JSON.parse(exportAnnotationsJSON(handoff)), {
    schema: 'craft-kit.reader-handoff.v1', docId: 'brief', title: 'Build brief', contentHash: 'hash1',
    annotationCount: 2,
    annotations: [
      { ...handoff.annotations[0], formatted: '(( Keep it short ))', createdAt: null },
      { ...handoff.annotations[1], blockHeading: '', formatted: '[? What changed?]', createdAt: null },
    ],
  });
});

test('Markdown handoff shows the document, annotation count, and directives in block order', () => {
  assert.equal(exportAnnotationsMarkdown(handoff), [
    '# Reader Handoff: Build brief', '', '- Document ID: `brief`', '- Content Hash: `hash1`',
    '- Annotations: 2', '', '- **Introduction (`intro`)**: (( Keep it short ))',
    '- **`conclusion`**: [? What changed?]',
  ].join('\n'));
  assert.match(exportAnnotationsMarkdown(), /_No annotations recorded\._/);
});

test('first divergence ignores nested key order but identifies a changed field and missing tail', () => {
  const firstA = { data: { a: 1, b: [2, 3] } };
  const firstB = { data: { b: [2, 3], a: 1 } };
  const identical = computeFirstDivergence([firstA], [firstB]);
  assert.equal(identical.identical, true);
  assert.equal(identical.firstDivergenceIndex, -1);
  const differs = computeFirstDivergence([firstA, { status: 'ok' }, { status: 'ok' }], [firstB, { status: 'fail' }]);
  assert.equal(differs.identical, false);
  assert.equal(differs.firstDivergenceIndex, 1);
  assert.equal(differs.matchedCount, 1);
  assert.deepEqual(differs.rows.map(({ status }) => status), ['match', 'first-divergence', 'missing-b']);
  assert.deepEqual(differs.rows[1].deltaFields, ['status']);
});
