import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const rootDir = fileURLToPath(new URL('../', import.meta.url));
const screenshotsDir = resolve(rootDir, process.env.CRAFT_KIT_SCREENSHOTS_DIR || 'docs/screenshots');
const target = process.env.CRAFT_KIT_URL || 'http://127.0.0.1:8798';
const viewports = [{ width: 1440, height: 900 }, { width: 1280, height: 800 }];
const largeShots = {
  initial: '01-showcase-1440-light.png',
  drawer: '03-compact-drawer-dark.png',
  palette: '04-command-palette.png',
  reader: '05-reader-annotations.png',
  paper: '06-editorial-paper.png',
  studio: '07-split-studio-popover.png',
  board: '08-spatial-board-canvas.png',
  v03Paper: '09-v03-fine-dining-paper.png',
  v03Decision: '10-v03-decision-confirm.png',
  v03Charcoal: '11-v03-fine-dining-charcoal.png',
};
const report = { url: target, checks: [], screenshots: [] };

function loadPlaywright() {
  const globalRequire = createRequire('/opt/homebrew/lib/node_modules/');
  const localRequire = createRequire(import.meta.url);
  for (const [require, pkg] of [[globalRequire, '@playwright/test'], [localRequire, 'playwright'], [localRequire, '@playwright/test']]) {
    let entry;
    try { entry = require.resolve(pkg); } catch (error) {
      if (error.code !== 'MODULE_NOT_FOUND') throw error;
      continue;
    }
    return require(entry);
  }
  throw new Error('Playwright not found. Install playwright or @playwright/test and run playwright install chromium.');
}

function isLoopback(url) {
  return url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname);
}

function isAllowed(url) {
  const parsed = new URL(url);
  return isLoopback(parsed) || parsed.protocol === 'data:' || parsed.protocol === 'blob:';
}

async function health(url) {
  try {
    const response = await fetch(new URL('/api/health', url), { signal: AbortSignal.timeout(800), redirect: 'error' });
    await response.text();
    return response.ok;
  } catch {
    return false;
  }
}

function spawnShowcase(port) {
  const child = spawn(process.execPath, ['showcase/server.mjs'], {
    cwd: rootDir, env: { ...process.env, PORT: port }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const closed = once(child, 'close');
  closed.catch(() => {});
  let stderr = '';
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (chunk) => { stderr = (stderr + chunk).slice(-4000); });
  const lines = createInterface({ input: child.stdout });
  const announced = new Promise((resolve) => {
    lines.on('line', (line) => {
      const match = /showcase listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(line);
      if (match) resolve(match[1]);
    });
  });
  return {
    async ready() {
      const signal = new AbortController();
      try {
        const url = await Promise.race([
          announced,
          closed.then(([code, event]) => { throw new Error(`Showcase exited (${code ?? event}): ${stderr}`); }),
          delay(5000, undefined, { signal: signal.signal }).then(() => { throw new Error(`Showcase did not announce a port: ${stderr}`); }),
        ]);
        for (let attempts = 0; attempts < 20; attempts++) {
          if (await health(url)) return url;
          if (child.exitCode !== null || child.signalCode !== null) break;
          await delay(100);
        }
        throw new Error(`No healthy showcase at ${url}: ${stderr}`);
      } finally { signal.abort(); }
    },
    async stop() {
      lines.close();
      child.kill('SIGTERM');
      const forceStop = setTimeout(() => child.kill('SIGKILL'), 2000);
      try { await closed.catch(() => {}); } finally { clearTimeout(forceStop); }
    },
  };
}

function describeError(error) {
  return error instanceof Error ? error.message : String(error);
}

async function check(viewport, name, assertion) {
  try {
    const details = await assertion();
    report.checks.push({ viewport, name, ok: true, ...(details === undefined ? {} : { details }) });
    return details;
  } catch (error) {
    report.checks.push({ viewport, name, ok: false, error: describeError(error) });
    throw error;
  }
}

async function screenshot(page, name) {
  if (!name) return;
  await mkdir(screenshotsDir, { recursive: true });
  const path = resolve(screenshotsDir, name);
  await page.screenshot({ path, type: 'png', scale: 'device', animations: 'disabled' });
  report.screenshots.push(path);
}

async function averageRowHeight(rows) {
  await rows.first().waitFor({ state: 'visible' });
  return rows.evaluateAll((elements) => elements.reduce((sum, row) => sum + row.getBoundingClientRect().height, 0) / elements.length);
}

async function runViewport(browser, url, viewport) {
  const label = `${viewport.width}x${viewport.height}`;
  const shots = viewport.width === 1440 ? largeShots : { initial: '02-showcase-1280-light.png' };
  const externalRequests = new Set();
  const consoleErrors = [];
  const pageErrors = [];
  const failedRequests = [];
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2, colorScheme: 'light', serviceWorkers: 'block' });
  context.setDefaultTimeout(5000);
  let setup = false;
  try {
    await context.route('**/*', (route) => {
      const requestUrl = route.request().url();
      if (isAllowed(requestUrl)) return route.continue();
      externalRequests.add(requestUrl);
      return route.abort('internetdisconnected');
    });
    // Also flag destinations reached via a redirect, which don't invoke a new route handler.
    context.on('request', (request) => {
      if (!isAllowed(request.url())) externalRequests.add(request.url());
    });
    await context.routeWebSocket(/.*/, (socket) => {
      externalRequests.add(socket.url());
      return socket.close();
    });
    context.on('requestfailed', (request) => failedRequests.push({ url: request.url(), error: request.failure()?.errorText }));
    context.on('page', (page) => {
      page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
      page.on('pageerror', (error) => pageErrors.push(error.message));
    });
    const page = await context.newPage();
    setup = true;
    const step = (name, assertion) => check(label, name, assertion);
    const html = page.locator('html');
    const drawer = page.locator('.ck-drawer');
    const palette = page.locator('.ck-palette');
    const reader = page.locator('.ck-reader');
    const invariants = page.getByTestId('invariants-table');
    const annotation = 'Keep token budget under 200KB';
    const attribute = async (key, expected) => {
      await html.and(page.locator(`[data-${key}="${expected}"]`)).waitFor({ state: 'attached' });
      assert.equal(await html.getAttribute(`data-${key}`), expected);
    };

    await step('workbench loads in default light, comfortable, motion-on mode and health reports v0.3.0', async () => {
      const response = await page.goto(url, { waitUntil: 'networkidle' });
      assert.equal(response?.status(), 200);
      await attribute('theme', 'light');
      await attribute('density', 'comfortable');
      await attribute('motion', 'on');
      const healthJson = await page.evaluate(() => fetch('/api/health').then((r) => r.json()));
      assert.equal(healthJson.version, '0.3.0');
    });
    await step('zero horizontal overflow at comfortable density', async () => {
      const dimensions = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }));
      assert.ok(dimensions.scrollWidth <= dimensions.innerWidth, `document is wider than viewport: ${JSON.stringify(dimensions)}`);
      return { ...dimensions, overflowPx: 0 };
    });
    const rows = (await invariants.count() ? invariants : page.locator('.table-wrap table').first()).locator('tbody tr');
    const comfortable = await step('measure average comfortable table row height', async () => {
      const px = await averageRowHeight(rows);
      assert.ok(Number.isFinite(px) && px > 0, 'expected rendered invariant rows');
      return px;
    });
    await screenshot(page, shots.initial);

    await step('Control+Shift+L opens preferences', async () => {
      await page.keyboard.press('Control+Shift+L');
      await drawer.waitFor({ state: 'visible' });
    });
    await step('compact preference shrinks the same table rows', async () => {
      await drawer.locator('[data-pref-key="density"][data-pref-value="compact"]').click();
      await attribute('density', 'compact');
      const compact = await averageRowHeight(rows);
      assert.ok(compact > 0 && compact < comfortable, `expected compact < comfortable: ${compact}px >= ${comfortable}px`);
      return { comfortablePx: comfortable, compactPx: compact, shrinkPx: comfortable - compact };
    });
    await step('turning motion off leaves zero running animations', async () => {
      await drawer.locator('[data-pref-key="motion"][data-pref-value="off"]').click();
      await attribute('motion', 'off');
      const count = await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => {
        resolve(document.getAnimations().filter((animation) => animation.playState === 'running').length);
      })));
      assert.equal(count, 0);
      return count;
    });
    await step('dark theme applies with compact density and motion still off', async () => {
      await drawer.locator('[data-pref-key="theme"][data-pref-value="dark"]').click();
      await attribute('theme', 'dark');
      await attribute('density', 'compact');
      await attribute('motion', 'off');
    });
    await screenshot(page, shots.drawer);
    await step('Escape closes preferences', async () => {
      await page.keyboard.press('Escape');
      await drawer.waitFor({ state: 'hidden' });
    });

    await step('Control+K opens the palette and fuzzy filtering renders a highlighted option', async () => {
      await page.keyboard.press('Control+K');
      await palette.waitFor({ state: 'visible' });
      await palette.getByRole('combobox').fill('dark');
      await palette.getByRole('option', { name: /dark/i }).locator('mark').first().waitFor({ state: 'visible' });
    });
    await screenshot(page, shots.palette);
    await step('Enter executes the palette command, switching theme and closing the palette', async () => {
      await palette.getByRole('combobox').press('Enter');
      await palette.waitFor({ state: 'hidden' });
      await attribute('theme', 'light');
    });

    const block = reader.locator('.ck-reader-block').first();
    const saved = block.locator('.ck-chip[data-type="directive"]').getByText(`(( ${annotation} ))`, { exact: true });
    await step('saving a Reader directive renders it inline on its block', async () => {
      await block.locator('.ck-reader-annotate-btn').click();
      const composer = block.locator('.ck-composer');
      await composer.getByRole('textbox').fill(annotation);
      await composer.getByRole('button', { name: 'Save', exact: true }).click();
      await saved.waitFor({ state: 'visible' });
    });
    if (shots.reader) {
      await page.evaluate(() => document.querySelector('.ck-reader').scrollIntoView({ block: 'start' }));
      await screenshot(page, shots.reader);
    }
    await step('inline annotation and compact/motion-off preferences survive reload', async () => {
      const response = await page.reload({ waitUntil: 'networkidle' });
      assert.equal(response?.status(), 200);
      await saved.waitFor({ state: 'visible' });
      await attribute('density', 'compact');
      await attribute('motion', 'off');
    });

    // v0.2 Editorial Soul, Split Studio, Spatial Board & 85/15 Playbook checks
    await step('Editorial Paper & Ink and Warm Charcoal themes apply with terracotta --agent token and 0px overflow', async () => {
      await page.locator('[data-theme-pick="paper"]').click();
      await attribute('theme', 'paper');
      const paperTokens = await page.evaluate(() => {
        const s = getComputedStyle(document.documentElement);
        return {
          accent: s.getPropertyValue('--accent').trim(),
          agent: s.getPropertyValue('--agent').trim(),
          overflow: document.documentElement.scrollWidth - window.innerWidth,
        };
      });
      assert.equal(paperTokens.accent, '#1f5c4a');
      assert.equal(paperTokens.agent, '#b85134');
      assert.ok(paperTokens.overflow <= 0, `Paper overflow: ${paperTokens.overflow}`);
      if (shots.paper) {
        await page.evaluate(() => document.getElementById('editorial-section').scrollIntoView({ block: 'start' }));
        await screenshot(page, shots.paper);
      }
      await page.locator('[data-theme-pick="charcoal"]').click();
      await attribute('theme', 'charcoal');
      await page.locator('[data-theme-pick="paper"]').click();
      await attribute('theme', 'paper');
      return paperTokens;
    });

    await step('Split Studio pins source quote, opens surgical mark popover, accepts edit, and renders word diff', async () => {
      const studio = page.getByTestId('split-studio');
      await studio.locator('[data-pin-section]').first().click();
      await studio.locator('.ck-pinned-quote').first().waitFor({ state: 'visible' });

      const redMark = studio.locator('.ck-ed-mark[data-tone="red"]').first();
      await redMark.click();
      const popover = studio.locator('.ck-mark-popover');
      await popover.waitFor({ state: 'visible' });
      if (shots.studio) {
        await page.evaluate(() => document.getElementById('studio-section').scrollIntoView({ block: 'start' }));
        await screenshot(page, shots.studio);
      }
      await popover.locator('[data-mark-action="accept"]').click();
      await popover.waitFor({ state: 'detached' });

      await studio.locator('[data-lens-mode="diff"]').click();
      await studio.locator('.ck-wdiff-add').first().waitFor({ state: 'visible' });
      await studio.locator('.ck-wdiff-del').first().waitFor({ state: 'visible' });
    });

    await step('Spatial Board cycles card stages and switches to Spatial Canvas with floating headers and 0px overflow', async () => {
      const board = page.getByTestId('spatial-board');
      const stageBtn = board.locator('[data-action="cycle-stage"]').first();
      const beforeStage = await stageBtn.getAttribute('data-stage');
      await stageBtn.click();
      const afterStage = await board.locator('[data-action="cycle-stage"]').first().getAttribute('data-stage');
      assert.notEqual(afterStage, beforeStage);

      await board.locator('[data-board-mode="canvas"]').click();
      await board.locator('.ck-board-canvas').waitFor({ state: 'visible' });
      await board.locator('.ck-board-section').first().waitFor({ state: 'visible' });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(overflow <= 0, `Canvas overflow: ${overflow}`);
      if (shots.board) {
        await page.evaluate(() => document.getElementById('board-section').scrollIntoView({ block: 'start' }));
        await screenshot(page, shots.board);
      }
    });

    await step('85/15 Playbook tab displays all 3 copyable consultant template commands', async () => {
      await page.locator('#section-tabs [data-tab="scaffold"]').click();
      const scaffold = page.getByTestId('scaffold-section');
      await scaffold.waitFor({ state: 'visible' });
      const text = await scaffold.textContent();
      assert.match(text, /--template ops-workbench/);
      assert.match(text, /--template reading-studio/);
      assert.match(text, /--template decision-hub/);
      await page.locator('#section-tabs [data-tab="all"]').click();
    });

    // v0.3 Fine-Dining Surfaces, DecisionCard + SettleGuard, ConfirmButton & Charcoal shots
    await step('v0.3 DecisionCard separates Verified Facts from recessed Unverified well with SettleGuard, and ConfirmButton arms in place', async () => {
      await page.locator('[data-theme-pick="paper"]').click();
      await attribute('theme', 'paper');
      // Restore comfortable density & motion on for clean v0.3 screenshots
      await page.keyboard.press('Control+Shift+L');
      await drawer.waitFor({ state: 'visible' });
      await drawer.locator('[data-pref-key="density"][data-pref-value="comfortable"]').click();
      await drawer.locator('[data-pref-key="motion"][data-pref-value="on"]').click();
      await page.keyboard.press('Escape');
      await drawer.waitFor({ state: 'hidden' });

      if (shots.v03Paper) {
        await page.evaluate(() => {
          document.querySelectorAll('.ck-toast-dismiss').forEach((b) => b.click());
          window.scrollTo(0, 0);
        });
        await delay(220);
        await screenshot(page, shots.v03Paper);
      }

      const trustSection = page.getByTestId('trust-section');
      const decisionCard = trustSection.locator('.ck-decision-card');
      await decisionCard.locator('[data-zone="verified"]').waitFor({ state: 'visible' });
      await decisionCard.locator('[data-zone="unverified"]').waitFor({ state: 'visible' });
      const unverifiedTag = await decisionCard.locator('.ck-unverified-tag').textContent();
      assert.equal(unverifiedTag.trim(), 'Unverified');

      // Scroll trust-section into view first so SettleGuard click executes inside the 600ms window
      await page.evaluate(() => document.getElementById('trust-section').scrollIntoView({ block: 'start' }));
      await page.getByTestId('rearm-settle-btn').click();
      const approveBtn = decisionCard.locator('[data-decision-action="approve"]');
      assert.equal(await approveBtn.getAttribute('data-settling'), 'true');
      await approveBtn.evaluate((el) => el.click());
      assert.equal(await decisionCard.getAttribute('data-decision-state'), 'pending');

      // Arm ConfirmButton in place (1st click arms)
      const confirmBtn = trustSection.locator('.ck-confirm-btn').first();
      await confirmBtn.click();
      assert.equal(await confirmBtn.getAttribute('data-confirm-state'), 'armed');

      // Wait for SettleGuard to clear
      await decisionCard.and(page.locator('[data-settled="true"]')).waitFor({ state: 'attached' });
      if (shots.v03Decision) {
        await page.evaluate(() => {
          document.querySelectorAll('.ck-toast-dismiss').forEach((b) => b.click());
          document.getElementById('trust-section').scrollIntoView({ block: 'start' });
        });
        await delay(220);
        await screenshot(page, shots.v03Decision);
      }

      // 2nd click confirms in place; approve clears decision
      await confirmBtn.click();
      assert.equal(await confirmBtn.getAttribute('data-confirm-state'), 'idle');
      await approveBtn.click();
      assert.equal(await decisionCard.getAttribute('data-decision-state'), 'approved');

      // Switch to Warm Charcoal fine-dining theme & verify 0px overflow
      await page.locator('[data-theme-pick="charcoal"]').click();
      await attribute('theme', 'charcoal');
      const charcoalOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(charcoalOverflow <= 0, `Charcoal overflow: ${charcoalOverflow}`);
      if (shots.v03Charcoal) {
        await page.evaluate(() => {
          document.querySelectorAll('.ck-toast-dismiss').forEach((b) => b.click());
          window.scrollTo(0, 0);
        });
        await delay(220);
        await screenshot(page, shots.v03Charcoal);
      }
    });
  } catch (error) {
    if (!setup || report.checks.at(-1)?.ok !== false) {
      report.checks.push({ viewport: label, name: 'complete viewport flow and screenshots', ok: false, error: describeError(error) });
    }
  } finally {
    try { await context.close(); } finally {
      for (const [name, events] of [
        ['zero external network requests', [...externalRequests]], ['zero console errors', consoleErrors],
        ['zero page errors', pageErrors], ['zero failed requests', failedRequests],
      ]) {
        report.checks.push({ viewport: label, name, ok: events.length === 0, details: events });
      }
    }
  }
}

let browser;
let showcase;
try {
  const base = new URL(target);
  assert.ok(isLoopback(base), 'CRAFT_KIT_URL must be an http://127.0.0.1 or http://localhost URL');
  const forceSpawn = process.argv.includes('--spawn');
  if (forceSpawn || !await health(base)) {
    showcase = spawnShowcase(forceSpawn ? '0' : base.port || '80');
    base.host = new URL(await showcase.ready()).host;
  }
  report.url = base.href;
  const { chromium } = loadPlaywright();
  // Chromium bypasses Playwright routing for some traffic, including redirect hops.
  // Keep any non-loopback traffic pointed at a closed local port as a second gate.
  browser = await chromium.launch({
    headless: true,
    proxy: { server: 'http://127.0.0.1:1', bypass: 'localhost,127.0.0.1' },
  });
  for (const viewport of viewports) await runViewport(browser, base.href, viewport);
} catch (error) {
  report.checks.push({ viewport: null, name: 'start showcase and run Chromium', ok: false, error: describeError(error) });
} finally {
  const cleanup = await Promise.allSettled([browser?.close(), showcase?.stop()]);
  for (const result of cleanup) {
    if (result.status === 'rejected') {
      report.checks.push({ viewport: null, name: 'clean up browser and owned server', ok: false, error: describeError(result.reason) });
    }
  }
}

const failures = report.checks.filter(({ ok }) => !ok);
report.ok = failures.length === 0;
console.log(JSON.stringify(report, null, 2));
console.log(`${report.ok ? 'PASS' : 'FAIL'}: ${report.checks.length - failures.length}/${report.checks.length} checks passed; ${report.screenshots.length} screenshots saved.`);
for (const { viewport, name, error, details } of failures) {
  console.log(`  ${viewport ?? 'Setup'}: ${name} — ${error ?? JSON.stringify(details)}`);
}
for (const path of report.screenshots) console.log(`  Saved: ${path}`);
process.exitCode = report.ok ? 0 : 1;
