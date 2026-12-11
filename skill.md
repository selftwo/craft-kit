# craft-kit Agent Skill & Contract

This document defines the exact CLI, HTTP, SQLite trace, and Reader Handoff contracts for coding agents operating on or building with `craft-kit`.

## 1. CLI Commands

Launcher: [./kit](./kit) · Package manifest: [./package.json](./package.json)

| Command | Purpose |
| --- | --- |
| `./kit start` | Start the showcase server detached on `http://127.0.0.1:${PORT:-8798}` and wait for `/api/health`. |
| `./kit start --foreground` | Run [showcase/server.mjs](./showcase/server.mjs) attached to the current terminal. |
| `./kit stop` | Stop the detached server recorded in `.kit.pid`. |
| `./kit status` | Print running/stopped state and loopback URL. |
| `./kit check [--json]` | Run all 8 repository invariants via [packages/harness/check-invariants.mjs](./packages/harness/check-invariants.mjs). |
| `./kit test [args...]` | Run the Node.js unit test suite (`npm test` by default, or `node --test` with filter flags/files). |
| `./kit init <app-name> [--template ops-workbench\|reading-studio\|decision-hub] [--dir <path>] [--force]` | Scaffold a standalone offline app via [packages/harness/bin/craft-init.mjs](./packages/harness/bin/craft-init.mjs). |

Direct bin equivalents:

```bash
node packages/harness/check-invariants.mjs . --json
node packages/harness/bin/craft-init.mjs demo-app --dir /tmp/demo-app
```

## 2. Showcase HTTP API (`127.0.0.1:8798`)

All endpoints bind strictly to `127.0.0.1` and return `application/json; charset=utf-8` with `Cache-Control: no-store`.

| Method & Path | Guard | Response Contract |
| --- | --- | --- |
| `GET /api/health` | Loopback read | `{ ok: true, name: "craft-kit", version: "0.2.0", port: 8798, offline: true }` |
| `GET /api/invariants` | Loopback read | Live output of `runInvariants(repoRoot)`: `{ ok, rootDir, checkedFiles, durationMs, rules: [{ id, status, violations }], violations, metrics: { totalBundleBytes, maxFileBytes, scannedFiles } }` |
| `GET /api/traces` | Loopback read | `{ ok: true, query: "", matches: [], runs: [...], recentEvents: [...] }` |
| `GET /api/traces?q=<query>` | Loopback read | Full-text SQLite FTS5 search via `store.search(q)`: `{ ok: true, query, matches: [{ id, runId, stepIndex, kind, label, status, snippet, createdAt }], runs }` |
| `GET /api/diff` | Loopback read | Live `store.diffRuns('run-baseline', 'run-candidate')` plus mapped `{ runA: { label, steps }, runB: { label, steps } }` ready for `createFirstDivergenceDiff`. |
| `POST /api/traces` | `assertLocalOrigin(req)` | Accepts `{ label, kind?, status?, input?, output? }`. Requires loopback `Host`; if `Origin` is present it must exactly equal `http://<host>` (mismatched `Origin` rejects without `Referer` fallback), otherwise `Referer` must start with `http://<host>/`. Persists redacted event to SQLite + JSONL and returns `201 { ok: true, event }`. |

## 3. Trace Store API (`packages/harness/trace-store.mjs`)

Source: [packages/harness/trace-store.mjs](./packages/harness/trace-store.mjs)

```js
import { createTraceStore, redact } from './packages/harness/trace-store.mjs';

const store = createTraceStore({
  dbPath: '.data/traces.db',      // or ':memory:'
  jsonlPath: '.data/traces.jsonl' // optional append-only mirror (mode 0600)
});

const runId = store.startRun({ id: 'run-a', name: 'Workflow', model: 'local-v1', meta: {} });
const eventId = store.appendEvent({
  runId,
  stepIndex: 0,
  kind: 'tool',
  label: 'fetch_contract',
  status: 'ok',
  durationMs: 18,
  input: { scope: 'local' },
  output: { matched: 8 },
});
store.finishRun(runId, { status: 'ok' });

const run = store.getRun(runId);                 // { id, name, model, status, createdAt, finishedAt, meta, events }
const runs = store.listRuns({ limit: 25 });      // most recent runs with eventCount
const hits = store.search('contract', { limit: 20 }); // FTS5 bm25-ranked snippets
const diff = store.diffRuns('run-a', 'run-b');   // { identical, firstDivergenceIndex, firstDivergence, rows, runA, runB }
store.close();
```

`redact(value)` recursively scrubs sensitive object keys (`authorization`, `api_key`, `token`, `secret`, `password`, `cookie`, etc.), credentialed URLs, bearer/basic headers, private key blocks, and standard API key prefixes to `[REDACTED]` before writing to SQLite or JSONL.

## 4. Reader & Annotator Handoff Schema

Source: [packages/primitives/reader-annotator.js](./packages/primitives/reader-annotator.js)

### JSON Export (`exportAnnotationsJSON`)

```json
{
  "schema": "craft-kit.reader-handoff.v1",
  "docId": "brief-zero-bloat-arch",
  "title": "Zero-Bloat Client Prototype Architecture",
  "contentHash": "0123456789abcdef",
  "annotationCount": 2,
  "annotations": [
    {
      "id": "ann-1733900000000-ab12c",
      "blockId": "traces",
      "blockHeading": "3. Verifiable SQLite Traces & First-Divergence Diff",
      "type": "directive",
      "text": "Keep FTS5 query latency under 50ms",
      "formatted": "(( Keep FTS5 query latency under 50ms ))",
      "createdAt": "2026-12-11T18:00:00.000Z"
    }
  ]
}
```

### Annotation Types & Markdown Format (`exportAnnotationsMarkdown`)

- `directive` -> `(( <text> ))` (actionable change instruction for the next pass)
- `freeze` -> `[FREEZE: <text>]` (locked decision that must not be altered)
- `question` -> `[? <text>]` (open clarification needed before proceeding)

Every export carries the 64-bit UTF-8 FNV-1a `contentHash` (`hashContent`) of the document blocks so agents can verify the handoff matches the current revision before applying edits.

## 5. Non-Negotiable Editing Rules

1. Never introduce external asset URLs (`http://` or `https://`) in HTML or CSS.
2. Never use `transition: all` or durations above `180ms` in CSS.
3. Never use raw Mac-only modifier glyphs; use `Ctrl+K`, `Ctrl+Shift+L`, etc.
4. Always guard every write route (`POST`/`PUT`/`PATCH`/`DELETE`) with `assertLocalOrigin(req)`.
5. Keep total JS+CSS bundle under `256 KB` (`64 KB` max per file) and verify `./kit check` exits `0` with 0 errors.
