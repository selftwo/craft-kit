#!/usr/bin/env node
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

export const DEFAULT_CONFIG = Object.freeze({
  ignorePaths: Object.freeze(['node_modules', '.git', '.data', 'docs/screenshots', 'dist', 'tmp']),
  assetRoots: Object.freeze(['packages', 'showcase', 'public', 'src', 'lib']),
  maxUiMotionMs: 250,
  maxOverlayMotionMs: 450,
  minAmbientMotionMs: 1400,
  maxFileBytes: 65536,
  maxTotalBytes: 327680,
  maxGzipBytes: 81920,
});

const codeExtensions = new Set(['.js', '.mjs', '.ts']);
const secretExtensions = new Set([...codeExtensions, '.json', '.env', '.html', '.css', '.md']);
const glyphExtensions = new Set([...codeExtensions, '.html', '.css', '.jsx', '.tsx']);
const assetExtensions = new Set(['.js', '.mjs', '.css']);
const scanExtensions = new Set([...secretExtensions, ...glyphExtensions]);
const privateKeyHeader = /-----BEGIN [A-Z ]*PRIVATE KEY-----/g;
const keyTokens = /sk-[A-Za-z0-9_-]{20,}|[sp]k_live_[A-Za-z0-9]{16,}|ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{16,}/g;
const secretAssignment = /\b(?:api_key|apiKey|secret|password|auth_token)\b["']?\s*[:=]\s*(["'])([A-Za-z0-9_./+=-]{12,})\1/gi;
const placeholder = /^(?:REDACTED|EXAMPLE|YOUR_|PLACEHOLDER|changeme)/i;
const guardMarker = /\b(?:assertLocalOrigin|requireGuard|requireAuth|verifyCsrf|checkOrigin)\b|\/\/\s*@guarded:/;
const writeRoute = /\breq\.method\s*===?\s*(['"])(?:POST|PUT|PATCH|DELETE)\1|\.(?:post|put|patch|delete)\s*\(\s*['"]/g;
const duration = /(?<![\w.])((?:\d+(?:\.\d+)?|\.\d+))(ms|s)\b/gi;
const overlaySelectorPattern = /(?:\.modal\b|\.ck-drawer\b|\.ck-toast\b|\.ck-sheet\b)/i;
const blank = (value) => value.replace(/[^\r\n]/g, ' ');
const cssWithoutComments = (value) => value.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, blank);

function extractBraceBlock(text, openBraceIndex) {
  if (openBraceIndex < 0 || text[openBraceIndex] !== '{') return null;
  let depth = 0;
  for (let i = openBraceIndex; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return { start: openBraceIndex, end: i + 1, body: text.slice(openBraceIndex, i + 1) };
      }
    }
  }
  return null;
}

function selectorBeforeOffset(css, offset) {
  let depth = 0;
  let braceIdx = -1;
  for (let i = offset - 1; i >= 0; i -= 1) {
    const ch = css[i];
    if (ch === '}') depth += 1;
    else if (ch === '{') {
      if (depth === 0) {
        braceIdx = i;
        break;
      }
      depth -= 1;
    }
  }
  if (braceIdx < 0) return '';
  let start = braceIdx - 1;
  while (start >= 0 && css[start] !== '}' && css[start] !== '{' && css[start] !== ';') {
    start -= 1;
  }
  return css.slice(start + 1, braceIdx).trim();
}

function markdownWithoutFences(value) {
  let fence;
  return value.replace(/[^\r\n]+/g, (line) => {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) {
        fence = undefined;
      }
      return blank(line);
    }
    if (!marker) return line;
    fence = marker[1];
    return blank(line);
  });
}

function localLinkExists(target, file, rootDir) {
  if (!target || /^(?:(?:https?|mailto|tel|data|javascript):|\/\/|#|\/api\/)/i.test(target) || target.includes('${')) return true;
  const pathname = target.split(/[?#]/, 1)[0];
  if (!pathname) return true;
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch { return false; }
  if (decoded.startsWith('/')) {
    return existsSync(resolve(rootDir, `.${decoded}`)) || existsSync(resolve(rootDir, 'public', `.${decoded}`));
  }
  return existsSync(resolve(rootDir, dirname(file), decoded)) ||
    (file.startsWith('public/') && existsSync(resolve(rootDir, 'public', decoded)));
}

export const RULES = Object.freeze({
  'no-plaintext-secrets'({ files }, report) {
    for (const file of files) {
      if (!secretExtensions.has(file.ext)) continue;
      for (const pattern of [keyTokens, privateKeyHeader, secretAssignment]) {
        for (const match of file.text.matchAll(pattern)) {
          if (!placeholder.test(match[2] ?? match[0])) report(file, match.index, 'Possible plaintext credential.');
        }
      }
    }
  },
  'no-transition-all'({ files }, report) {
    for (const file of files) {
      if (file.ext !== '.css') continue;
      const css = cssWithoutComments(file.text);
      for (const match of css.matchAll(/(?<![\w-])transition(?:-property)?\s*:\s*all\b/gi)) {
        report(file, match.index, 'Name the properties that should transition.');
      }
    }
  },
  'no-mac-only-glyphs'({ files }, report) {
    for (const file of files) {
      if (!glyphExtensions.has(file.ext)) continue;
      for (const match of file.text.matchAll(/[\u2318\u2325\u2303\u21e7]/g)) {
        report(file, match.index, 'Use a cross-platform modifier name.');
      }
    }
  },
  'motion-duration-budget'({ files, config }, report) {
    for (const file of files) {
      if (file.ext !== '.css') continue;
      const css = cssWithoutComments(file.text);
      const declarations = /(?:^|[;{])\s*(--dur[a-z0-9-]*|(?:transition|animation)(?:-duration)?)\s*:\s*([^;{}]*)/gim;
      for (const declaration of css.matchAll(declarations)) {
        const prop = declaration[1].toLowerCase();
        const value = declaration[2];
        const offset = declaration.index + declaration[0].length - value.length;
        const selector = selectorBeforeOffset(css, offset);
        const isAmbientInfinite = prop.startsWith('animation') && /\binfinite\b/i.test(value);
        const isOverlay = prop.startsWith('--dur-overlay') || overlaySelectorPattern.test(selector);
        for (const match of value.matchAll(duration)) {
          const ms = Number((Number(match[1]) * (match[2].toLowerCase() === 's' ? 1000 : 1)).toPrecision(15));
          if (isAmbientInfinite) {
            if (ms < config.minAmbientMotionMs) {
              report(file, offset + match.index, `Ambient infinite animation ${ms} ms is below ${config.minAmbientMotionMs} ms (strobe risk).`);
            }
          } else if (isOverlay) {
            if (ms > config.maxOverlayMotionMs) {
              report(file, offset + match.index, `Overlay motion duration ${ms} ms exceeds ${config.maxOverlayMotionMs} ms.`);
            }
          } else if (ms > config.maxUiMotionMs) {
            report(file, offset + match.index, `UI motion duration ${ms} ms exceeds ${config.maxUiMotionMs} ms.`);
          }
        }
      }
    }
  },
  'no-ease-in-ui'({ files }, report) {
    for (const file of files) {
      if (file.ext !== '.css') continue;
      const css = cssWithoutComments(file.text);
      const declarations = /(?:^|[;{])\s*(--ease[a-z0-9-]*|(?:transition|animation)(?:-timing-function)?)\s*:\s*([^;{}]*)/gim;
      for (const declaration of css.matchAll(declarations)) {
        const value = declaration[2];
        const offset = declaration.index + declaration[0].length - value.length;
        for (const match of value.matchAll(/(?<![\w-])ease-in(?![\w-])/gi)) {
          report(file, offset + match.index, 'Avoid sluggish ease-in on UI motion; use custom --ease-out or --ease-in-out.');
        }
      }
    }
  },
  'no-scale-zero'({ files }, report) {
    for (const file of files) {
      if (file.ext !== '.css') continue;
      const css = cssWithoutComments(file.text);
      for (const match of css.matchAll(/\bscale(?:3d|X|Y)?\s*\(\s*0(?:\s*,\s*0)*\s*\)/gi)) {
        report(file, match.index, 'Avoid scale(0); start entrances from scale(0.95) or higher with opacity.');
      }
    }
  },
  'no-pointer-layout-drag'({ files }, report) {
    for (const file of files) {
      if (!codeExtensions.has(file.ext)) continue;
      const src = file.text;
      if (!src.includes('pointermove')) continue;
      const inspectedRanges = [];

      for (const match of src.matchAll(/addEventListener\s*\(\s*['"]pointermove['"]\s*,\s*([A-Za-z_$][\w$]*|\([^)]*\)\s*=>|function\b)/g)) {
        const arg = match[1];
        if (arg.startsWith('(') || arg.startsWith('function')) {
          const braceIdx = src.indexOf('{', match.index + match[0].length - 1);
          const block = extractBraceBlock(src, braceIdx);
          if (block) inspectedRanges.push(block);
        } else {
          const fnDecl = new RegExp(`(?:function\\s+${arg}\\b|\\b(?:const|let|var)\\s+${arg}\\s*=\\s*(?:function\\b|\\([^)]*\\)\\s*=>))`, 'g');
          for (const decl of src.matchAll(fnDecl)) {
            const braceIdx = src.indexOf('{', decl.index + decl[0].length);
            const block = extractBraceBlock(src, braceIdx);
            if (block) inspectedRanges.push(block);
          }
        }
      }

      const reportedOffsets = new Set();
      for (const range of inspectedRanges) {
        for (const styleMatch of range.body.matchAll(/\.style\.(?:left|top)\s*=/g)) {
          const absOffset = range.start + styleMatch.index;
          if (!reportedOffsets.has(absOffset)) {
            reportedOffsets.add(absOffset);
            report(file, absOffset, 'Avoid mutating .style.left/.style.top in pointermove; animate compositor transform: translate3d().');
          }
        }
      }
    }
  },
  'no-nuclear-reduced-motion'({ files }, report) {
    for (const file of files) {
      if (file.ext !== '.css') continue;
      const css = cssWithoutComments(file.text);
      for (const match of css.matchAll(/@media\s*\([^)]*prefers-reduced-motion\s*:\s*reduce[^)]*\)\s*\{/gi)) {
        const openBrace = match.index + match[0].length - 1;
        const block = extractBraceBlock(css, openBrace);
        if (!block) continue;
        for (const nuke of block.body.matchAll(/transition(?:-duration)?\s*:\s*(?:none|0m?s)\s*!important/gi)) {
          report(file, block.start + nuke.index, 'Preserve gentle opacity/color cues under prefers-reduced-motion instead of transition: none !important.');
        }
      }
    }
  },
  'bundle-budget'({ files, config, metrics }, report) {
    for (const file of files) {
      if (!assetExtensions.has(file.ext) || /(?:^|\/)(?:test|bin)\//.test(file.path)) continue;
      if (!config.assetRoots.some((root) => !root || file.path === root || file.path.startsWith(`${root}/`))) continue;
      metrics.totalBundleBytes += file.bytes;
      metrics.totalGzipBytes += file.gzipBytes;
      metrics.maxFileBytes = Math.max(metrics.maxFileBytes, file.bytes);
      if (file.bytes > config.maxFileBytes) report(file, 0, `${file.bytes} bytes exceeds the ${config.maxFileBytes}-byte file budget.`);
    }
    if (metrics.totalBundleBytes > config.maxTotalBytes) {
      report(null, 0, `${metrics.totalBundleBytes} bytes exceeds the ${config.maxTotalBytes}-byte bundle budget.`);
    }
    if (metrics.totalGzipBytes > config.maxGzipBytes) {
      report(null, 0, `${metrics.totalGzipBytes} gzip bytes exceeds the ${config.maxGzipBytes}-byte gzip bundle budget.`);
    }
  },
  'no-dead-prose-links'({ files, rootDir }, report) {
    for (const file of files) {
      if (file.ext !== '.md' && file.ext !== '.html') continue;
      const prose = file.ext === '.md'
        ? markdownWithoutFences(file.text)
        : file.text.replace(/<pre\b[^>]*>[\s\S]*?<\/pre>/gi, blank);
      const patterns = [/\b(?:href|src)\s*=\s*(["'])(.*?)\1/gi];
      if (file.ext === '.md') patterns.push(/\[[^\]\n]*\]\(\s*(?:<([^>\n]+)>|([^\s)]+(?:\([^\s()]*\)[^\s)]*)?))(?:\s+["'][^\n]*?["'])?\s*\)/g);
      for (const [index, pattern] of patterns.entries()) {
        for (const match of prose.matchAll(pattern)) {
          const target = (index === 0 ? match[2] : match[1] ?? match[2]).trim();
          if (!localLinkExists(target, file.path, rootDir)) report(file, match.index, `Local link does not exist: ${target}`);
        }
      }
    }
  },
  'no-unguarded-write-routes'({ files }, report) {
    for (const file of files) {
      if (!codeExtensions.has(file.ext)) continue;
      const lines = file.text.split('\n');
      for (const match of file.text.matchAll(writeRoute)) {
        const index = lineAt(file.text, match.index) - 1;
        if (!lines.slice(Math.max(0, index - 25), index + 26).some((line) => guardMarker.test(line))) {
          report(file, match.index, 'Write route has no nearby explicit guard marker.');
        }
      }
    }
  },
  'no-external-network-assets'({ files }, report) {
    for (const file of files) {
      if (file.ext !== '.html' && file.ext !== '.css') continue;
      const text = file.ext === '.css' ? cssWithoutComments(file.text) : file.text.replace(/<!--[\s\S]*?-->/g, blank);
      const patterns = [/\burl\(\s*["']?https?:\/\/|@import\s+["']?https?:\/\//gi];
      if (file.ext === '.html') patterns.push(/<script\b[^>]*\ssrc\s*=\s*["']\s*https?:\/\/|<link\b[^>]*\shref\s*=\s*["']\s*https?:\/\//gi);
      for (const pattern of patterns) {
        for (const match of text.matchAll(pattern)) report(file, match.index, 'Load assets from a local path.');
      }
    }
  },
});

function lineAt(text, offset) {
  return text.slice(0, offset).split('\n').length;
}

function pathMatcher(pattern) {
  const normalized = pattern.replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/$/, '');
  if (!normalized) return () => false;
  if (!/[*?]/.test(normalized)) {
    if (DEFAULT_CONFIG.ignorePaths.includes(normalized)) {
      return (path) => `/${path}/`.includes(`/${normalized}/`);
    }
    return (path) => path.includes(normalized);
  }
  const escaped = normalized.replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*\/|\*\*|\*|\?/g, (token) => ({ '**/': '(?:.*/)?', '**': '.*', '*': '[^/]*', '?': '[^/]' })[token]);
  const glob = new RegExp(`(?:^|/)${escaped}(?:/|$)`);
  return (path) => glob.test(path);
}

function readConfig(rootDir, options) {
  const path = options.configPath ? resolve(rootDir, options.configPath) : resolve(rootDir, 'craft.invariants.json');
  const source = options.configPath || existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
  const merged = { ...DEFAULT_CONFIG, ...source, ...options.config };
  if (merged.maxMotionMs !== undefined && source.maxUiMotionMs === undefined && options.config?.maxUiMotionMs === undefined) {
    merged.maxUiMotionMs = merged.maxMotionMs;
  }
  for (const key of ['ignorePaths', 'assetRoots']) {
    if (!Array.isArray(merged[key]) || merged[key].some((value) => typeof value !== 'string')) {
      throw new TypeError(`${key} must be an array of strings.`);
    }
  }
  for (const key of ['maxUiMotionMs', 'maxOverlayMotionMs', 'minAmbientMotionMs', 'maxFileBytes', 'maxTotalBytes', 'maxGzipBytes']) {
    if (!Number.isFinite(merged[key]) || merged[key] < 0) throw new TypeError(`${key} must be a non-negative number.`);
  }
  return {
    ...merged,
    ignorePaths: [...new Set([...DEFAULT_CONFIG.ignorePaths, ...merged.ignorePaths])],
    assetRoots: merged.assetRoots.map((p) => relative(rootDir, resolve(rootDir, p)).split(sep).join('/')),
  };
}

function walk(rootDir, config) {
  const ignored = config.ignorePaths.map(pathMatcher);
  const files = [];
  function visit(directory, prefix = '') {
    const entries = readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, 'en'));
    for (const entry of entries) {
      const path = `${prefix}${entry.name}`;
      if (ignored.some((match) => match(path))) continue;
      const absolute = resolve(directory, entry.name);
      if (entry.isDirectory()) visit(absolute, `${path}/`);
      else if (entry.isFile()) {
        const ext = /^\.env(?:\.|$)/.test(entry.name) ? '.env' : extname(entry.name).toLowerCase();
        if (!scanExtensions.has(ext)) continue;
        const contents = readFileSync(absolute);
        files.push({
          path,
          ext,
          text: contents.toString('utf8'),
          bytes: contents.length,
          gzipBytes: assetExtensions.has(ext) ? gzipSync(contents).length : 0,
        });
      }
    }
  }
  visit(rootDir);
  return files;
}

export function runInvariants(rootDir = '.', options = {}) {
  const start = performance.now();
  const root = resolve(rootDir);
  if (!statSync(root).isDirectory()) throw new TypeError('The invariant root must be a directory.');
  const config = readConfig(root, options);
  const files = walk(root, config);
  const metrics = { totalBundleBytes: 0, totalGzipBytes: 0, maxFileBytes: 0, scannedFiles: files.length };
  const violations = [];
  const context = { rootDir: root, config, files, metrics };
  const rules = Object.entries(RULES).map(([id, check]) => {
    const before = violations.length;
    check(context, (file, offset, message) => violations.push({
      rule: id, severity: 'error', file: file?.path ?? '.', line: file ? lineAt(file.text, offset) : 1, message,
    }));
    const count = violations.length - before;
    return { id, status: count ? 'fail' : 'pass', violations: count };
  });
  return {
    ok: !violations.some(({ severity }) => severity === 'error'),
    rootDir: root,
    checkedFiles: files.length,
    durationMs: performance.now() - start,
    rules,
    violations,
    metrics,
  };
}

export function formatReport(result) {
  const gzipKb = (result.metrics.totalGzipBytes / 1024).toFixed(1);
  const rawKb = (result.metrics.totalBundleBytes / 1024).toFixed(1);
  const summary = `${result.ok ? 'PASS' : 'FAIL'}: ${result.violations.length} error(s) in ${result.checkedFiles} scanned file(s); ${result.metrics.totalBundleBytes} raw bytes (${rawKb} KB) / ${result.metrics.totalGzipBytes} gzip bytes (${gzipKb} KB).`;
  return [summary, ...result.violations.map((item) => `${item.file}:${item.line} [${item.rule}] ${item.message}`)].join('\n');
}

function main(args) {
  let rootDir;
  const options = {};
  let json = false;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--help') {
      console.log('Usage: craft-check [rootDir] [--json] [--config <path>]');
      return;
    }
    if (arg === '--json') json = true;
    else if (arg === '--config') {
      const path = args[++i];
      if (!path || path.startsWith('--')) throw new TypeError('--config needs a path.');
      options.configPath = isAbsolute(path) || !existsSync(path) ? path : resolve(path);
    } else if (arg.startsWith('-') || rootDir !== undefined) throw new TypeError(`Unexpected argument: ${arg}`);
    else rootDir = arg;
  }
  const result = runInvariants(rootDir, options);
  console.log(json ? JSON.stringify(result, null, 2) : formatReport(result));
  process.exitCode = result.ok ? 0 : 1;
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(process.argv.slice(2)); } catch (error) {
    console.error(`craft-check: ${error.message}`);
    process.exitCode = 1;
  }
}
