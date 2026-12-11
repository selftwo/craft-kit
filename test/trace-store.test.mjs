import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { createTraceStore, redact } from '../packages/harness/trace-store.mjs';

const hidden = '[REDACTED]';
const apiToken = 'sk-' + '1234567890abcdefghijklmno';
const syntheticStrings = [
  ['API key', `credential=${apiToken}`, `credential=${hidden}`],
  ['GitHub token', 'token: ' + 'ghp_' + 'abcdefghijklmnopqrstuvwxyz', `token: ${hidden}`],
  ['AWS key', 'key: ' + 'AKIA' + '0123456789ABCDEF', `key: ${hidden}`],
  ['Bearer token', 'Authorization: Bearer synthetic.opaque-value!', `Authorization: ${hidden}!`],
  ['PEM private key', ['begin', '-----BEGIN ' + 'PRIVATE KEY-----', 'fake data', '-----END PRIVATE KEY-----', 'end'].join('\n'), `begin\n${hidden}\nend`],
  ['URL credentials', 'postgres://fake-user:fake-pass@localhost/db', `postgres://${hidden}@localhost/db`],
];

for (const [kind, raw, expected] of syntheticStrings) {
  test(`redact masks a synthetic ${kind} without removing surrounding text`, () => {
    assert.equal(redact(raw), expected);
  });
}

test('redact masks sensitive nested fields and handles cycles without mutating the source', () => {
  const config = { apiKey: 'fake', note: 'keep me' };
  const record = { config, copies: [config, { password: 'fake', authorization: ['fake'] }] };
  record.self = record;
  record.copies.push(record.copies);
  assert.deepEqual(redact(record), {
    config: { apiKey: hidden, note: 'keep me' },
    copies: [{ apiKey: hidden, note: 'keep me' }, { password: hidden, authorization: hidden }, '[Circular]'],
    self: '[Circular]',
  });
  assert.equal(record.config.apiKey, 'fake');
  assert.equal(record.self, record);
});

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'craft-traces-'));
  const dbPath = join(dir, 'traces.db');
  const jsonlPath = join(dir, 'traces.jsonl');
  let store;
  t.after(() => {
    try { store?.close(); } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  store = createTraceStore({ dbPath, jsonlPath });
  return { dbPath, jsonlPath, store };
}

test('trace lifecycle persists only redacted events to SQLite and the raw JSONL log', (t) => {
  const { dbPath, jsonlPath, store } = fixture(t);
  const runId = store.startRun({ name: 'Workbench check', model: 'local-test', meta: { seed: 12 } });
  assert.equal(store.getRun(runId).status, 'running');
  assert.equal(store.getRun('nonexistent'), null);

  const keyFixture = 'synthetic-credential-value';
  const input = { apiKey: keyFixture, step: 'open' };
  const eventId = store.appendEvent({ runId, stepIndex: 0, label: 'Open test', input, output: `used ${apiToken}`, durationMs: 8 });
  store.finishRun(runId, { status: 'ok' });

  const run = store.getRun(runId);
  const [event] = run.events;
  assert.equal(run.events.length, 1);
  assert.equal(run.id, runId);
  assert.equal(run.name, 'Workbench check');
  assert.equal(run.model, 'local-test');
  assert.deepEqual(run.meta, { seed: 12 });
  assert.equal(run.status, 'ok');
  assert.ok(Number.isFinite(Date.parse(run.finishedAt)));
  assert.equal(event.id, eventId);
  assert.equal(event.durationMs, 8);
  assert.equal(event.stepIndex, 0);
  assert.deepEqual(event.input, { apiKey: hidden, step: 'open' });
  assert.equal(event.output, `used ${hidden}`);
  assert.deepEqual(store.listRuns().map(({ id, status, eventCount }) => ({ id, status, eventCount })),
    [{ id: runId, status: 'ok', eventCount: 1 }]);
  assert.deepEqual(store.listRuns({ limit: 0 }), []);

  const raw = readFileSync(jsonlPath, 'utf8');
  const lines = raw.trimEnd().split('\n').map((line) => JSON.parse(line));
  assert.deepEqual(lines.map(({ type }) => type), ['run.start', 'event', 'run.finish']);
  assert.deepEqual(lines[1], { type: 'event', ...event });
  for (const secret of [apiToken, input.apiKey]) {
    assert.ok(!raw.includes(secret), 'JSONL must not contain the synthetic secret');
    assert.ok(!JSON.stringify(run).includes(secret), 'SQLite results must not contain the synthetic secret');
  }

  store.close();
  const reopened = createTraceStore({ dbPath });
  try { assert.deepEqual(reopened.getRun(runId), run); } finally { reopened.close(); }
});

test('FTS5 finds label and payload terms, includes marked snippets and handles punctuation', (t) => {
  const { store } = fixture(t);
  const runId = store.startRun({ name: 'Search fixture' });
  const matchedId = store.appendEvent({ runId, stepIndex: 0, label: 'Compile workspace', output: 'amber orbit' });
  store.appendEvent({ runId, stepIndex: 1, label: 'Skip upload', output: 'amber cloud' });
  const matches = store.search('"AMBER", orbit!');
  assert.deepEqual(matches.map(({ id, runId, stepIndex }) => ({ id, runId, stepIndex })),
    [{ id: matchedId, runId, stepIndex: 0 }]);
  assert.match(matches[0].snippet, /\[amber\] \[orbit\]/i);
  assert.deepEqual(store.search('compile').map(({ id }) => id), [matchedId]);
  assert.match(store.search('compile')[0].snippet, /\[Compile\]/);
  for (const empty of ['', '   ', '"-*()!?', 'nonexistent']) assert.deepEqual(store.search(empty), []);
});

test('diffRuns compares step content and reports the exact first divergent row and step', (t) => {
  const { store } = fixture(t);
  function makeRun(name, output, durationMs, input) {
    const runId = store.startRun({ name });
    store.appendEvent({ runId, stepIndex: 0, label: 'Read', input, durationMs });
    store.appendEvent({ runId, stepIndex: 4, label: 'Check', output });
    store.finishRun(runId);
    return runId;
  }

  const a = makeRun('Run A', 'matched output', 5, { doc: 'a', count: 1 });
  const b = makeRun('Run B', 'matched output', 50, { count: 1, doc: 'a' });
  const c = makeRun('Run C', 'different output', 50, { doc: 'a', count: 1 });
  const identical = store.diffRuns(a, b);
  assert.equal(identical.identical, true);
  assert.equal(identical.firstDivergenceIndex, -1);
  assert.equal(identical.firstDivergence, null);
  const diff = store.diffRuns(a, c);
  assert.equal(diff.identical, false);
  assert.equal(diff.firstDivergenceIndex, 1);
  assert.deepEqual(diff.rows.map(({ stepIndex, identical }) => ({ stepIndex, identical })),
    [{ stepIndex: 0, identical: true }, { stepIndex: 4, identical: false }]);
  assert.equal(diff.firstDivergence.stepIndex, 4);
  assert.equal(diff.firstDivergence.a.output, 'matched output');
  assert.equal(diff.firstDivergence.b.output, 'different output');
});
