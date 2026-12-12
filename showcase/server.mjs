import { createServer } from 'node:http';
import { promises as fs } from 'node:fs';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInvariants } from '../packages/harness/check-invariants.mjs';
import { analyzeQuality } from '../packages/harness/quality.mjs';
import { createTraceStore } from '../packages/harness/trace-store.mjs';

const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT || 8798);
const SHOWCASE_DIR = fileURLToPath(new URL('./', import.meta.url));
const REPO_ROOT = resolve(SHOWCASE_DIR, '..');
const PACKAGES_DIR = resolve(REPO_ROOT, 'packages');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

const store = createTraceStore({
  dbPath: resolve(REPO_ROOT, '.data/showcase-traces.db'),
  jsonlPath: resolve(REPO_ROOT, '.data/showcase-traces.jsonl'),
});

function seedTracesIfEmpty() {
  if (store.getRun('run-baseline') && store.getRun('run-candidate')) {
    return;
  }

  const sharedSteps = [
    {
      stepIndex: 0,
      kind: 'ingest',
      label: 'load_client_brief',
      status: 'ok',
      durationMs: 14,
      input: { docId: 'brief-arch-01', format: 'markdown' },
      output: { blocks: 4, words: 420 },
    },
    {
      stepIndex: 1,
      kind: 'retrieve',
      label: 'query_invariant_contract',
      status: 'ok',
      durationMs: 22,
      input: { profile: 'offline-local-first', rules: 8 },
      output: { matchedRules: 8, checksum: 'a91f4c02' },
    },
    {
      stepIndex: 2,
      kind: 'tool',
      label: 'measure_bundle_budget',
      status: 'ok',
      durationMs: 19,
      input: { roots: ['packages', 'showcase'] },
      output: { totalKb: 144, withinBudget: true },
    },
  ];

  if (!store.getRun('run-baseline')) {
    store.startRun({
      id: 'run-baseline',
      name: 'Release Gate · Baseline Prompt v1',
      model: 'local-planner-v1',
      meta: { profile: 'offline-first', version: '1.0' },
    });
    for (const step of sharedSteps) {
      store.appendEvent({ runId: 'run-baseline', ...step });
    }
    store.appendEvent({
      runId: 'run-baseline',
      stepIndex: 3,
      kind: 'plan',
      label: 'select_asset_delivery',
      status: 'ok',
      durationMs: 31,
      input: { offlineRequired: true, maxBudgetKb: 256 },
      output: { strategy: 'local-loopback-bundle', externalHosts: 0, approved: true },
    });
    store.appendEvent({
      runId: 'run-baseline',
      stepIndex: 4,
      kind: 'check',
      label: 'run_invariant_gate',
      status: 'ok',
      durationMs: 28,
      input: { ruleCount: 8 },
      output: { passed: 8, failed: 0 },
    });
    store.appendEvent({
      runId: 'run-baseline',
      stepIndex: 5,
      kind: 'handoff',
      label: 'emit_deliverable_bundle',
      status: 'ok',
      durationMs: 11,
      input: { formats: ['json', 'markdown'] },
      output: { shipGate: 'pass', ready: true },
    });
    store.finishRun('run-baseline', { status: 'ok' });
  }

  if (!store.getRun('run-candidate')) {
    store.startRun({
      id: 'run-candidate',
      name: 'Release Gate · Candidate Prompt v2',
      model: 'local-planner-v2',
      meta: { profile: 'offline-first', version: '2.0-rc' },
    });
    for (const step of sharedSteps) {
      store.appendEvent({ runId: 'run-candidate', ...step });
    }
    store.appendEvent({
      runId: 'run-candidate',
      stepIndex: 3,
      kind: 'plan',
      label: 'select_asset_delivery',
      status: 'warn',
      durationMs: 35,
      input: { offlineRequired: true, maxBudgetKb: 256 },
      output: { strategy: 'remote-cdn-fonts', externalHosts: 2, approved: false },
    });
    store.appendEvent({
      runId: 'run-candidate',
      stepIndex: 4,
      kind: 'check',
      label: 'run_invariant_gate',
      status: 'error',
      durationMs: 29,
      input: { ruleCount: 8 },
      output: { passed: 7, failed: 1, failedRule: 'no-external-network-assets' },
    });
    store.appendEvent({
      runId: 'run-candidate',
      stepIndex: 5,
      kind: 'handoff',
      label: 'emit_deliverable_bundle',
      status: 'blocked',
      durationMs: 9,
      input: { formats: ['json', 'markdown'] },
      output: { shipGate: 'blocked', ready: false },
    });
    store.finishRun('run-candidate', { status: 'blocked' });
  }
}

seedTracesIfEmpty();

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

function assertLocalOrigin(req) {
  const port = server.address()?.port ?? PORT;
  const hostHeader = req.headers.host;
  const allowedHosts = new Set([`${HOST}:${port}`, `localhost:${port}`]);
  if (!allowedHosts.has(hostHeader)) {
    return false;
  }
  const expectedOrigin = `http://${hostHeader}`;
  const origin = req.headers.origin;
  if (origin) {
    return origin === expectedOrigin;
  }
  const referer = req.headers.referer;
  if (referer) {
    return referer.startsWith(`${expectedOrigin}/`);
  }
  return false;
}

async function readJsonBody(req, maxBytes = 32 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      return { error: 'Payload too large.', status: 413 };
    }
    chunks.push(chunk);
  }
  try {
    const raw = Buffer.concat(chunks).toString('utf8');
    return { value: raw ? JSON.parse(raw) : {} };
  } catch {
    return { error: 'Invalid JSON body.', status: 400 };
  }
}

async function readStaticFile(rootDir, relativePath) {
  let decoded;
  try {
    decoded = decodeURIComponent(relativePath);
  } catch {
    return null;
  }
  if (!decoded || decoded.includes('\\') || decoded.includes('\0')) {
    return null;
  }
  const candidate = resolve(rootDir, decoded);
  const rootPrefix = rootDir.endsWith(sep) ? rootDir : `${rootDir}${sep}`;
  if (!candidate.startsWith(rootPrefix)) {
    return null;
  }
  try {
    const canonical = await fs.realpath(candidate);
    if (!canonical.startsWith(rootPrefix)) {
      return null;
    }
    const stat = await fs.stat(canonical);
    if (!stat.isFile()) {
      return null;
    }
    const body = await fs.readFile(canonical);
    const type = MIME_TYPES[extname(canonical).toLowerCase()] ?? 'application/octet-stream';
    return { body, type };
  } catch (err) {
    if (err.code === 'ENOENT' || err.code === 'ENOTDIR') {
      return null;
    }
    throw err;
  }
}

function mapStepForDiff(event) {
  return {
    action: event.label,
    kind: event.kind,
    status: event.status,
    input: event.input,
    output: event.output,
  };
}

function getRecentEvents(limit = 12) {
  const runs = store.listRuns({ limit: 10 });
  const events = [];
  for (const run of runs) {
    const full = store.getRun(run.id);
    if (full?.events) {
      events.push(...full.events);
    }
  }
  events.sort((a, b) => b.id - a.id);
  return events.slice(0, limit);
}

const server = createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');

  try {
    const url = new URL(req.url || '/', `http://${HOST}:${PORT}`);
    const pathname = url.pathname;

    if (req.method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, {
        ok: true,
        name: 'craft-kit',
        version: '0.3.0',
        port: server.address()?.port ?? PORT,
        offline: true,
      });
    }

    if (req.method === 'GET' && pathname === '/api/invariants') {
      const report = runInvariants(REPO_ROOT);
      return sendJson(res, 200, report);
    }

    if (req.method === 'GET' && pathname === '/api/quality') {
      const report = analyzeQuality(REPO_ROOT);
      return sendJson(res, 200, report);
    }

    if (req.method === 'GET' && pathname === '/api/traces') {
      const query = (url.searchParams.get('q') || '').trim();
      const runs = store.listRuns({ limit: 25 });
      if (query) {
        const matches = store.search(query, { limit: 25 });
        return sendJson(res, 200, { ok: true, query, matches, runs });
      }
      return sendJson(res, 200, {
        ok: true,
        query: '',
        matches: [],
        runs,
        recentEvents: getRecentEvents(12),
      });
    }

    if (req.method === 'GET' && pathname === '/api/diff') {
      const diff = store.diffRuns('run-baseline', 'run-candidate');
      const runA = {
        id: diff.runA?.id ?? 'run-baseline',
        name: diff.runA?.name ?? 'Baseline',
        model: diff.runA?.model ?? 'local-planner-v1',
        status: diff.runA?.status ?? 'ok',
        label: 'Baseline (v1)',
        steps: (diff.runA?.events ?? []).map(mapStepForDiff),
      };
      const runB = {
        id: diff.runB?.id ?? 'run-candidate',
        name: diff.runB?.name ?? 'Candidate',
        model: diff.runB?.model ?? 'local-planner-v2',
        status: diff.runB?.status ?? 'blocked',
        label: 'Candidate (v2)',
        steps: (diff.runB?.events ?? []).map(mapStepForDiff),
      };
      return sendJson(res, 200, {
        ok: true,
        identical: diff.identical,
        firstDivergenceIndex: diff.firstDivergenceIndex,
        firstDivergence: diff.firstDivergence,
        rows: diff.rows,
        runA,
        runB,
      });
    }

    if (req.method === 'POST' && pathname === '/api/traces') {
      if (!assertLocalOrigin(req)) {
        return sendJson(res, 403, { ok: false, error: 'Local origin required.' });
      }
      const parsed = await readJsonBody(req);
      if (parsed.error) {
        return sendJson(res, parsed.status, { ok: false, error: parsed.error });
      }
      const { label, kind = 'step', status = 'ok', input = null, output = null } = parsed.value || {};
      if (typeof label !== 'string' || !label.trim() || label.length > 160) {
        return sendJson(res, 400, { ok: false, error: 'label must be a non-empty string (<= 160 chars).' });
      }
      const runId = 'run-interactive';
      let run = store.getRun(runId);
      if (!run) {
        store.startRun({
          id: runId,
          name: 'Interactive Showcase Session',
          model: 'local-browser',
          meta: { source: 'showcase' },
        });
        run = store.getRun(runId);
      }
      const stepIndex = run?.events?.length ?? 0;
      const eventId = store.appendEvent({
        runId,
        stepIndex,
        kind: String(kind).slice(0, 40),
        label: label.trim(),
        status: String(status).slice(0, 40),
        durationMs: 1,
        input,
        output,
      });
      const updatedRun = store.getRun(runId);
      const event = updatedRun?.events?.find((item) => item.id === eventId) ?? null;
      return sendJson(res, 201, { ok: true, event });
    }

    if (req.method === 'PUT' || req.method === 'PATCH' || req.method === 'DELETE') {
      if (!assertLocalOrigin(req)) {
        return sendJson(res, 403, { ok: false, error: 'Local origin required.' });
      }
      return sendJson(res, 405, { ok: false, error: 'Method not allowed.' });
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return sendJson(res, 405, { ok: false, error: 'Method not allowed.' });
    }

    let file = null;
    if (pathname === '/' || pathname === '/index.html') {
      file = await readStaticFile(SHOWCASE_DIR, 'index.html');
    } else if (pathname === '/app.js' || pathname === '/data.js' || pathname === '/showcase.css') {
      file = await readStaticFile(SHOWCASE_DIR, pathname.slice(1));
    } else if (pathname.startsWith('/packages/')) {
      file = await readStaticFile(PACKAGES_DIR, pathname.slice('/packages/'.length));
    }

    if (!file) {
      return sendJson(res, 404, { ok: false, error: 'Not found.' });
    }

    res.writeHead(200, { 'Content-Type': file.type });
    res.end(req.method === 'HEAD' ? undefined : file.body);
  } catch (err) {
    sendJson(res, 500, { ok: false, error: err?.message || 'Internal server error.' });
  }
});

let shuttingDown = false;
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  server.close(() => {
    store.close();
  });
  if (typeof server.closeAllConnections === 'function') {
    server.closeAllConnections();
  }
}

server.on('close', () => {
  store.close();
});
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);

server.listen(PORT, HOST, () => {
  const actualPort = server.address()?.port ?? PORT;
  console.log(`craft-kit showcase listening on http://${HOST}:${actualPort}`);
});
