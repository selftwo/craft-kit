# craft-kit

Zero-bloat, offline-first reusable Component, CLI, Trace, and Invariants spine for solo consultants, AI product builders, and lean engineering teams.

Every token stylesheet, UI primitive, SQLite FTS5 trace store, and invariant check runs locally with **zero runtime dependencies**, **zero build steps**, and **zero external network requests**.

## Offline-First Guarantee

- **0 external requests:** No CDNs, no Google Fonts, no analytics scripts, and no remote CSS/JS imports.
- **Loopback-only by default:** Local servers bind strictly to `127.0.0.1` and guard every write route against cross-origin requests.
- **Native Node.js runtime:** Built directly on Node.js (`>=26.0.0`) using `node:http`, `node:sqlite`, and standard ES modules.

## 30-Second Quickstart

```bash
# 1. Launch the local Kitchen-Sink & Consulting Playbook showcase
./kit start

# 2. Open in your browser
#    http://127.0.0.1:8798

# 3. Run all 8 executable repository invariants
./kit check

# 4. Stop the detached showcase server when done
./kit stop
```

You can also run the server in the foreground (`./kit start --foreground`) or override the loopback port (`PORT=8800 ./kit start`).

## Packages & Architecture

| Package / Area | Entrypoint | What It Provides |
| --- | --- | --- |
| `@craft-kit/tokens` | [packages/tokens/index.js](./packages/tokens/index.js) | Light/Dark palette ([tokens.css](./packages/tokens/tokens.css)), Editorial Soul **Paper & Ink** + **Warm Charcoal** themes ([editorial.css](./packages/tokens/editorial.css)), global unstyled-control shield & tables ([base.css](./packages/tokens/base.css)), Comfortable/Compact density & 0-animation motion kill-switch ([density-motion.css](./packages/tokens/density-motion.css)), and persistent preferences controller ([prefs.js](./packages/tokens/prefs.js)). |
| `@craft-kit/primitives` | [packages/primitives/index.js](./packages/primitives/index.js) | Fuzzy Command Palette ([command-palette.js](./packages/primitives/command-palette.js)), DialKit Preferences Drawer ([prefs-drawer.js](./packages/primitives/prefs-drawer.js)), stacking-context-immune Portal Modal & Toast Manager ([portal-toast.js](./packages/primitives/portal-toast.js)), Reader & Annotator with FNV-1a freshness hash ([reader-annotator.js](./packages/primitives/reader-annotator.js)), Signals Strip + First-Divergence Diff ([diff-signals.js](./packages/primitives/diff-signals.js)), Split Read/Write Editorial Studio ([split-studio.js](./packages/primitives/split-studio.js)), and Lanes / Spatial Canvas Board ([spatial-board.js](./packages/primitives/spatial-board.js)). |
| `@craft-kit/harness` | [packages/harness/index.js](./packages/harness/index.js) | 8 executable repository invariants ([check-invariants.mjs](./packages/harness/check-invariants.mjs)), `node:sqlite` + FTS5 + JSONL trace store with secret redaction ([trace-store.mjs](./packages/harness/trace-store.mjs)), and 3-template 60-second consultant scaffolder ([craft-init.mjs](./packages/harness/bin/craft-init.mjs)). |
| Local Showcase | [showcase/server.mjs](./showcase/server.mjs) | Live loopback workbench ([index.html](./showcase/index.html), [app.js](./showcase/app.js), [showcase.css](./showcase/showcase.css)) wired to real SQLite runs and live invariant checks. |

## Keyboard Shortcuts

All shortcuts use cross-platform labels and avoid Mac-only modifier glyphs:

| Shortcut | Action |
| --- | --- |
| `Ctrl+K` (or `Cmd+K` on macOS) | Open / toggle the fuzzy Command Palette |
| `Ctrl+Shift+L` (or `Cmd+Shift+L` on macOS) | Open / toggle the Workspace Preferences Drawer |
| `ArrowUp` / `ArrowDown` / `Enter` | Navigate and execute palette commands |
| `Escape` | Close active palette, drawer, or portalled modal and restore focus |

## 8 Executable Invariants

Run `node packages/harness/check-invariants.mjs .` (or `./kit check`) at any time to verify every guardrail:

| Rule ID | Category | Contract |
| --- | --- | --- |
| `no-plaintext-secrets` | Security | Blocks API keys (`sk-`, `ghp_`, `AKIA`, etc.), private key headers, and plaintext secret assignments in source files. |
| `no-transition-all` | CSS Craft | Rejects `transition: all` and `transition-property: all`; requires explicit animated properties. |
| `no-mac-only-glyphs` | Cross-Platform | Rejects raw Mac modifier symbols in UI code, HTML, and CSS in favor of cross-platform names (`Ctrl+K`). |
| `motion-duration-budget` | Motion | Enforces every CSS transition, animation, and `--dur*` token duration `<= 180ms`. |
| `bundle-budget` | Performance | Enforces total JS + CSS across asset roots `<= 256 KB` and largest single file `<= 64 KB`. |
| `no-dead-prose-links` | Docs & HTML | Verifies every relative Markdown and HTML link resolves to an existing file on disk. |
| `no-unguarded-write-routes` | Security | Requires every `POST`/`PUT`/`PATCH`/`DELETE` handler to carry an explicit local origin or auth guard. |
| `no-external-network-assets` | Offline | Rejects any `http://` or `https://` stylesheet, script, font, or `@import` URL in HTML and CSS. |

## 60-Second Prototype Scaffolder (`craft-init`)

Bootstrap a standalone offline prototype from 3 built-in templates (`ops-workbench`, `reading-studio`, `decision-hub`):

```bash
# Operational tables, KPIs, drawer, palette, traces & invariants
./kit init ops-demo --template ops-workbench --dir ./ops-demo

# Paper & Ink split read/write studio, spatial board & trace store
./kit init memo-studio --template reading-studio --dir ./memo-studio

# Executive decision cards + Copy Answers JSON review loop
./kit init exec-review --template decision-hub --dir ./exec-review

cd ./memo-studio
npm start
npm run check
```

## Agent Integration

See [skill.md](./skill.md) for the machine-readable command contract, HTTP API endpoints, `trace-store.mjs` API, and the `craft-kit.reader-handoff.v1` JSON/Markdown annotation schema.

## License

MIT — see [LICENSE](./LICENSE).
