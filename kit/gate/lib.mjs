/**
 * Shared helpers for the QA gate scripts: config, local-only guard, dev server, page contexts.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
// Parallel builders: QA_OUT_DIR=qa-report/<area> (or --out <dir>) keeps each builder's reports apart.
const outArg = process.argv.indexOf('--out');
export const OUT_DIR = path.resolve(
  ROOT,
  outArg > -1 ? process.argv[outArg + 1] : process.env.QA_OUT_DIR || 'qa-report',
);

export function loadConfig() {
  const file = path.join(ROOT, 'qa/qa.config.json');
  const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
  const host = new URL(cfg.baseUrl).hostname;
  const local =
    ['localhost', '127.0.0.1', '[::1]'].includes(host) ||
    host.endsWith('.localhost') ||
    host.endsWith('.test');
  if (!local) {
    console.error(
      `Refusing to run against ${cfg.baseUrl}: the gate uses mock sessions and only targets local servers.`,
    );
    process.exit(2);
  }
  return cfg;
}

export function parseArgs(argv = process.argv.slice(2)) {
  const val = (name) => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const list = (name) => val(name)?.split(',').filter(Boolean);
  return { has: (name) => argv.includes(name), val, list };
}

async function isUp(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(2000) });
    return res.ok;
  } catch {
    return false;
  }
}

/** Uses the running dev server, or starts one (and stops it afterwards). */
export async function ensureServer(cfg) {
  if (await isUp(cfg.baseUrl)) return () => {};
  console.log(`▸ Starting ${cfg.startCommand} …`);
  const [cmd, ...args] = cfg.startCommand.split(' ');
  const child = spawn(cmd, args, {
    cwd: ROOT,
    stdio: 'ignore',
    detached: true,
    env: { ...process.env, BROWSER: 'none' },
  });
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 500));
    if (await isUp(cfg.baseUrl)) {
      return () => {
        try {
          process.kill(-child.pid);
        } catch {
          /* already gone */
        }
      };
    }
  }
  try {
    process.kill(-child.pid);
  } catch {
    /* ignore */
  }
  throw new Error(`Dev server did not come up at ${cfg.baseUrl}`);
}

/**
 * A browser context set up for one combination: viewport, theme, locale, signed-in role.
 * Theme/locale/session are written to storage before any app code runs.
 */
export async function newContext(browser, cfg, { viewport, theme, locale, role }) {
  const vp = cfg.viewports[viewport];
  if (!vp) throw new Error(`Unknown viewport "${viewport}" (see qa/qa.config.json)`);
  const ctx = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    isMobile: !!vp.mobile,
    hasTouch: !!vp.mobile,
    reducedMotion: 'reduce',
    colorScheme: theme === 'dark' ? 'dark' : 'light',
    locale: locale === 'hi' ? 'hi-IN' : 'en-IN',
  });
  const session = role ? cfg.auth?.sessions?.[role] : null;
  if (role && !session) throw new Error(`No mock session for role "${role}" in qa.config.json auth.sessions`);
  await ctx.addInitScript(
    ([keys, auth, sessionValue, themeValue, localeValue]) => {
      try {
        if (themeValue) localStorage.setItem(keys.theme, themeValue);
        if (localeValue) localStorage.setItem(keys.locale, localeValue);
        const store = auth?.storage === 'localStorage' ? localStorage : sessionStorage;
        if (auth?.key) {
          if (sessionValue) store.setItem(auth.key, JSON.stringify(sessionValue));
          else store.removeItem(auth.key);
        }
      } catch {
        /* storage blocked: nothing to set */
      }
    },
    [cfg.storageKeys ?? {}, cfg.auth ?? {}, session, theme, locale],
  );
  return ctx;
}

/** URL for a route in a mock scenario. */
export function urlFor(cfg, routePath, scenario) {
  const u = new URL(routePath, cfg.baseUrl);
  u.searchParams.set('msw', scenario ?? 'default');
  return u.toString();
}

export const writeOut = (name, content) => {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, name), content);
};

/**
 * Files and folders the gate scripts write into the report folder. The gate clears only these before
 * a run: qa-report/ may also hold logs and reports other tools wrote (a running figma-pull.log, the
 * compare/ crawl, parallel builders' qa-report/<area>/), and wiping the folder deleted them.
 */
export const GATE_OUTPUTS = [
  'SUMMARY.md',
  'audit.json',
  'audit.md',
  /^audit-shard-\d+\.json$/,
  'coverage.md',
  'design-diff.md',
  'flows.md',
  'pixel.md',
  'pixel.json',
  'pixel/',
  'static.json',
  'static.md',
];

/** Removes the gate's own outputs from OUT_DIR (never anything else). Returns what was removed. */
export function cleanOwnOutputs(dir = OUT_DIR) {
  if (!fs.existsSync(dir)) return [];
  const removed = [];
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const isDir = fs.statSync(p).isDirectory();
    const owned = GATE_OUTPUTS.some((o) =>
      o instanceof RegExp ? !isDir && o.test(name) : o.endsWith('/') ? isDir && o === `${name}/` : !isDir && o === name,
    );
    if (!owned) continue;
    fs.rmSync(p, { recursive: true, force: true });
    removed.push(name);
  }
  return removed;
}
