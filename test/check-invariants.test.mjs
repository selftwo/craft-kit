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
  ['bundle-budget', 'src/app.js', '// ' + 'x'.repeat(50), { maxFileBytes: 32 }],
  ['no-dead-prose-links', 'README.md', '[broken](./does-not-exist.md)'],
  ['no-unguarded-write-routes', 'server.mjs', 'if (req.method ' + "=== 'POST') { res.end('ok'); }"],
  ['no-external-network-assets', 'public/index.html', '<link rel="stylesheet" href="https://example.com/font.css">'],
];

for (const [rule, file, content, config = {}, lines = [1]] of violations) {
  test(`catches a planted ${rule} violation`, (t) => {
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
}

test('clean local assets, links, motion and guarded routes pass with no errors', (t) => {
  const directory = fixture(t, {
    'README.md': '[Page](./public/index.html)',
    'public/index.html': '<link rel="stylesheet" href="./app.css"><kbd>Ctrl+K</kbd>',
    'public/app.css': ':root { --dur: 180ms; } button { transition: opacity 0.12s; }',
    'server.mjs': "if (req.method === 'POST') { if (!assertLocalOrigin(req)) return; res.end('ok'); }",
  });
  assertClean(runInvariants(directory));
});

test('the real packages pass all invariants, including the bundle budget', () => {
  const directory = fileURLToPath(new URL('../packages/', import.meta.url));
  assertClean(runInvariants(directory, { config: { assetRoots: ['.'] } }));
});
