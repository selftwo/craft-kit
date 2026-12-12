#!/usr/bin/env node
/* @craft-kit/harness v0.3 — Numeric Code Quality & Complexity Backpressure CLI (zero deps) */

import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { basename, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_QUALITY_CONFIG = Object.freeze({
  ignoreDirs: Object.freeze(['node_modules', '.git', '.data', 'docs/screenshots', 'dist', 'tmp']),
  maxLines: 800,
  maxNestingDepth: 10,
  maxCyclomatic: 180,
});

const CODE_EXTS = new Set(['.js', '.mjs', '.ts']);
const SLOP_NAME_PATTERN = /^(?:tmp|temp|scratch|draft|wip|debug|untitled|notes[-_]?tmp|test[-_]?script|todo[-_]?scratch)(?:[-_.].*)?\.(?:md|txt|js|mjs|sh|py)$/i;
const SLOP_EXT_PATTERN = /\.(?:tmp|bak|orig|swp)$/i;

function isRegexStart(prevNonSpace) {
  return !prevNonSpace || '([{:;,=!?&|+-*%^~<>'.includes(prevNonSpace);
}

function stripCommentsAndStrings(code) {
  let out = '';
  let i = 0;
  let prevNonSpace = '';
  const n = code.length;
  while (i < n) {
    const ch = code[i];
    const next = code[i + 1];
    // Single-line comment
    if (ch === '/' && next === '/') {
      while (i < n && code[i] !== '\n') i += 1;
      continue;
    }
    // Block comment
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < n && !(code[i] === '*' && code[i + 1] === '/')) {
        if (code[i] === '\n') out += '\n';
        i += 1;
      }
      i += 2;
      continue;
    }
    // Regex literal
    if (ch === '/' && isRegexStart(prevNonSpace)) {
      i += 1;
      let inClass = false;
      while (i < n && code[i] !== '\n') {
        if (code[i] === '\\') {
          i += 2;
          continue;
        }
        if (code[i] === '[') inClass = true;
        else if (code[i] === ']') inClass = false;
        else if (code[i] === '/' && !inClass) {
          i += 1;
          while (i < n && /[a-z]/i.test(code[i])) i += 1;
          break;
        }
        i += 1;
      }
      out += '""';
      prevNonSpace = '"';
      continue;
    }
    // Single or double quoted string
    if (ch === "'" || ch === '"') {
      const quote = ch;
      i += 1;
      while (i < n && code[i] !== quote) {
        if (code[i] === '\\') i += 2;
        else {
          if (code[i] === '\n') out += '\n';
          i += 1;
        }
      }
      i += 1;
      out += '""';
      prevNonSpace = '"';
      continue;
    }
    // Template literal
    if (ch === '`') {
      i += 1;
      while (i < n && code[i] !== '`') {
        if (code[i] === '\\') i += 2;
        else {
          if (code[i] === '\n') out += '\n';
          i += 1;
        }
      }
      i += 1;
      out += '""';
      prevNonSpace = '"';
      continue;
    }
    out += ch;
    if (!/\s/.test(ch)) prevNonSpace = ch;
    i += 1;
  }
  return out;
}

export function analyzeSourceMetrics(code) {
  const lines = code.length === 0 ? 0 : code.split('\n').length;
  const cleaned = stripCommentsAndStrings(code);

  let depth = 0;
  let maxNestingDepth = 0;
  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    if (ch === '{') {
      depth += 1;
      if (depth > maxNestingDepth) maxNestingDepth = depth;
    } else if (ch === '}') {
      depth = Math.max(0, depth - 1);
    }
  }

  // Estimated cyclomatic complexity: 1 + branch/decision keywords & logical operators
  const branchTokens = cleaned.match(/\b(?:if|for|while|case|catch)\b|&&|\|\||\?\?|\?(?!\.)/g);
  const cyclomaticComplexity = 1 + (branchTokens ? branchTokens.length : 0);

  return { lines, maxNestingDepth, cyclomaticComplexity };
}

export function analyzeQuality(rootDir = '.', options = {}) {
  const start = performance.now();
  const root = resolve(rootDir);
  if (!statSync(root).isDirectory()) {
    throw new TypeError('The quality root must be a directory.');
  }
  const config = {
    ...DEFAULT_QUALITY_CONFIG,
    ...options,
    ignoreDirs: [...new Set([...DEFAULT_QUALITY_CONFIG.ignoreDirs, ...(options.ignoreDirs || [])])],
  };

  const files = [];
  const scratchSlop = [];

  function isIgnoredDir(relPath, name) {
    return config.ignoreDirs.includes(name) || config.ignoreDirs.includes(relPath);
  }

  function visit(dir, prefix = '') {
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, 'en'));
    for (const entry of entries) {
      const rel = `${prefix}${entry.name}`;
      const abs = resolve(dir, entry.name);
      if (entry.isDirectory()) {
        if (!isIgnoredDir(rel, entry.name)) {
          visit(abs, `${rel}/`);
        }
        continue;
      }
      if (!entry.isFile()) continue;

      const base = basename(entry.name);
      if (SLOP_NAME_PATTERN.test(base) || SLOP_EXT_PATTERN.test(base)) {
        scratchSlop.push(rel);
      }

      const ext = extname(entry.name).toLowerCase();
      if (!CODE_EXTS.has(ext)) continue;

      const text = readFileSync(abs, 'utf8');
      const metrics = analyzeSourceMetrics(text);
      const fileWarnings = [];
      if (metrics.lines > config.maxLines) {
        fileWarnings.push(`lines (${metrics.lines}) > ${config.maxLines}`);
      }
      if (metrics.maxNestingDepth > config.maxNestingDepth) {
        fileWarnings.push(`maxNestingDepth (${metrics.maxNestingDepth}) > ${config.maxNestingDepth}`);
      }
      if (metrics.cyclomaticComplexity > config.maxCyclomatic) {
        fileWarnings.push(`cyclomaticComplexity (${metrics.cyclomaticComplexity}) > ${config.maxCyclomatic}`);
      }
      files.push({
        file: rel,
        ...metrics,
        warnings: fileWarnings,
      });
    }
  }

  visit(root);

  const warnings = [];
  for (const item of files) {
    for (const msg of item.warnings) {
      warnings.push({ file: item.file, message: msg });
    }
  }
  for (const slopPath of scratchSlop) {
    warnings.push({ file: slopPath, message: 'Stray temp/scratch file detected.' });
  }

  const totalLines = files.reduce((sum, f) => sum + f.lines, 0);
  const maxFileLines = files.reduce((max, f) => Math.max(max, f.lines), 0);
  const maxNestingDepth = files.reduce((max, f) => Math.max(max, f.maxNestingDepth), 0);
  const maxCyclomatic = files.reduce((max, f) => Math.max(max, f.cyclomaticComplexity), 0);

  return {
    ok: warnings.length === 0,
    rootDir: root,
    durationMs: Number((performance.now() - start).toFixed(2)),
    thresholds: {
      maxLines: config.maxLines,
      maxNestingDepth: config.maxNestingDepth,
      maxCyclomatic: config.maxCyclomatic,
    },
    summary: {
      filesScanned: files.length,
      totalLines,
      maxFileLines,
      maxNestingDepth,
      maxCyclomatic,
      warnings: warnings.length,
      scratchSlopCount: scratchSlop.length,
    },
    warnings,
    scratchSlop,
    files,
  };
}

export function formatQualityReport(result) {
  const s = result.summary;
  const header = `${result.ok ? 'PASS' : 'WARN'}: ${s.filesScanned} file(s), ${s.totalLines} lines (max ${s.maxFileLines}/${result.thresholds.maxLines}), max depth ${s.maxNestingDepth}, max cyclomatic ${s.maxCyclomatic}, scratch slop ${s.scratchSlopCount}.`;
  const rows = result.files
    .slice()
    .sort((a, b) => b.lines - a.lines)
    .slice(0, 12)
    .map((f) => `  ${f.file.padEnd(42)} lines=${String(f.lines).padStart(4)}  depth=${String(f.maxNestingDepth).padStart(2)}  cc=${String(f.cyclomaticComplexity).padStart(3)}${f.warnings.length ? `  [! ${f.warnings.join('; ')}]` : ''}`);
  const slopLines = result.scratchSlop.map((p) => `  [SLOP] ${p}`);
  return [header, ...rows, ...slopLines].join('\n');
}

function main(args) {
  let rootDir;
  let json = false;
  let strict = false;
  const options = {};

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--help' || arg === '-h') {
      console.log('Usage: craft-quality [rootDir] [--json] [--strict] [--max-lines <n>]');
      return;
    }
    if (arg === '--json') json = true;
    else if (arg === '--strict') strict = true;
    else if (arg === '--max-lines') {
      const val = Number(args[++i]);
      if (!Number.isFinite(val) || val <= 0) throw new TypeError('--max-lines needs a positive number.');
      options.maxLines = val;
    } else if (arg.startsWith('-') || rootDir !== undefined) {
      throw new TypeError(`Unexpected argument: ${arg}`);
    } else {
      rootDir = arg;
    }
  }

  const result = analyzeQuality(rootDir, options);
  console.log(json ? JSON.stringify(result, null, 2) : formatQualityReport(result));
  if (strict && !result.ok) {
    process.exitCode = 1;
  }
}

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(process.argv.slice(2)); } catch (error) {
    console.error(`craft-quality: ${error.message}`);
    process.exitCode = 1;
  }
}
