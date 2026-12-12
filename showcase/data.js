/* craft-kit v0.3 Showcase — Static reference datasets & fixtures */

export const RULE_META = {
  'no-plaintext-secrets': {
    category: 'Security',
    contract: 'Zero API keys, tokens, or private keys in source',
  },
  'no-transition-all': {
    category: 'CSS Craft',
    contract: 'Explicit transition properties only (no transition: all)',
  },
  'no-mac-only-glyphs': {
    category: 'Cross-Platform',
    contract: 'Cross-platform labels (Ctrl+K), zero raw Mac glyphs',
  },
  'motion-duration-budget': {
    category: 'Motion',
    contract: 'UI <= 250ms, Overlays <= 450ms, Ambient infinite >= 1400ms',
  },
  'no-ease-in-ui': {
    category: 'Motion',
    contract: 'Ban sluggish ease-in on UI motion; use custom ease-out/in-out',
  },
  'no-scale-zero': {
    category: 'Motion',
    contract: 'Never animate from scale(0); start entrances from scale(0.95)+',
  },
  'no-pointer-layout-drag': {
    category: 'Performance',
    contract: 'Compositor translate3d() in pointermove (zero .style.left/top)',
  },
  'no-nuclear-reduced-motion': {
    category: 'Accessibility',
    contract: 'OS prefers-reduced-motion preserves gentle opacity/color cues',
  },
  'bundle-budget': {
    category: 'Performance',
    contract: 'Total JS+CSS <= 320 KB raw / <= 80 KB gzip; max file <= 64 KB',
  },
  'no-dead-prose-links': {
    category: 'Docs & HTML',
    contract: 'Every relative Markdown/HTML link resolves on disk',
  },
  'no-unguarded-write-routes': {
    category: 'Security',
    contract: 'All POST/PUT/PATCH/DELETE handlers call an origin guard',
  },
  'no-external-network-assets': {
    category: 'Offline',
    contract: 'Zero http(s) asset URLs in HTML or CSS',
  },
};

export const THEME_LABELS = {
  light: 'Light',
  dark: 'Dark',
  paper: 'Paper & Ink',
  charcoal: 'Warm Charcoal',
};

export const DENSITY_ROWS = {
  comfortable: '42px',
  compact: '28px',
  utility: '48px',
  vault: '40px',
  workspace: '52px',
};

export const TOAST_SAMPLES = {
  info: { title: 'Offline loopback active', message: 'Hover to pause timer or swipe horizontally to dismiss.', tone: 'info' },
  pos: { title: 'Invariant gate passed', message: 'All 12 repository rules passed with 0 violations.', tone: 'pos' },
  warn: { title: 'Brief changed since last read', message: 'FNV-1a hash mismatch detected in reader.', tone: 'warn' },
  neg: { title: 'First divergence at Step #4', message: 'Candidate run violated offline asset policy.', tone: 'neg' },
};

export function createBaseBrief() {
  return {
    id: 'brief-zero-bloat-arch',
    title: 'Zero-Bloat Client Prototype Architecture',
    blocks: [
      {
        id: 'spine',
        heading: '1. Single-Spine Local Architecture',
        summary: 'Ship one loopback Node.js server with zero external dependencies so demos run identically on airplane Wi-Fi or locked-down client laptops.',
        full: 'Ship one loopback Node.js server bound strictly to 127.0.0.1 with zero runtime dependencies and zero build toolchains. Every CSS token file, ES module primitive, and SQLite trace database lives locally on disk so stakeholder walkthroughs never stall on corporate proxies, expired tokens, or CDN outages.',
      },
      {
        id: 'tokens',
        heading: '2. Overhead-Lit Surfaces & Tactile Motion',
        summary: 'Combine warm rag-paper and candlelight-charcoal surfaces with 4-level overhead light, 5 density profiles, and Emil Kowalski semantic motion curves.',
        full: 'Centralize visual taste inside four small stylesheets: tokens.css for semantic palettes and custom easing curves, editorial.css for warm Paper & Ink and Charcoal fine-dining surfaces, base.css for tactile controls and @starting-style portals, and density-motion.css for 5 spatial profiles plus a hard 0-animation kill-switch.',
      },
      {
        id: 'traces',
        heading: '3. Verifiable SQLite Traces & First-Divergence Diff',
        summary: 'Persist agent runs to node:sqlite with FTS5 search, automatic secret redaction, and instant step-level first-divergence highlighting.',
        full: 'Every workflow execution writes structured events to an append-only JSONL log and a local SQLite database with FTS5 indexing. Sensitive headers and API keys are redacted before touching disk, and comparing a baseline prompt against a candidate highlights the exact first step where behavior diverges.',
      },
      {
        id: 'handoff',
        heading: '4. Agent-Ready Directive Handoff',
        summary: 'Capture inline (( directive )), [FREEZE], and [?] notes per block and export structured JSON or Markdown straight to the next coding pass.',
        full: 'Reviewers annotate individual sections inline using lightweight directive, freeze, and question tags persisted in localStorage. One click exports a deterministic JSON or Markdown handoff stamped with the FNV-1a content hash so implementing agents know exactly which revision was reviewed.',
      },
    ],
  };
}

export const SIGNAL_QUEUE_ITEMS = [
  {
    id: 'sig-1',
    title: 'Brief: Zero-Bloat Client Prototype Architecture',
    meta: 'Reader · Architecture memo · v0.3',
    signal: 'unread',
  },
  {
    id: 'sig-2',
    title: 'Release Gate · Candidate Prompt v2',
    meta: 'Diff · Diverged at Step #4 (select_asset_delivery)',
    signal: 'blocked',
  },
  {
    id: 'sig-3',
    title: 'Token Contract · Overhead-Lit Surface Levels',
    meta: 'Tokens · Panel, Card, Floating, Overlay & Recessed Well calibrated',
    signal: 'changed',
  },
  {
    id: 'sig-4',
    title: 'Security Gate · Guarded Write Routes',
    meta: 'Invariants · assertLocalOrigin active on /api/traces',
    signal: 'seen',
  },
  {
    id: 'sig-5',
    title: 'Discovery Intake · Air-Gapped Portal Checklist',
    meta: 'Scaffolder · Pending reviewer confirmation',
    signal: 'unread',
  },
];

export const STUDIO_SOURCE = {
  title: 'Primary Research Notes',
  sections: [
    {
      id: 'src-cadence',
      heading: 'Field Note 01 · Prototype Cadence',
      text: 'Solo consultants spend 65% of week one rebuilding tables, drawers, and theme switches before testing a single client hypothesis.',
      quote: 'Solo consultants spend 65% of week one rebuilding tables, drawers, and theme switches.',
    },
    {
      id: 'src-editorial',
      heading: 'Field Note 02 · Quiet Writing Sanctuary',
      text: 'Decision makers read 64ch serif memos twice as carefully as dense slide decks when every metric links to local proof.',
      quote: 'Decision makers read 64ch serif memos twice as carefully as dense slide decks.',
    },
  ],
};

export const STUDIO_DRAFT = 'Our team can leverage craft-kit in order to cut prototype setup time by 85% in Q2 2026. The engagement owner must approve the very lean 320KB bundle budget before handoff.';

export const BOARD_SECTIONS = [
  { id: 'sec-framing', title: 'I. Framing & Thesis', x: 20, y: 16 },
  { id: 'sec-evidence', title: 'II. Proof & Open Calls', x: 304, y: 16 },
];

export const BOARD_CARDS = [
  {
    id: 'card-prose',
    kind: 'prose',
    stage: 'final',
    title: '85/15 Spine Thesis',
    body: 'Reuse tokens, studio primitives, SQLite traces, and 12 invariants across every client prototype.',
    x: 20,
    y: 64,
  },
  {
    id: 'card-quote',
    kind: 'quote',
    stage: 'sketched',
    title: 'Quiet Sanctuary Note',
    body: '"Warm linen rag paper and whisper top rims turn software into a quiet place to write and decide."',
    x: 20,
    y: 224,
  },
  {
    id: 'card-figure',
    kind: 'figure',
    stage: 'sketched',
    title: 'Compositor Drag Fig. 1',
    body: 'translate3d() with cached bounds & Apple rubber-band snap-back — zero layout thrash.',
    x: 304,
    y: 64,
  },
  {
    id: 'card-question',
    kind: 'question',
    stage: 'idea',
    title: 'Default Density Profile',
    body: 'Should advisory review workspaces default to Utility (48px) or Workspace (52px)?',
    x: 304,
    y: 224,
  },
];

export const DECISION_SAMPLE = {
  title: 'Promote Craft-Kit v0.3 Release Candidate',
  subtitle: 'Local verification snapshot · host-verified metrics separated from agent narrative',
  verifiedTitle: 'Verified Facts',
  verifiedFacts: [
    { label: 'Invariant Gate', value: '12 / 12 PASS', tone: 'pos' },
    { label: 'External Requests', value: '0 external', tone: 'pos' },
    { label: 'Runtime Deps', value: '0 npm packages', tone: 'pos' },
    { label: 'Command Palette', value: '0 ms motion', tone: 'pos' },
  ],
  unverifiedLabel: 'Unverified',
  unverifiedRationale: 'Agent summary: "This release removes layout-thrashing pointer drags, replaces strobe pulses with calm 2000ms opacity cues, and introduces two-zone trust separation so reviewers inspect hard facts before acting on agent prose."',
  approveLabel: 'Approve Release',
  rejectLabel: 'Hold for Review',
  settleMs: 600,
};
