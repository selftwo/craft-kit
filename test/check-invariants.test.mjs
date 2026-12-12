import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { formatReport, runInvariants } from '../packages/harness/check-invariants.mjs';

function fixture(t, files) {
  const directory = mkdtempSync(join(tmpdir(), 'craft-invariants-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  for (const [name, content] of Object.entries(files)) {
    const file = join(directory, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  return directory;
}

const violations = [
  ['no-plaintext-secrets', '.env', 'KEY=' + ('sk-' + '1234567890abcdefghijklmno') + '\n'],
  ['no-transition-all', 'src/app.css', 'button { transition: all 120ms ease; }'],
  ['no-mac-only-glyphs', 'public/index.html', `<kbd>${'\u2318'}</kbd>`],
  ['motion-duration-budget', 'src/app.css', ':root { --dur: 350ms; }\nbutton { transition: opacity 0.4s; }', {}, [1, 2]],
  ['motion-duration-budget', 'src/strobe.css', '.dot { animation: pulse 180ms ease infinite; }', {}, [1]],
  ['no-ease-in-ui', 'src/app.css', '.menu { transition: transform 180ms ease-in; }', {}, [1]],
  ['no-scale-zero', 'src/app.css', '.popover { transform: scale(0); }', {}, [1]],
  ['no-pointer-layout-drag', 'src/drag.js', "el.addEventListener('pointer' + 'move', (e) => { el.style.left = `${e.clientX}px`; });".replace("'pointer' + 'move'", "'pointermove'"), {}, [1]],
  ['no-nuclear-reduced-motion', 'src/a11y.css', '@media (prefers-reduced-motion: reduce) { * { transition: none !important; } }', {}, [1]],
  ['bundle-budget', 'src/app.js', '// ' + 'x'.repeat(50), { maxFileBytes: 32 }],
  ['no-dead-prose-links', 'README.md', '[broken](./does-not-exist.md)'],
  ['no-unguarded-write-routes', 'server.mjs', 'if (req.method ' + "=== 'POST') { res.end('ok'); }"],
  ['no-external-network-assets', 'public/index.html', '<link rel="stylesheet" href="https://example.com/font.css">'],
];

for (const [rule, file, content, config = {}, lines = [1]] of violations) {
  test(`catches a planted ${rule} violation (${file})`, (t) => {
    const directory = fixture(t, { [file]: content });
    const result = runInvariants(directory, { config });
    assert.equal(result.ok, false, formatReport(result));
    assert.deepEqual(result.rules.find(({ id }) => id === rule), { id: rule, status: 'fail', violations: lines.length });
    assert.deepEqual(result.violations.map(({ rule, severity, file, line }) => ({ rule, severity, file, line })),
      lines.map((line) => ({ rule, severity: 'error', file, line })), formatReport(result));
  });
}

function assertClean(result) {
  assert.equal(result.ok, true, formatReport(result));
  assert.deepEqual(result.violations, []);
  assert.ok(result.checkedFiles > 0);
  assert.ok(result.metrics.totalBundleBytes > 0);
  assert.ok(result.metrics.totalGzipBytes > 0);
}

test('clean local assets, split motion budgets, ease-in-out, translate3d drag, and gentle reduced-motion pass', (t) => {
  const directory = fixture(t, {
    'README.md': '[Page](./public/index.html)',
    'public/index.html': '<link rel="stylesheet" href="./app.css"><kbd>Ctrl+K</kbd>',
    'public/app.css': [
      ':root { --dur: 200ms; --dur-overlay-enter: 320ms; }',
      'button { transition: transform 140ms cubic-bezier(0.23, 1, 0.32, 1); }',
      '.ck-drawer { transition: transform 320ms ease-in-out; }',
      '.ck-live-dot { animation: pulse 2000ms ease-in-out infinite; }',
      '@media (prefers-reduced-motion: reduce) { .modal { transform: none !important; transition: opacity 150ms ease !important; } }',
    ].join('\n'),
    'public/drag.js': "el.addEventListener('pointermove', (e) => { el.style.transform = `translate3d(${e.clientX}px, 0, 0)`; });",
    'server.mjs': "if (req.method === 'POST') { if (!assertLocalOrigin(req)) return; res.end('ok'); }",
  });
  assertClean(runInvariants(directory));
});

test('the real packages pass all 12 invariants, including raw & gzip bundle budgets', () => {
  const directory = fileURLToPath(new URL('../packages/', import.meta.url));
  assertClean(runInvariants(directory, { config: { assetRoots: ['.'] } }));
});
