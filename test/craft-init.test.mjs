import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { scaffoldApp, TEMPLATES } from '../packages/harness/bin/craft-init.mjs';
import { formatReport, runInvariants } from '../packages/harness/check-invariants.mjs';

const cli = fileURLToPath(new URL('../packages/harness/bin/craft-init.mjs', import.meta.url));
const expected = [
  'package.json', 'server.mjs', 'public/index.html', 'public/app.js', 'README.md', 'craft.invariants.json',
  'lib/craft/tokens/tokens.css', 'lib/craft/primitives/command-palette.js',
  'lib/craft/harness/check-invariants.mjs', 'lib/craft/harness/trace-store.mjs',
];

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'craft-init-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  return join(directory, 'demo-proto');
}

function assertScaffold(dir) {
  for (const file of expected) assert.ok(statSync(join(dir, file)).isFile(), `${file} must be a file`);
  const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  assert.equal(manifest.name, 'demo-proto');
  const result = runInvariants(dir);
  assert.equal(result.ok, true, formatReport(result));
  assert.deepEqual(result.violations, []);
}

test('scaffoldApp generates all starter files and passes every invariant', (t) => {
  const targetDir = fixture(t);
  const result = scaffoldApp({ appName: 'demo-proto', targetDir });
  assert.equal(result.targetDir, targetDir);
  for (const file of expected) assert.ok(result.files.includes(file), `${file} missing from the result`);
  assertScaffold(targetDir);
});

test('craft-init CLI generates a runnable starter with no invariant violations', (t) => {
  const targetDir = fixture(t);
  const output = execFileSync(process.execPath, [cli, 'demo-proto', '--dir', targetDir], {
    encoding: 'utf8', timeout: 5000,
  });
  assert.match(output, /Created demo-proto/);
  assertScaffold(targetDir);
});

test('starter serves its page, rejects non-local origins and stores only redacted local traces', async (t) => {
  const targetDir = fixture(t);
  scaffoldApp({ appName: 'demo-proto', targetDir });
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: targetDir, env: { ...process.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const closed = once(child, 'close');
  // Observe a failed spawn immediately; waiting for readiness may take longer.
  closed.catch(() => {});
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  const lines = createInterface({ input: child.stdout });
  const output = new Promise((resolve) => {
    lines.on('line', (line) => {
      const match = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(line);
      if (match) resolve(match[1]);
    });
  });
  let timer;
  try {
    const url = await Promise.race([
      output,
      closed.then(([code, signal]) => { throw new Error(`Starter exited (${code ?? signal}): ${stderr}`); }),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`Starter did not announce a port: ${stderr}`)), 5000); }),
    ]);
    clearTimeout(timer);
    const get = await fetch(url, { signal: AbortSignal.timeout(5000) });
    assert.equal(get.status, 200);
    assert.match(get.headers.get('content-type'), /^text\/html/);
    assert.match(await get.text(), /<h1>demo-proto<\/h1>/);

    const secret = 'sk-' + 'abcdefghijklmnopqrstuvwxyz';
    const blockedLabel = 'Rejected foreign request';
    const post = (origin, label) => fetch(`${url}/api/traces`, {
      method: 'POST', headers: { 'content-type': 'application/json', origin },
      body: JSON.stringify({ label, input: { sample: secret } }), signal: AbortSignal.timeout(5000),
    });
    const blocked = await post('https://evil.example', blockedLabel);
    assert.equal(blocked.status, 403);
    await blocked.json();
    const accepted = await post(url, 'Accepted loopback request');
    assert.ok([200, 201].includes(accepted.status), `local write returned ${accepted.status}`);
    const { runId, eventId } = await accepted.json();
    assert.equal(typeof runId, 'string');
    assert.ok(Number.isSafeInteger(eventId));

    const raw = readFileSync(join(targetDir, '.data/traces.jsonl'), 'utf8');
    assert.ok(!raw.includes(secret), 'JSONL must not contain unredacted input');
    assert.ok(!raw.includes(blockedLabel), 'rejected requests must not be written');
    const db = new DatabaseSync(join(targetDir, '.data/traces.db'), { readOnly: true });
    try {
      const rows = db.prepare('SELECT id, run_id, label, input_json FROM events').all();
      assert.equal(rows.length, 1);
      assert.equal(rows[0].id, eventId);
      assert.equal(rows[0].run_id, runId);
      assert.equal(rows[0].label, 'Accepted loopback request');
      assert.deepEqual(JSON.parse(rows[0].input_json), { sample: '[REDACTED]' });
    } finally { db.close(); }
  } finally {
    clearTimeout(timer);
    lines.close();
    child.kill('SIGTERM');
    const forceStop = setTimeout(() => child.kill('SIGKILL'), 2000);
    try { await closed.catch(() => {}); } finally { clearTimeout(forceStop); }
  }
});

for (const template of TEMPLATES) {
  test(`craft-init --template ${template} scaffolds cleanly and passes all 8 invariants with 0 errors`, (t) => {
    const targetDir = fixture(t);
    const output = execFileSync(process.execPath, [cli, 'demo-proto', '--template', template, '--dir', targetDir], {
      encoding: 'utf8',
      timeout: 5000,
    });
    assert.match(output, new RegExp(`Created demo-proto \\(${template}\\)`));
    assertScaffold(targetDir);
    const html = readFileSync(join(targetDir, 'public/index.html'), 'utf8');
    assert.match(html, /<h1>demo-proto<\/h1>/);
    if (template === 'reading-studio') {
      assert.match(html, /data-theme="paper"/);
      assert.ok(statSync(join(targetDir, 'lib/craft/primitives/split-studio.js')).isFile());
      assert.ok(statSync(join(targetDir, 'lib/craft/primitives/spatial-board.js')).isFile());
    }
    if (template === 'decision-hub') {
      assert.match(html, /Copy Answers JSON/);
    }
  });
}

test('scaffoldApp rejects unknown template names cleanly', (t) => {
  const targetDir = fixture(t);
  assert.throws(() => scaffoldApp({ appName: 'demo-proto', targetDir, template: 'unknown-tpl' }), /Unknown template/);
});
