import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPrefsController } from '../packages/tokens/prefs.js';
import {
  highlightMarks,
  applyMarkDecision,
  diffWords,
  renderDiffHtml,
  CARD_KINDS,
  CARD_STAGES,
  nextCardStage,
  createBoardStore,
} from '../packages/primitives/index.js';

function mockStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

function mockRoot() {
  const attributes = {};
  return {
    attributes,
    dataset: {},
    setAttribute: (name, value) => { attributes[name] = value; },
  };
}

test('editorial themes paper and charcoal are valid and toggle pairwise without breaking light/dark', () => {
  const root = mockRoot();
  const prefs = createPrefsController({ storage: mockStorage(), root });
  assert.equal(prefs.set({ theme: 'paper' }).theme, 'paper');
  assert.equal(root.attributes['data-theme'], 'paper');
  assert.equal(prefs.toggle('theme').theme, 'charcoal');
  assert.equal(prefs.toggle('theme').theme, 'paper');
  assert.equal(prefs.set({ theme: 'light' }).theme, 'light');
  assert.equal(prefs.toggle('theme').theme, 'dark');
  assert.equal(prefs.toggle('theme').theme, 'light');
});

test('highlightMarks classifies Red, Blue, and Amber spans deterministically without overlap', () => {
  const sample = 'We should leverage this very lean kit in order to cut setup by 85% in Q2 2026. The owner must approve.';
  const marks = highlightMarks(sample);
  const tones = new Set(marks.map((m) => m.tone));
  assert.deepEqual([...tones].sort(), ['amber', 'blue', 'red']);

  const leverage = marks.find((m) => m.match === 'leverage');
  assert.equal(leverage.tone, 'red');
  assert.equal(leverage.suggestion, 'use');

  const metric = marks.find((m) => m.match === '85%');
  assert.equal(metric.tone, 'blue');

  const decision = marks.find((m) => m.match === 'must');
  assert.equal(decision.tone, 'amber');

  for (let i = 1; i < marks.length; i += 1) {
    assert.ok(marks[i].start >= marks[i - 1].end, 'marks must be non-overlapping and sorted');
  }
});

test('applyMarkDecision surgically rewrites accepted edits, trims cut fillers, and preserves rejected/kept text', () => {
  const text = 'Leverage a very clean spine.';
  const marks = highlightMarks(text);

  const acceptedCap = applyMarkDecision(text, marks[0], 'accept');
  assert.equal(acceptedCap.text, 'Use a very clean spine.');
  assert.equal(acceptedCap.status, 'accepted');

  const marks2 = highlightMarks(acceptedCap.text);
  const cutFiller = applyMarkDecision(acceptedCap.text, marks2[0], 'accept');
  assert.equal(cutFiller.text, 'Use a clean spine.');

  const rejected = applyMarkDecision(text, marks[0], 'reject');
  assert.equal(rejected.text, text);
  assert.equal(rejected.status, 'rejected');

  const kept = applyMarkDecision(text, marks[0], 'keep');
  assert.equal(kept.text, text);
  assert.equal(kept.status, 'kept');
});

test('diffWords computes inline word-level additions, deletions, and safe escaped HTML', () => {
  const same = diffWords('Paper and ink', 'Paper and ink');
  assert.deepEqual(same.stats, { added: 0, removed: 0, unchanged: 3 });

  const changed = diffWords('We leverage old <tools> now', 'We use warm <paper> now');
  assert.equal(changed.stats.added, 3);
  assert.equal(changed.stats.removed, 3);
  assert.equal(changed.stats.unchanged, 2);

  const html = renderDiffHtml(changed.ops);
  assert.match(html, /<del class="ck-wdiff-del">.*leverage.*<\/del>/);
  assert.match(html, /<ins class="ck-wdiff-add">.*&lt;paper&gt;.*<\/ins>/);
});

test('nextCardStage cycles idea -> sketched -> final -> idea across all card kinds', () => {
  assert.deepEqual(CARD_KINDS, ['prose', 'quote', 'question', 'figure']);
  assert.deepEqual(CARD_STAGES, ['idea', 'sketched', 'final']);
  assert.equal(nextCardStage('idea'), 'sketched');
  assert.equal(nextCardStage('sketched'), 'final');
  assert.equal(nextCardStage('final'), 'idea');
});

test('createBoardStore persists cards, stages, coordinates, sections, and viewMode through storage adapter', () => {
  const storage = mockStorage();
  const board = createBoardStore({
    storage,
    storageKey: 'test:board',
    initialSections: [{ id: 's1', title: 'I. Framing', x: 20, y: 16 }],
    initialCards: [{ id: 'c1', kind: 'quote', stage: 'idea', title: 'Anchor Quote', body: 'Exact proof.', x: 24, y: 80 }],
  });

  const cycled = board.cycleStage('c1');
  assert.equal(cycled.stage, 'sketched');
  board.moveCard('c1', { x: 240, y: 140 });
  const added = board.addCard({ kind: 'figure', stage: 'final', title: 'Fig 1', body: 'Bundle budget.' });
  const sec2 = board.addSection({ title: 'II. Proof', x: 320, y: 16 });
  board.moveSection(sec2.id, { x: 400, y: 24 });
  board.setViewMode('canvas');

  // Rehydrate from the same storage adapter to verify persistence
  const rehydrated = createBoardStore({ storage, storageKey: 'test:board' });
  const state = rehydrated.getState();
  assert.equal(state.viewMode, 'canvas');
  assert.equal(state.cards.length, 2);
  assert.equal(state.cards[0].stage, 'sketched');
  assert.equal(state.cards[0].x, 240);
  assert.equal(state.cards[1].id, added.id);
  assert.equal(state.cards[1].kind, 'figure');
  assert.equal(state.sections.length, 2);
  assert.equal(state.sections[1].x, 400);
});
