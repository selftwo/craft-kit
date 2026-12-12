import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createPrefsController, DENSITY_PROFILES, SURFACE_MODES } from '../packages/tokens/index.js';
import {
  createConfirmButton,
  createDecisionCard,
  formatWordCount,
  rubberband,
} from '../packages/primitives/index.js';
import { analyzeQuality, analyzeSourceMetrics } from '../packages/harness/quality.mjs';

function makeTempRepo(t, files) {
  const dir = mkdtempSync(join(tmpdir(), 'craft-quality-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [name, content] of Object.entries(files)) {
    const abs = join(dir, name);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content);
  }
  return dir;
}

test('createConfirmButton arms on 1st click, confirms on 2nd click, and auto-disarms after timeout', async () => {
  let armed = 0;
  let disarmedReason = null;
  let confirmed = 0;

  const btn = createConfirmButton({
    armDurationMs: 40,
    onArm: () => { armed += 1; },
    onDisarm: (reason) => { disarmedReason = reason; },
    onConfirm: () => { confirmed += 1; },
  });

  assert.equal(btn.getState(), 'idle');
  assert.equal(btn.click(), 'armed');
  assert.equal(btn.isArmed(), true);
  assert.equal(armed, 1);
  assert.equal(confirmed, 0);

  // Wait for auto-disarm
  await new Promise((r) => setTimeout(r, 70));
  assert.equal(btn.getState(), 'idle');
  assert.equal(disarmedReason, 'timeout');
  assert.equal(confirmed, 0);

  // Arm again, then confirm with 2nd click
  btn.click();
  assert.equal(btn.isArmed(), true);
  assert.equal(btn.click(), 'confirmed');
  assert.equal(confirmed, 1);
  assert.equal(btn.getState(), 'idle');
  btn.destroy();
});

test('createDecisionCard SettleGuard blocks premature approve and allows approve after settleMs', () => {
  let currentMs = 1000;
  let approved = 0;
  let rejected = 0;

  const card = createDecisionCard({
    title: 'Promote Release',
    verifiedFacts: [{ label: 'Invariants', value: '12/12 PASS' }],
    unverifiedRationale: 'Agent summary text.',
    settleMs: 600,
    now: () => currentMs,
    onApprove: () => { approved += 1; },
    onReject: () => { rejected += 1; },
  });

  assert.equal(card.isSettled(), false);
  assert.equal(card.remainingSettleMs(), 600);
  // Premature click blocked by SettleGuard
  assert.equal(card.approve(), false);
  assert.equal(approved, 0);
  assert.equal(card.getState(), 'pending');

  // Still blocked at 599ms
  currentMs = 1599;
  assert.equal(card.isSettled(), false);
  assert.equal(card.approve(), false);
  assert.equal(approved, 0);

  // Cleared at 600ms
  currentMs = 1600;
  assert.equal(card.isSettled(), true);
  assert.equal(card.approve(), true);
  assert.equal(approved, 1);
  assert.equal(card.getState(), 'approved');

  // Re-arm and test immediate rejection (rejection is always allowed)
  card.resetSettle();
  assert.equal(card.isSettled(), false);
  assert.equal(card.reject(), true);
  assert.equal(rejected, 1);
  assert.equal(card.getState(), 'rejected');
  card.destroy();
});

test('formatWordCount uses Intl.PluralRules for singular and plural word counts', () => {
  assert.equal(formatWordCount(0), '0 words');
  assert.equal(formatWordCount(1), '1 word');
  assert.equal(formatWordCount(2), '2 words');
  assert.equal(formatWordCount(42), '42 words');
});

test('rubberband damps overshoot smoothly and spatial-board uses translate3d without layout drag writes', () => {
  assert.equal(rubberband(0, 800), 0);
  const small = rubberband(20, 800);
  const large = rubberband(400, 800);
  assert.ok(small > 0 && small < 20, `expected damped small overshoot, got ${small}`);
  assert.ok(large > small && large < 400, `expected damped large overshoot, got ${large}`);

  const src = readFileSync(fileURLToPath(new URL('../packages/primitives/spatial-board.js', import.meta.url)), 'utf8');
  assert.match(src, /translate3d\(/);
  assert.doesNotMatch(src, /\.style\.(?:left|top)\s*=/);
});

test('prefs supports Anomaly density profiles (utility, vault, workspace) and surfaceMode', () => {
  const attributes = {};
  const root = { attributes, dataset: {}, setAttribute: (k, v) => { attributes[k] = v; } };
  const map = new Map();
  const storage = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, String(v)) };

  assert.deepEqual(DENSITY_PROFILES, ['utility', 'vault', 'workspace']);
  assert.deepEqual(SURFACE_MODES, ['prosumer', 'enterprise']);

  const prefs = createPrefsController({ root, storage });
  assert.equal(prefs.getSurfaceMode(), 'enterprise');
  prefs.set({ theme: 'paper', density: 'workspace' });
  assert.equal(prefs.get().density, 'workspace');
  assert.equal(root.attributes['data-density'], 'workspace');
  assert.equal(prefs.getSurfaceMode(), 'prosumer');

  prefs.setSurfaceMode('enterprise');
  assert.equal(root.attributes['data-surface-mode'], 'enterprise');
  assert.equal(prefs.getSurfaceMode(), 'enterprise');
});

test('quality.mjs computes line counts, nesting depth, cyclomatic complexity, and stray scratch slop', (t) => {
  const sample = `
    export function evaluate(x, y) {
      if (x > 0 && y > 0) {
        for (let i = 0; i < x; i += 1) {
          if (i % 2 === 0 || y === 3) {
            return i > 1 ? i : 0;
          }
        }
      }
      return -1;
    }
  `;
  const m = analyzeSourceMetrics(sample);
  assert.ok(m.lines > 5);
  assert.equal(m.maxNestingDepth, 4);
  assert.ok(m.cyclomaticComplexity >= 6);

  const dir = makeTempRepo(t, {
    'src/ok.js': sample,
    'src/big.js': Array.from({ length: 25 }, (_, i) => `const v${i} = ${i};`).join('\n'),
    'scratch-notes.md': 'temporary agent slop',
  });
  const report = analyzeQuality(dir, { maxLines: 20 });
  assert.equal(report.ok, false);
  assert.equal(report.summary.filesScanned, 2);
  assert.equal(report.summary.scratchSlopCount, 1);
  assert.ok(report.warnings.some((w) => w.file === 'src/big.js' && /lines/.test(w.message)));
  assert.ok(report.scratchSlop.includes('scratch-notes.md'));
});
