import { DatabaseSync } from 'node:sqlite';
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';

const REDACTED = '[REDACTED]';
const sensitiveKey = /^(?:password|passwd|secret|token|api[-_]?key|authorization|cookie|private[-_]?key|access[-_]?token|refresh[-_]?token)$/i;
const sensitiveText = [
  /sk-[A-Za-z0-9_-]{20,}|[sp]k_live_[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{16,}/g,
  /\bBearer[ \t]+[A-Za-z0-9._-]+|\bBasic[ \t]+[A-Za-z0-9+/=]+/gi,
  /-----BEGIN ([A-Z ]*PRIVATE KEY)-----[\s\S]*?-----END \1-----/g,
];
const credentialUrl = /\b(https?|postgres|mysql|redis|mongodb):\/\/[^:@/\s]+:[^@/\s]+@/gi;

function redactText(value) {
  let text = value.replace(credentialUrl, `$1://${REDACTED}@`);
  for (const pattern of sensitiveText) text = text.replace(pattern, REDACTED);
  return text;
}

export function redact(value) {
  const ancestors = new WeakSet();
  function visit(item) {
    if (typeof item === 'string') return redactText(item);
    if (typeof item === 'bigint') return item.toString();
    if (typeof item === 'function' || typeof item === 'symbol') return undefined;
    if (item === null || typeof item !== 'object') return item;
    if (ancestors.has(item)) return '[Circular]';
    if (item instanceof Date) return Number.isFinite(item.getTime()) ? item.toISOString() : null;
    ancestors.add(item);
    try {
      if (Array.isArray(item)) return Array.from(item, visit);
      return Object.fromEntries(Object.keys(item).map((key) => [
        redactText(key), sensitiveKey.test(key) ? REDACTED : visit(item[key]),
      ]));
    } finally {
      ancestors.delete(item);
    }
  }
  return visit(value);
}

const schema = `
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS runs (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, model TEXT, status TEXT NOT NULL,
    created_at TEXT NOT NULL, finished_at TEXT, meta_json TEXT
  );
  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT, run_id TEXT NOT NULL REFERENCES runs(id),
    step_index INTEGER NOT NULL, kind TEXT NOT NULL, label TEXT NOT NULL, status TEXT NOT NULL,
    duration_ms INTEGER DEFAULT 0, input_json TEXT, output_json TEXT,
    text_blob TEXT NOT NULL, created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS events_by_run ON events(run_id, step_index, id);
  CREATE VIRTUAL TABLE IF NOT EXISTS events_fts USING fts5(
    run_id UNINDEXED, label, text_blob, content='events', content_rowid='id'
  );
  CREATE TRIGGER IF NOT EXISTS events_fts_insert AFTER INSERT ON events BEGIN
    INSERT INTO events_fts(rowid, run_id, label, text_blob)
    VALUES (new.id, new.run_id, new.label, new.text_blob);
  END;
  CREATE TRIGGER IF NOT EXISTS events_fts_delete AFTER DELETE ON events BEGIN
    INSERT INTO events_fts(events_fts, rowid, run_id, label, text_blob)
    VALUES ('delete', old.id, old.run_id, old.label, old.text_blob);
  END;
`;

const runColumns = 'id, name, model, status, created_at AS createdAt, finished_at AS finishedAt, meta_json';
const eventColumns = 'id, run_id AS runId, step_index AS stepIndex, kind, label, status, duration_ms AS durationMs, input_json, output_json, created_at AS createdAt';
const now = () => new Date().toISOString();
const json = (value) => JSON.stringify(value ?? null);
const parse = (value) => value == null ? null : JSON.parse(value);
const readRun = ({ meta_json: meta, ...run }) => ({ ...run, meta: parse(meta) });
const readEvent = ({ input_json: input, output_json: output, ...event }) => ({ ...event, input: parse(input), output: parse(output) });

function fieldsMatch(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => Object.hasOwn(b, key) && fieldsMatch(a[key], b[key]));
}

function sameStep(a, b) {
  // Persistence IDs, timestamps and elapsed wall time do not describe what the step did.
  return Boolean(a && b && ['stepIndex', 'kind', 'label', 'status', 'input', 'output'].every((key) => fieldsMatch(a[key], b[key])));
}

function boundedLimit(limit, fallback) {
  return Number.isFinite(limit) ? Math.min(Math.max(0, Math.trunc(limit)), Number.MAX_SAFE_INTEGER) : fallback;
}

export function createTraceStore({ dbPath = ':memory:', jsonlPath = null } = {}) {
  if (dbPath !== ':memory:') mkdirSync(dirname(dbPath), { recursive: true });
  if (jsonlPath) mkdirSync(dirname(jsonlPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  try { db.exec(schema); } catch (error) {
    db.close();
    throw error;
  }
  const insertRun = db.prepare('INSERT INTO runs (id, name, model, status, created_at, meta_json) VALUES (?, ?, ?, ?, ?, ?)');
  const insertEvent = db.prepare(`INSERT INTO events
    (run_id, step_index, kind, label, status, duration_ms, input_json, output_json, text_blob, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const updateRun = db.prepare('UPDATE runs SET status = ?, finished_at = ?, meta_json = COALESCE(?, meta_json) WHERE id = ?');
  const selectRun = db.prepare(`SELECT ${runColumns} FROM runs WHERE id = ?`);
  const selectEvents = db.prepare(`SELECT ${eventColumns} FROM events WHERE run_id = ? ORDER BY step_index, id`);
  const selectRuns = db.prepare(`SELECT ${runColumns}, (SELECT COUNT(*) FROM events WHERE run_id = runs.id) AS eventCount
    FROM runs ORDER BY created_at DESC, rowid DESC LIMIT ?`);
  const searchEvents = db.prepare(`SELECT e.id, e.run_id AS runId, e.step_index AS stepIndex, e.kind, e.label, e.status,
    snippet(events_fts, -1, '[', ']', '...', 16) AS snippet, e.created_at AS createdAt
    FROM events_fts JOIN events AS e ON e.id = events_fts.rowid
    WHERE events_fts MATCH ? ORDER BY bm25(events_fts), e.id DESC LIMIT ?`);

  function log(type, fields) {
    if (jsonlPath) appendFileSync(jsonlPath, `${JSON.stringify({ type, ...fields })}\n`, { mode: 0o600 });
  }

  let closed = false;
  const store = {
    startRun({ id = randomUUID(), name, model = 'local', meta = {} }) {
      const run = redact({ id, name, model, meta, status: 'running', createdAt: now() });
      insertRun.run(run.id, run.name, run.model, run.status, run.createdAt, json(run.meta));
      log('run.start', run);
      return run.id;
    },
    appendEvent({ runId, stepIndex, kind = 'step', label, status = 'ok', durationMs = 0, input = null, output = null }) {
      if (!Number.isSafeInteger(stepIndex) || stepIndex < 0) throw new TypeError('stepIndex must be a non-negative integer.');
      if (!Number.isFinite(durationMs) || durationMs < 0 || durationMs > Number.MAX_SAFE_INTEGER) {
        throw new TypeError('durationMs must be a non-negative, finite duration.');
      }
      const event = redact({ runId, stepIndex, kind, label, status, durationMs: Math.round(durationMs), input, output, createdAt: now() });
      const inputJson = json(event.input);
      const outputJson = json(event.output);
      const text = [event.kind, event.status, inputJson, outputJson].join(' ');
      const result = insertEvent.run(event.runId, event.stepIndex, event.kind, event.label, event.status,
        event.durationMs, inputJson, outputJson, text, event.createdAt);
      const id = Number(result.lastInsertRowid);
      log('event', { id, ...event });
      return id;
    },
    finishRun(runId, { status = 'ok', meta = null } = {}) {
      const finish = redact({ runId, status, meta, finishedAt: now() });
      const result = updateRun.run(finish.status, finish.finishedAt, finish.meta == null ? null : json(finish.meta), finish.runId);
      if (result.changes) log('run.finish', finish);
    },
    getRun(runId) {
      const id = redact(runId);
      const run = selectRun.get(id);
      return run ? { ...readRun(run), events: selectEvents.all(id).map(readEvent) } : null;
    },
    listRuns({ limit = 25 } = {}) {
      return selectRuns.all(boundedLimit(limit, 25)).map(readRun);
    },
    search(query, { limit = 20 } = {}) {
      const tokens = String(query ?? '').match(/[\p{L}\p{N}\p{M}]+/gu)?.slice(0, 32) ?? [];
      if (!tokens.length) return [];
      return searchEvents.all(tokens.map((token) => `"${token}"`).join(' AND '), boundedLimit(limit, 20)).map((row) => ({ ...row }));
    },
    diffRuns(runIdA, runIdB) {
      const runA = store.getRun(runIdA);
      const runB = store.getRun(runIdB);
      const a = runA?.events ?? [];
      const b = runB?.events ?? [];
      const rows = [];
      let i = 0;
      let j = 0;
      while (i < a.length || j < b.length) {
        const stepIndex = Math.min(a[i]?.stepIndex ?? Infinity, b[j]?.stepIndex ?? Infinity);
        const stepA = a[i]?.stepIndex === stepIndex ? a[i++] : null;
        const stepB = b[j]?.stepIndex === stepIndex ? b[j++] : null;
        rows.push({ stepIndex, a: stepA, b: stepB, identical: sameStep(stepA, stepB) });
      }
      const firstDivergenceIndex = rows.findIndex((row) => !row.identical);
      return {
        runA, runB, identical: firstDivergenceIndex === -1, firstDivergenceIndex,
        firstDivergence: rows[firstDivergenceIndex] ?? null, rows,
      };
    },
    close() {
      if (!closed) {
        db.close();
        closed = true;
      }
    },
  };
  return store;
}
