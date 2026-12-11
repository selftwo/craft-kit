#!/usr/bin/env node
import { lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const localRequire = createRequire(import.meta.url);

const assets = {
  tokens: ['tokens.css', 'base.css', 'density-motion.css', 'prefs.js'],
  primitives: ['primitives.css', 'command-palette.js', 'prefs-drawer.js', 'portal-toast.js'],
  harness: ['check-invariants.mjs', 'trace-store.mjs'],
};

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

const appTemplate = `import { createPrefsController } from '/lib/craft/tokens/prefs.js';
import { createCommandPalette } from '/lib/craft/primitives/command-palette.js';
import { createPrefsDrawer } from '/lib/craft/primitives/prefs-drawer.js';
import { createToastManager, createPortalModal } from '/lib/craft/primitives/portal-toast.js';

const byId = (id) => document.getElementById(id);
const prefs = createPrefsController();
const drawer = createPrefsDrawer({ prefs });
const toasts = createToastManager();
const details = document.createElement('p');
details.textContent = 'Trace events are saved on this machine. No network account is needed.';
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
  { id: 'about', title: 'About local traces', action: () => modal.open() },
] });
byId('commands').addEventListener('click', () => palette.open());
byId('preferences').addEventListener('click', () => drawer.open());
byId('trace-help').addEventListener('click', () => modal.open());
recordButton.addEventListener('click', recordTrace);
`;

function htmlTemplate(appName) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${appName}</title>
  <link rel="stylesheet" href="/lib/craft/tokens/tokens.css">
  <link rel="stylesheet" href="/lib/craft/tokens/base.css">
  <link rel="stylesheet" href="/lib/craft/tokens/density-motion.css">
  <link rel="stylesheet" href="/lib/craft/primitives/primitives.css">
  <script type="module" src="/app.js"></script>
</head>
<body>
  <header>
    <nav aria-label="Workspace">
      <button type="button" id="commands" aria-keyshortcuts="Control+K">Commands (Ctrl+K)</button>
      <button type="button" id="preferences" aria-keyshortcuts="Control+Shift+L">Preferences (Ctrl+Shift+L)</button>
    </nav>
  </header>
  <main>
    <h1>${appName}</h1>
    <p>A local workspace with a command palette, preferences, and searchable traces.</p>
    <section aria-labelledby="trace-heading">
      <h2 id="trace-heading">Local traces</h2>
      <button type="button" id="record-trace">Record trace event</button>
      <button type="button" id="trace-help">About local traces</button>
      <p id="trace-status" role="status">No trace event recorded yet.</p>
    </section>
  </main>
</body>
</html>
`;
}

function readmeTemplate(appName) {
  return `# ${appName}

A zero-dependency, offline-first starter. Run it with Node.js 26 or newer:

    npm start
    npm run check

Open the loopback address printed by the server. Use **Ctrl+K** for commands,
**Ctrl+Shift+L** for preferences, and **Record trace event** to save an event locally.
The data is stored under \`.data/\` as SQLite and JSON Lines files.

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

export function scaffoldApp({ appName, targetDir, force = false } = {}) {
  if (typeof appName !== 'string' || appName.length > 100 || !/^[a-z0-9][a-z0-9_-]*$/.test(appName)) {
    throw new TypeError('Use a lowercase app name with letters, numbers, hyphens or underscores.');
  }
  const root = resolve(targetDir ?? appName);
  const manifest = new Map([
    ['package.json', `${JSON.stringify({ name: appName, version: '0.1.0', private: true, type: 'module',
      engines: { node: '>=26.0.0' }, scripts: { start: 'node server.mjs', check: 'node lib/craft/harness/check-invariants.mjs .' } }, null, 2)}\n`],
    ['craft.invariants.json', '{\n  "assetRoots": ["lib", "public"]\n}\n'],
    ['server.mjs', serverTemplate],
    ['public/index.html', htmlTemplate(appName)],
    ['public/app.js', appTemplate],
    ['README.md', readmeTemplate(appName)],
  ]);

  const existing = entryAt(root);
  if (existing && !existing.isDirectory()) throw new Error('Target must be a directory, not a file or symbolic link.');
  if (existing && !force && readdirSync(root).length) throw new Error('Target directory is not empty. Use --force to replace starter files.');

  // Read every real asset before writing anything to the destination.
  const packageExportMap = {
    'tokens/prefs.js': '@craft-kit/tokens/prefs',
    'primitives/command-palette.js': '@craft-kit/primitives/command-palette',
    'primitives/prefs-drawer.js': '@craft-kit/primitives/prefs-drawer',
    'primitives/portal-toast.js': '@craft-kit/primitives/portal-toast',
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

  for (const [group, files] of Object.entries(assets)) {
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
  return { targetDir: root, files: [...manifest.keys()] };
}

function main(args) {
  if (args.includes('--help') || args.includes('-h')) {
    console.log('Usage: craft-init <app-name> [--dir <path>] [--force]');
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
    } else if (arg.startsWith('-') || options.appName !== undefined) throw new TypeError(`Unexpected argument: ${arg}`);
    else options.appName = arg;
  }
  if (!options.appName) throw new TypeError('An app name is required. Use --help for usage.');
  const result = scaffoldApp(options);
  console.log(`Created ${options.appName} in ${result.targetDir}. Run npm start from that directory.`);
}

if (process.argv[1] && entryAt(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(process.argv.slice(2)); } catch (error) {
    console.error(`craft-init: ${error.message}`);
    process.exitCode = 1;
  }
}
