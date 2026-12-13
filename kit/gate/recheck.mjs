/**
 * Recheck: after one full UI audit, later gate runs re-audit only the routes a change can reach.
 *
 * RM-PM run 5 ran the full audit (3,915 page checks, ~1 h 45 min with 2 workers) five times; the
 * fifth run was for 2 errors fixed in one shared component. With `npm run qa:gate -- --recheck`
 * the audit re-runs only:
 *   - routes whose page loaded a file that changed since the baseline (per-route module list,
 *     recorded from the dev server's module requests: pages are lazy, so a route loads only its
 *     own page's modules plus the shell);
 *   - routes that had any error in the baseline (a fix must be proven, not assumed);
 *   - routes new or changed in qa.config.json, coverage states whose coverage.json entry changed;
 *   - routes using an i18n key whose text changed (key found as a literal in a loaded file);
 * and carries every other route's findings from the baseline. Anything it can't trace (gate
 * scripts, build config, packages, an i18n key used dynamically, qa.config outside `routes`) makes
 * it a full audit. Every full audit and every recheck writes the new baseline
 * (qa-report/baseline/audit-baseline.json: raw findings, per-route modules, file hashes).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { OUT_DIR, ROOT } from './lib.mjs';

export const BASELINE = path.join(OUT_DIR, 'baseline', 'audit-baseline.json');

/** Files that decide what the audit sees. Anything changed here that isn't traceable → full audit. */
const WATCH_DIRS = ['src', 'public'];
const WATCH_FILES = [
  'index.html',
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'tsconfig.app.json',
  'qa/qa.config.json',
  'design-ref/coverage.json',
  'design-ref/inventory.json',
];
const GLOBAL_PREFIXES = [
  'kit/gate/audit.mjs',
  'kit/gate/lib.mjs',
  'kit/gate/recheck.mjs',
  'vite.config',
  'tailwind.config',
  'postcss.config',
];
const MESSAGES_DIR = 'src/shared/i18n/messages/';

function walk(dir, out = []) {
  const abs = path.join(ROOT, dir);
  if (!fs.existsSync(abs)) return out;
  for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
    const rel = path.posix.join(dir, e.name);
    if (e.isDirectory()) walk(rel, out);
    else out.push(rel);
  }
  return out;
}

/** sha1 of every watched file (relative path → hash). */
export function hashFiles() {
  const files = [
    ...WATCH_DIRS.flatMap((d) => walk(d)),
    ...WATCH_FILES.filter((f) => fs.existsSync(path.join(ROOT, f))),
    ...walk('kit/gate'),
    ...fs.readdirSync(ROOT).filter((f) => GLOBAL_PREFIXES.some((p) => f.startsWith(p))),
  ];
  const out = {};
  for (const f of files)
    out[f] = crypto
      .createHash('sha1')
      .update(fs.readFileSync(path.join(ROOT, f)))
      .digest('hex');
  return out;
}

/** Module paths a page requested from the dev server → repo-relative files. */
export function requestToFile(pathname) {
  const p = decodeURIComponent(pathname);
  if (p.startsWith('/src/')) return p.slice(1);
  if (p.startsWith('/@') || p.startsWith('/node_modules/') || p.startsWith('/api/')) return null;
  const pub = path.posix.join('public', p);
  return fs.existsSync(path.join(ROOT, pub)) ? pub : null;
}

const readJson = (rel) => {
  const p = path.join(ROOT, rel);
  try {
    return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : null;
  } catch {
    return null;
  }
};

/** Flattens { a: { b: 'x' } } → { 'a.b': 'x' }. */
const flatten = (obj, prefix = '', out = {}) => {
  for (const [k, v] of Object.entries(obj ?? {})) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) flatten(v, key, out);
    else out[key] = JSON.stringify(v);
  }
  return out;
};

export const pathOf = (route) => {
  try {
    return new URL(route, 'http://x').pathname;
  } catch {
    return route;
  }
};

/** States that only a full audit runs (no single route owns them). */
export const GLOBAL_STATES = new Set(['404', 'boot:sw-blocked']);

/** Snapshot the parts of config files a recheck diffs (stored in the baseline). */
export function snapshot() {
  const cfg = readJson('qa/qa.config.json') ?? {};
  const messages = {};
  for (const f of walk(MESSAGES_DIR.replace(/\/$/, '')))
    if (f.endsWith('.json')) messages[f] = flatten(readJson(f));
  return {
    routes: Object.fromEntries((cfg.routes ?? []).map((r) => [r.path, JSON.stringify(r)])),
    configRest: JSON.stringify({ ...cfg, routes: undefined, auditWorkers: undefined }),
    coverage: readJson('design-ref/coverage.json') ?? {},
    messages,
  };
}

/**
 * Decide what a recheck must audit. Returns { full: true, reason } or
 * { full: false, routes: Set<path>, reasons: Map<path, string[]>, changed: string[] }.
 */
export function planRecheck(baseline, cfg) {
  if (!baseline) return { full: true, reason: 'no baseline yet (run the full gate once)' };
  const now = hashFiles();
  const changed = [...new Set([...Object.keys(now), ...Object.keys(baseline.files)])].filter(
    (f) => now[f] !== baseline.files[f],
  );
  const snap = snapshot();
  const cfgPaths = new Set(cfg.routes.map((r) => r.path));
  const reasons = new Map();
  const add = (p, why) => {
    if (!cfgPaths.has(p)) return;
    const list = reasons.get(p) ?? [];
    if (!list.includes(why)) list.push(why);
    reasons.set(p, list);
  };
  const deps = baseline.deps ?? {};
  const users = (file) =>
    Object.entries(deps)
      .filter(([, files]) => files.includes(file))
      .map(([p]) => p);

  for (const f of changed) {
    if (
      GLOBAL_PREFIXES.some((p) => f.startsWith(p)) ||
      [
        'index.html',
        'package.json',
        'package-lock.json',
        'tsconfig.json',
        'tsconfig.app.json',
        'design-ref/inventory.json',
      ].includes(f)
    )
      return { full: true, reason: `${f} changed` };
    if (f === 'qa/qa.config.json') {
      if (snap.configRest !== baseline.snapshot.configRest)
        return { full: true, reason: 'qa.config.json changed outside "routes"' };
      for (const [p, json] of Object.entries(snap.routes))
        if (baseline.snapshot.routes[p] !== json) add(p, 'qa.config route entry new/changed');
      continue;
    }
    if (f === 'design-ref/coverage.json') {
      const before = baseline.snapshot.coverage ?? {};
      for (const slug of new Set([...Object.keys(before), ...Object.keys(snap.coverage)])) {
        if (before[slug] === snap.coverage[slug]) continue;
        for (const v of [before[slug], snap.coverage[slug]])
          if (typeof v === 'string' && v.startsWith('route:'))
            add(pathOf(v.slice(6).trim()), `coverage entry ${slug} changed`);
      }
      continue;
    }
    if (f.startsWith(MESSAGES_DIR) && f.endsWith('.json')) {
      const before = baseline.snapshot.messages?.[f] ?? {};
      const after = snap.messages[f] ?? {};
      // Added keys only matter where new code uses them, and that code changed too.
      const keys = Object.keys(before).filter((k) => before[k] !== after[k]);
      for (const key of keys) {
        const quoted = [`'${key}'`, `"${key}"`, `\`${key}\``];
        const files = Object.keys(now).filter(
          (s) =>
            /\.(tsx?|jsx?)$/.test(s) &&
            quoted.some((q) => fs.readFileSync(path.join(ROOT, s), 'utf8').includes(q)),
        );
        const routes = files.flatMap(users);
        if (!routes.length)
          return {
            full: true,
            reason: `i18n key "${key}" changed and no page uses it literally (dynamic key?)`,
          };
        for (const p of routes) add(p, `text of ${key}`);
      }
      continue;
    }
    for (const p of users(f)) add(p, f);
  }
  // A fix must be proven: every route with an error last time runs again.
  for (const fd of baseline.findings ?? [])
    if (fd.severity === 'error' && !GLOBAL_STATES.has(fd.state)) add(pathOf(fd.route), `had ${fd.check}`);
  // Routes the baseline never audited.
  for (const p of cfgPaths) if (!(p in (baseline.snapshot.routes ?? {}))) add(p, 'not in baseline');
  // Global states (404, boot) failed last time → only a full audit re-runs them.
  const globalErr = (baseline.findings ?? []).find(
    (fd) => fd.severity === 'error' && GLOBAL_STATES.has(fd.state),
  );
  if (globalErr) return { full: true, reason: `baseline error in ${globalErr.state}` };
  return { full: false, routes: new Set(reasons.keys()), reasons, changed };
}

export function loadBaseline() {
  try {
    return fs.existsSync(BASELINE) ? JSON.parse(fs.readFileSync(BASELINE, 'utf8')) : null;
  } catch {
    return null;
  }
}

export function saveBaseline({ findings, deps, kind, carried = 0 }) {
  fs.mkdirSync(path.dirname(BASELINE), { recursive: true });
  fs.writeFileSync(
    BASELINE,
    JSON.stringify({
      ranAt: new Date().toISOString(),
      kind,
      carried,
      files: hashFiles(),
      snapshot: snapshot(),
      deps,
      findings,
    }),
  );
}
