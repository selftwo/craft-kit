#!/usr/bin/env node
import { lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const localRequire = createRequire(import.meta.url);

export const TEMPLATES = Object.freeze(['ops-workbench', 'reading-studio', 'decision-hub']);

const TEMPLATE_ASSETS = Object.freeze({
  'ops-workbench': {
    tokens: ['tokens.css', 'editorial.css', 'base.css', 'density-motion.css', 'prefs.js'],
    primitives: ['primitives.css', 'command-palette.js', 'prefs-drawer.js', 'portal-toast.js'],
    harness: ['check-invariants.mjs', 'trace-store.mjs'],
  },
  'reading-studio': {
    tokens: ['tokens.css', 'editorial.css', 'base.css', 'density-motion.css', 'prefs.js'],
    primitives: ['primitives.css', 'command-palette.js', 'prefs-drawer.js', 'portal-toast.js', 'split-studio.js', 'spatial-board.js'],
    harness: ['check-invariants.mjs', 'trace-store.mjs'],
  },
  'decision-hub': {
    tokens: ['tokens.css', 'editorial.css', 'base.css', 'density-motion.css', 'prefs.js'],
    primitives: ['primitives.css', 'command-palette.js', 'prefs-drawer.js', 'portal-toast.js'],
    harness: ['check-invariants.mjs', 'trace-store.mjs'],
  },
});

const serverTemplate = `import { createServer } from 'node:http';
import { promises as fs } from 'node:fs';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTraceStore } from './lib/craft/harness/trace-store.mjs';

const port = Number(process.env.PORT || 8799);
const host = '127.0.0.1';
const directory = new URL('./', import.meta.url);
const trace = createTraceStore({
  dbPath: fileURLToPath(new URL('.data/traces.db', directory)),
  jsonlPath: fileURLToPath(new URL('.data/traces.jsonl', directory)),
});
const publicRoot = fileURLToPath(new URL('public', directory));
const craftRoot = fileURLToPath(new URL('lib/craft', directory));
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json; charset=utf-8',
};

async function staticFile(requestPath) {
  let path;
  try { path = decodeURIComponent(requestPath); } catch { return null; }
  if (!path.startsWith('/') || path.includes('\\\\') || path.includes('\\0')) return null;
  const isCraft = path.startsWith('/lib/craft/');
  const root = isCraft ? craftRoot : publicRoot;
  const name = isCraft ? path.slice('/lib/craft/'.length) : path.slice(1) || 'index.html';
  const file = resolve(root, name);
  if (!file.startsWith(root + sep)) return null;
  try {
    const canonical = await fs.realpath(file);
    if (!canonical.startsWith(root + sep) || !(await fs.stat(canonical)).isFile()) return null;
    return { body: await fs.readFile(canonical), type: types[extname(canonical)] ?? 'application/octet-stream' };
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw error;
  }
}

function assertLocalOrigin(req) {
  const authority = host + ':' + server.address().port;
  return req.headers.host === authority && req.headers.origin === 'http://' + authority;
}

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

async function readJSON(req) {
  if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') return null;
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > 16 * 1024) {
      req.resume();
      return null;
    }
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return null; }
}

const server = createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
  try {
    const path = (req.url || '').split('?', 1)[0];
    if (req.method === 'POST' && path === '/api/traces') {
      if (!assertLocalOrigin(req)) return send(res, 403, { error: 'Local origin required.' });
      const value = await readJSON(req);
      if (!value || typeof value.label !== 'string' || !value.label.trim() || value.label.length > 160) {
        return send(res, 400, { error: 'Send JSON with a short label.' });
      }
      const runId = trace.startRun({ name: 'Starter interaction' });
      const eventId = trace.appendEvent({ runId, stepIndex: 0, label: value.label, input: value.input });
      trace.finishRun(runId);
      return send(res, 201, { runId, eventId });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Method not allowed.' });
    const file = await staticFile(path);
    if (!file) return send(res, 404, { error: 'Not found.' });
    res.writeHead(200, { 'Content-Type': file.type });
    res.end(req.method === 'HEAD' ? undefined : file.body);
  } catch {
    send(res, 500, { error: 'Internal server error.' });
  }
});

server.on('close', () => trace.close());
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close());
server.listen(port, host, () => console.log('Listening on http://' + host + ':' + server.address().port));
`;

const sharedStyleTemplate = `.app-shell { max-width: 1180px; margin: 0 auto; padding: 20px 24px 48px; display: flex; flex-direction: column; gap: 18px; }
.app-header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; padding-bottom: 12px; border-bottom: 1px solid var(--line); }
.app-header h1 { margin: 0; font-size: var(--text-xl); }
.app-nav { display: flex; flex-wrap: wrap; gap: 8px; }
.app-card { background: var(--surface); border: 1px solid var(--line); border-radius: var(--radius-lg); padding: var(--card-p, 16px); display: flex; flex-direction: column; gap: 12px; }
.decision-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 14px; }
.decision-opt { display: flex; align-items: flex-start; gap: 8px; padding: 8px 10px; border: 1px solid var(--line); border-radius: var(--radius-md); background: var(--surface-2); cursor: pointer; font-size: var(--text-sm); }
.decision-opt input { margin-top: 2px; }
.app-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
`;

function buildOpsWorkbench(appName) {
  const html = `<!doctype html>
<html lang="en" data-theme="light" data-density="comfortable" data-motion="on">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${appName}</title>
  <link rel="stylesheet" href="/lib/craft/tokens/tokens.css">
  <link rel="stylesheet" href="/lib/craft/tokens/editorial.css">
  <link rel="stylesheet" href="/lib/craft/tokens/base.css">
  <link rel="stylesheet" href="/lib/craft/tokens/density-motion.css">
  <link rel="stylesheet" href="/lib/craft/primitives/primitives.css">
  <link rel="stylesheet" href="/app.css">
  <script type="module" src="/app.js"></script>
</head>
<body>
  <div class="app-shell">
    <header class="app-header">
      <div>
        <h1>${appName}</h1>
        <p class="ck-studio-hint">Operational workbench · tables, KPIs, preferences drawer, command palette &amp; SQLite traces.</p>
      </div>
      <nav class="app-nav" aria-label="Workspace">
        <button type="button" class="btn" id="commands" aria-keyshortcuts="Control+K">Commands (Ctrl+K)</button>
        <button type="button" class="btn btn-primary" id="preferences" aria-keyshortcuts="Control+Shift+L">Preferences (Ctrl+Shift+L)</button>
      </nav>
    </header>
    <main class="app-shell" style="padding:0">
      <section class="kpis" aria-label="Operational KPIs">
        <article class="kpi-card"><span class="kpi-label">Active Pipelines</span><span class="kpi-value tnum">12</span><span class="kpi-delta" data-tone="pos">100% local loopback</span></article>
        <article class="kpi-card"><span class="kpi-label">Open Exceptions</span><span class="kpi-value tnum">2</span><span class="kpi-delta" data-tone="warn">Triage queued</span></article>
        <article class="kpi-card"><span class="kpi-label">Invariant Gate</span><span class="kpi-value tnum">8/8 PASS</span><span class="kpi-delta" data-tone="pos">0 errors</span></article>
      </section>
      <section class="app-card">
        <div class="table-wrap">
          <table>
            <thead><tr><th>Workstream</th><th>Owner</th><th>Status</th><th>Latency</th></tr></thead>
            <tbody>
              <tr><td>Intake Normalization</td><td>Ops Lead</td><td><span class="badge" data-tone="pos">Healthy</span></td><td class="tnum">18 ms</td></tr>
              <tr><td>Exception Reconciliation</td><td>Analyst</td><td><span class="badge" data-tone="warn">Review</span></td><td class="tnum">42 ms</td></tr>
              <tr><td>Offline Audit Export</td><td>Platform</td><td><span class="badge" data-tone="pos">Ready</span></td><td class="tnum">11 ms</td></tr>
            </tbody>
          </table>
        </div>
      </section>
      <section class="app-card" aria-labelledby="trace-heading">
        <h2 id="trace-heading" style="margin:0;font-size:var(--text-md)">Local traces</h2>
        <div class="app-actions">
          <button type="button" class="btn btn-primary" id="record-trace">Record trace event</button>
          <button type="button" class="btn" id="trace-help">About local traces</button>
        </div>
        <p id="trace-status" role="status" style="margin:0">No trace event recorded yet.</p>
      </section>
    </main>
  </div>
</body>
</html>
`;

  const js = `import { createPrefsController } from '/lib/craft/tokens/prefs.js';
import { createCommandPalette } from '/lib/craft/primitives/command-palette.js';
import { createPrefsDrawer } from '/lib/craft/primitives/prefs-drawer.js';
import { createToastManager, createPortalModal } from '/lib/craft/primitives/portal-toast.js';

const byId = (id) => document.getElementById(id);
const prefs = createPrefsController();
const drawer = createPrefsDrawer({ prefs });
const toasts = createToastManager();
const details = document.createElement('p');
details.textContent = 'Trace events are saved on this machine in .data/traces.db and .data/traces.jsonl.';
const modal = createPortalModal({ title: 'About local traces', body: details });
const recordButton = byId('record-trace');
const status = byId('trace-status');

async function recordTrace() {
  if (recordButton.disabled) return;
  recordButton.disabled = true;
  status.textContent = 'Recording...';
  try {
    const response = await fetch('/api/traces', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label: 'Record trace event', input: prefs.get() }),
    });
    if (!response.ok) throw new Error('Write failed');
    const { eventId } = await response.json();
    status.textContent = 'Recorded trace event ' + eventId + '.';
    toasts.show({ message: status.textContent, tone: 'pos' });
  } catch {
    status.textContent = 'Could not record a trace event.';
    toasts.show({ message: status.textContent, tone: 'neg' });
  } finally {
    recordButton.disabled = false;
  }
}

const palette = createCommandPalette({ commands: [
  { id: 'trace', title: 'Record trace event', action: recordTrace },
  { id: 'prefs', title: 'Preferences', action: () => drawer.open() },
  { id: 'compact', title: 'Toggle Compact Density', action: () => prefs.toggle('density') },
  { id: 'about', title: 'About local traces', action: () => modal.open() },
] });
byId('commands').addEventListener('click', () => palette.open());
byId('preferences').addEventListener('click', () => drawer.open());
byId('trace-help').addEventListener('click', () => modal.open());
recordButton.addEventListener('click', recordTrace);
`;
  return { html, js };
}

function buildReadingStudio(appName) {
  const html = `<!doctype html>
<html lang="en" data-theme="paper" data-density="comfortable" data-motion="on">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${appName}</title>
  <link rel="stylesheet" href="/lib/craft/tokens/tokens.css">
  <link rel="stylesheet" href="/lib/craft/tokens/editorial.css">
  <link rel="stylesheet" href="/lib/craft/tokens/base.css">
  <link rel="stylesheet" href="/lib/craft/tokens/density-motion.css">
  <link rel="stylesheet" href="/lib/craft/primitives/primitives.css">
  <link rel="stylesheet" href="/app.css">
  <script type="module" src="/app.js"></script>
</head>
<body>
  <div class="app-shell">
    <header class="app-header">
      <div>
        <h1>${appName}</h1>
        <p class="ck-studio-hint">Paper &amp; Ink reading/writing studio · split editorial lens, spatial pinboard &amp; local SQLite trace log.</p>
      </div>
      <nav class="app-nav" aria-label="Workspace">
        <button type="button" class="btn" id="record-trace">Log Snapshot Trace</button>
        <button type="button" class="btn" id="commands" aria-keyshortcuts="Control+K">Commands (Ctrl+K)</button>
        <button type="button" class="btn btn-primary" id="preferences" aria-keyshortcuts="Control+Shift+L">Preferences (Ctrl+Shift+L)</button>
      </nav>
    </header>
    <main class="app-shell" style="padding:0">
      <section aria-label="Split Studio"><div id="studio-mount"></div></section>
      <section aria-label="Spatial Pinboard"><div id="board-mount"></div></section>
      <p id="trace-status" role="status" class="ck-studio-hint">Ready to log local editorial snapshots.</p>
    </main>
  </div>
</body>
</html>
`;

  const js = `import { createPrefsController } from '/lib/craft/tokens/prefs.js';
import { createCommandPalette } from '/lib/craft/primitives/command-palette.js';
import { createPrefsDrawer } from '/lib/craft/primitives/prefs-drawer.js';
import { createToastManager } from '/lib/craft/primitives/portal-toast.js';
import { createSplitStudio } from '/lib/craft/primitives/split-studio.js';
import { createSpatialBoard } from '/lib/craft/primitives/spatial-board.js';

const byId = (id) => document.getElementById(id);
const prefs = createPrefsController({ storageKey: '${appName}:prefs' });
if (!localStorage.getItem('${appName}:prefs')) prefs.set({ theme: 'paper' });
const drawer = createPrefsDrawer({ prefs });
const toasts = createToastManager();

const studio = createSplitStudio({
  container: byId('studio-mount'),
  storageKey: '${appName}:studio',
  source: {
    title: 'Field Discovery Notes',
    sections: [
      { id: 's1', heading: 'Interview 01 · Cadence', text: 'Teams lose 4 hours every week copying review feedback between slide decks and local docs.' },
      { id: 's2', heading: 'Interview 02 · Trust', text: 'Every metric cited in a memo must link back to one primary table before sign-off.' },
    ],
  },
  draft: 'We should leverage a very clean offline studio in order to cut review friction by 40% in Q2 2026. The owner must approve the final brief before handoff.',
  onToast: (t) => toasts.show(t),
});

createSpatialBoard({
  container: byId('board-mount'),
  storageKey: '${appName}:board',
  sections: [
    { id: 'sec-1', title: 'I. Core Thesis', x: 20, y: 16 },
    { id: 'sec-2', title: 'II. Open Questions', x: 310, y: 16 },
  ],
  cards: [
    { id: 'c1', kind: 'prose', stage: 'sketched', title: 'Single-page brief', body: 'Lead with the governing answer and keep measure at 64ch.', x: 20, y: 64 },
    { id: 'c2', kind: 'quote', stage: 'final', title: 'Stakeholder quote', body: 'Every metric cited must trace to one table.', x: 20, y: 224 },
    { id: 'c3', kind: 'question', stage: 'idea', title: 'Export cadence', body: 'Should Friday snapshots export Markdown or JSON?', x: 310, y: 64 },
  ],
  onToast: (t) => toasts.show(t),
});

const status = byId('trace-status');
async function logSnapshot() {
  const state = studio.getState();
  const res = await fetch('/api/traces', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ label: 'Editorial snapshot', input: { words: state.draft.split(/\\s+/).length, pinned: state.pinnedQuotes.length } }),
  });
  if (res.ok) {
    const { eventId } = await res.json();
    status.textContent = 'Recorded snapshot trace #' + eventId + '.';
    toasts.show({ title: 'Snapshot logged', message: status.textContent, tone: 'pos' });
  }
}

const palette = createCommandPalette({ commands: [
  { id: 'paper', title: 'Theme: Paper & Ink', action: () => prefs.set({ theme: 'paper' }) },
  { id: 'charcoal', title: 'Theme: Warm Charcoal', action: () => prefs.set({ theme: 'charcoal' }) },
  { id: 'snapshot', title: 'Log Snapshot Trace', action: logSnapshot },
  { id: 'prefs', title: 'Preferences', action: () => drawer.open() },
] });
byId('commands').addEventListener('click', () => palette.open());
byId('preferences').addEventListener('click', () => drawer.open());
byId('record-trace').addEventListener('click', logSnapshot);
`;
  return { html, js };
}

function buildDecisionHub(appName) {
  const html = `<!doctype html>
<html lang="en" data-theme="paper" data-density="comfortable" data-motion="on">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${appName}</title>
  <link rel="stylesheet" href="/lib/craft/tokens/tokens.css">
  <link rel="stylesheet" href="/lib/craft/tokens/editorial.css">
  <link rel="stylesheet" href="/lib/craft/tokens/base.css">
  <link rel="stylesheet" href="/lib/craft/tokens/density-motion.css">
  <link rel="stylesheet" href="/lib/craft/primitives/primitives.css">
  <link rel="stylesheet" href="/app.css">
  <script type="module" src="/app.js"></script>
</head>
<body>
  <div class="app-shell">
    <header class="app-header">
      <div>
        <h1>${appName}</h1>
        <p class="ck-studio-hint">Executive decision hub · recommended defaults preselected, comment boxes &amp; Copy Answers JSON loop.</p>
      </div>
      <nav class="app-nav" aria-label="Workspace">
        <button type="button" class="btn" id="commands" aria-keyshortcuts="Control+K">Commands (Ctrl+K)</button>
        <button type="button" class="btn btn-primary" id="preferences" aria-keyshortcuts="Control+Shift+L">Preferences (Ctrl+Shift+L)</button>
      </nav>
    </header>
    <main class="app-shell" style="padding:0">
      <section class="decision-grid" id="decision-grid" aria-label="Pending decisions"></section>
      <section class="app-card">
        <div class="app-actions">
          <button type="button" class="btn btn-primary" id="copy-answers">Copy Answers JSON</button>
          <button type="button" class="btn" id="record-trace">Log Decision Trace</button>
          <span id="trace-status" role="status" class="ck-studio-hint">3 decisions preselected to recommended defaults.</span>
        </div>
        <pre id="answers-preview" class="ck-handoff-pre"></pre>
      </section>
    </main>
  </div>
</body>
</html>
`;

  const js = `import { createPrefsController } from '/lib/craft/tokens/prefs.js';
import { createCommandPalette } from '/lib/craft/primitives/command-palette.js';
import { createPrefsDrawer } from '/lib/craft/primitives/prefs-drawer.js';
import { createToastManager } from '/lib/craft/primitives/portal-toast.js';

const byId = (id) => document.getElementById(id);
const prefs = createPrefsController({ storageKey: '${appName}:prefs' });
if (!localStorage.getItem('${appName}:prefs')) prefs.set({ theme: 'paper' });
const drawer = createPrefsDrawer({ prefs });
const toasts = createToastManager();

const DECISIONS = [
  {
    id: 'delivery-spine',
    title: '1. Prototype Delivery Spine',
    rationale: 'Keep client demos offline-ready with zero external asset calls.',
    options: ['(Recommended) Local loopback ESM + SQLite', 'Static HTML export bundle', 'Hosted staging environment'],
  },
  {
    id: 'review-cadence',
    title: '2. Stakeholder Review Loop',
    rationale: 'Collect structured JSON answers instead of scattered chat threads.',
    options: ['(Recommended) Single-page decision cards + JSON copy', 'Annotated Markdown brief', 'Live walkthrough notes only'],
  },
  {
    id: 'visual-voice',
    title: '3. Default Visual Register',
    rationale: 'Warm Paper & Ink elevates prose and memos; Technical Light suits ops tables.',
    options: ['(Recommended) Paper & Ink editorial theme', 'Technical Light', 'Warm Charcoal dark study'],
  },
];

const answers = Object.fromEntries(DECISIONS.map((d) => [d.id, { choice: d.options[0], comment: '' }]));
const grid = byId('decision-grid');
const preview = byId('answers-preview');
const status = byId('trace-status');

function syncPreview() {
  preview.textContent = JSON.stringify({ schema: 'craft-kit.decision-review.v1', app: '${appName}', answers }, null, 2);
}

for (const d of DECISIONS) {
  const card = document.createElement('article');
  card.className = 'app-card';
  const h = document.createElement('h2');
  h.style.margin = '0';
  h.style.fontSize = 'var(--text-md)';
  h.textContent = d.title;
  const p = document.createElement('p');
  p.className = 'ck-studio-hint';
  p.textContent = d.rationale;
  card.append(h, p);

  d.options.forEach((opt, idx) => {
    const label = document.createElement('label');
    label.className = 'decision-opt';
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = d.id;
    input.value = opt;
    input.checked = idx === 0;
    input.addEventListener('change', () => {
      answers[d.id].choice = opt;
      syncPreview();
    });
    const span = document.createElement('span');
    span.textContent = opt;
    label.append(input, span);
    card.appendChild(label);
  });

  const comment = document.createElement('textarea');
  comment.rows = 2;
  comment.placeholder = 'Optional note or condition...';
  comment.addEventListener('input', () => {
    answers[d.id].comment = comment.value.trim();
    syncPreview();
  });
  card.appendChild(comment);
  grid.appendChild(card);
}
syncPreview();

byId('copy-answers').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(preview.textContent);
    toasts.show({ title: 'Answers copied', message: 'Decision review JSON copied to clipboard.', tone: 'pos' });
  } catch {
    toasts.show({ title: 'Copy from preview', message: 'Clipboard unavailable; select the JSON block below.', tone: 'warn' });
  }
});

async function recordTrace() {
  const res = await fetch('/api/traces', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ label: 'Decision review submitted', input: answers }),
  });
  if (res.ok) {
    const { eventId } = await res.json();
    status.textContent = 'Recorded decision trace #' + eventId + '.';
    toasts.show({ title: 'Decision logged', message: status.textContent, tone: 'pos' });
  }
}
byId('record-trace').addEventListener('click', recordTrace);

const palette = createCommandPalette({ commands: [
  { id: 'copy', title: 'Copy Answers JSON', action: () => byId('copy-answers').click() },
  { id: 'trace', title: 'Log Decision Trace', action: recordTrace },
  { id: 'prefs', title: 'Preferences', action: () => drawer.open() },
] });
byId('commands').addEventListener('click', () => palette.open());
byId('preferences').addEventListener('click', () => drawer.open());
`;
  return { html, js };
}

function readmeTemplate(appName, template) {
  return `# ${appName}

A zero-dependency, offline-first \`${template}\` starter built with \`craft-kit\`. Run it with Node.js 26 or newer:

    npm start
    npm run check

Open the loopback address printed by the server. Use **Ctrl+K** for commands and
**Ctrl+Shift+L** for workspace preferences (Light, Dark, Paper & Ink, Warm Charcoal).
Trace data is stored under \`.data/\` as SQLite and JSON Lines files.

- [Page](./public/index.html)
- [Server](./server.mjs)
- [Invariant config](./craft.invariants.json)
`;
}

function entryAt(path) {
  try { return lstatSync(path); } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return undefined;
  }
}

export function scaffoldApp({ appName, targetDir, template = 'ops-workbench', force = false } = {}) {
  if (typeof appName !== 'string' || appName.length > 100 || !/^[a-z0-9][a-z0-9_-]*$/.test(appName)) {
    throw new TypeError('Use a lowercase app name with letters, numbers, hyphens or underscores.');
  }
  if (!TEMPLATES.includes(template)) {
    throw new TypeError(`Unknown template "${template}". Choose one of: ${TEMPLATES.join(', ')}.`);
  }

  const root = resolve(targetDir ?? appName);
  const built = template === 'reading-studio'
    ? buildReadingStudio(appName)
    : template === 'decision-hub'
      ? buildDecisionHub(appName)
      : buildOpsWorkbench(appName);

  const manifest = new Map([
    ['package.json', `${JSON.stringify({ name: appName, version: '0.1.0', private: true, type: 'module',
      engines: { node: '>=26.0.0' }, scripts: { start: 'node server.mjs', check: 'node lib/craft/harness/check-invariants.mjs .' } }, null, 2)}\n`],
    ['craft.invariants.json', '{\n  "assetRoots": ["lib", "public"]\n}\n'],
    ['server.mjs', serverTemplate],
    ['public/index.html', built.html],
    ['public/app.css', sharedStyleTemplate],
    ['public/app.js', built.js],
    ['README.md', readmeTemplate(appName, template)],
  ]);

  const existing = entryAt(root);
  if (existing && !existing.isDirectory()) throw new Error('Target must be a directory, not a file or symbolic link.');
  if (existing && !force && readdirSync(root).length) throw new Error('Target directory is not empty. Use --force to replace starter files.');

  const packageExportMap = {
    'tokens/prefs.js': '@craft-kit/tokens/prefs',
    'primitives/command-palette.js': '@craft-kit/primitives/command-palette',
    'primitives/prefs-drawer.js': '@craft-kit/primitives/prefs-drawer',
    'primitives/portal-toast.js': '@craft-kit/primitives/portal-toast',
    'primitives/split-studio.js': '@craft-kit/primitives/split-studio',
    'primitives/spatial-board.js': '@craft-kit/primitives/spatial-board',
  };

  function readStarterAsset(group, file) {
    const sibling = new URL(`../../${group}/${file}`, import.meta.url);
    try {
      return readFileSync(sibling);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    const spec = packageExportMap[`${group}/${file}`] || `@craft-kit/${group}/${file}`;
    try {
      return readFileSync(localRequire.resolve(spec));
    } catch {
      throw new Error(`Missing starter asset: ${group}/${file}. Install @craft-kit/${group} or restore the sibling package first.`);
    }
  }

  for (const [group, files] of Object.entries(TEMPLATE_ASSETS[template])) {
    for (const file of files) {
      manifest.set(`lib/craft/${group}/${file}`, readStarterAsset(group, file));
    }
  }

  // Preserve the MIT license notice alongside vendored craft-kit files.
  const licenseCandidates = [
    new URL('../LICENSE', import.meta.url),
    new URL('../../../LICENSE', import.meta.url),
  ];
  let licenseBytes = null;
  for (const candidate of licenseCandidates) {
    try {
      licenseBytes = readFileSync(candidate);
      break;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  if (!licenseBytes) {
    throw new Error('Missing MIT LICENSE file for vendored craft-kit assets.');
  }
  manifest.set('lib/craft/LICENSE', licenseBytes);

  for (const file of manifest.keys()) {
    const path = resolve(root, file);
    for (let parent = dirname(path); relative(root, parent); parent = dirname(parent)) {
      const entry = entryAt(parent);
      if (entry && !entry.isDirectory()) throw new Error(`Not a real directory: ${relative(root, parent).split(sep).join('/')}`);
    }
    const entry = entryAt(path);
    if (entry && (!entry.isFile() || entry.nlink > 1 || !force)) throw new Error(`Cannot overwrite ${file}.`);
  }

  for (const [file, content] of manifest) {
    const path = resolve(root, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content, { flag: force ? 'w' : 'wx', mode: file.endsWith('/check-invariants.mjs') ? 0o755 : 0o644 });
  }
  return { targetDir: root, template, files: [...manifest.keys()] };
}

function main(args) {
  if (args.includes('--help') || args.includes('-h')) {
    console.log(`Usage: craft-init <app-name> [--template ${TEMPLATES.join('|')}] [--dir <path>] [--force]`);
    return;
  }
  const options = {};
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === '--force') options.force = true;
    else if (arg === '--dir') {
      const target = args[++index];
      if (!target || target.startsWith('--')) throw new TypeError('--dir needs a path.');
      options.targetDir = target;
    } else if (arg === '--template') {
      const tpl = args[++index];
      if (!tpl || tpl.startsWith('--')) throw new TypeError('--template needs a template name.');
      options.template = tpl;
    } else if (arg.startsWith('-') || options.appName !== undefined) throw new TypeError(`Unexpected argument: ${arg}`);
    else options.appName = arg;
  }
  if (!options.appName) throw new TypeError('An app name is required. Use --help for usage.');
  const result = scaffoldApp(options);
  console.log(`Created ${options.appName} (${result.template}) in ${result.targetDir}. Run npm start from that directory.`);
}

if (process.argv[1] && entryAt(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(process.argv.slice(2)); } catch (error) {
    console.error(`craft-init: ${error.message}`);
    process.exitCode = 1;
  }
}
