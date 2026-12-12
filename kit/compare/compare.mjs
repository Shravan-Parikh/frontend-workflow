#!/usr/bin/env node
/**
 * Runs the same runtime checks on two (or more) running apps, so an existing app can be measured
 * before a rebuild and the rebuild compared against it. Born from the RM-PM run 3 vs team-app test.
 *
 *   npm run qa:compare                              uses qa/compare.config.json
 *   npm run qa:compare -- --config other.json --only crawl|stress
 *
 * Per app, per role:
 *   crawl   each route on mobile + desktop, the first item's detail page, an unknown URL:
 *           crashes, blank/black screens, page-level and sideways scroll, content that can't be
 *           scrolled to, header that moves on scroll, broken images, stuck loaders, failed requests.
 *   stress  the API made to fail / return nothing / be slow / return long text / 60 rows:
 *           retry offered, raw error text, error shown as empty, loader shown, clipped content.
 *           "intercept" apps: Playwright rewrites real responses (any backend or mock server).
 *           "msw" apps: the kit's ?msw=<scenario> mocks.
 * Output: qa-report/compare/<app>/{results.json,stress.json,shots/} and qa-report/compare/COMPARE.md.
 * Only local servers (same guard as the gate): it signs in with demo users.
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { parseArgs, ROOT } from '../gate/lib.mjs';

const args = parseArgs();
const cfgFile = path.resolve(ROOT, args.val('--config') ?? 'qa/compare.config.json');
if (!fs.existsSync(cfgFile)) {
  console.error(
    `${path.relative(ROOT, cfgFile)} missing: copy kit/compare/compare.config.example.json and fill it in.`,
  );
  process.exit(2);
}
const CFG = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
const only = args.val('--only');
const OUT = path.join(ROOT, 'qa-report/compare');
const VIEWPORTS = CFG.viewports ?? {
  desktop: { width: 1440, height: 900 },
  mobile: { width: 390, height: 844 },
};
const LONG =
  'Extra long description that keeps going to test wrapping and truncation in cards and tables '.repeat(3);

for (const app of CFG.apps) {
  const host = new URL(app.baseUrl).hostname;
  if (
    !['localhost', '127.0.0.1', '[::1]'].includes(host) &&
    !host.endsWith('.localhost') &&
    !host.endsWith('.test')
  ) {
    console.error(
      `Refusing ${app.baseUrl}: compare signs in with demo users and only targets local servers.`,
    );
    process.exit(2);
  }
}

const slug = (s) => s.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'root';

async function login(page, app, role) {
  const l = app.login ?? {};
  await page.goto(app.baseUrl + (l.path ?? '/login'), { waitUntil: 'load' });
  await page.waitForTimeout(600);
  await page
    .locator(l.userSelector ?? 'input[type=text], input:not([type])')
    .first()
    .fill(l.users?.[role] ?? role);
  await page
    .locator(l.passwordSelector ?? 'input[type=password]')
    .first()
    .fill(l.password ?? 'demo');
  await page
    .locator(l.submitSelector ?? 'button[type=submit]')
    .first()
    .click();
  await page.waitForTimeout(1500);
  if (l.afterLoginPick && new RegExp(l.afterLoginPick.urlPattern).test(page.url())) {
    await page
      .locator(l.afterLoginPick.selector)
      .first()
      .click()
      .catch(() => {});
    await page.waitForTimeout(1200);
  }
  return page.url().replace(app.baseUrl, '');
}

/** Runs in the page: layout and content problems on what is on screen now. */
function inspect() {
  const doc = document.scrollingElement;
  const vw = innerWidth;
  const vh = innerHeight;
  const text = (document.body.innerText || '').trim();
  const media = [...document.querySelectorAll('img, svg, canvas, video')].filter((e) => {
    const r = e.getBoundingClientRect();
    return r.width > 20 && r.height > 20 && r.top < vh && r.bottom > 0;
  }).length;
  const scrollsY = (p) =>
    /(auto|scroll)/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight;
  const main = document.querySelector('main') || document.body;
  const below = [...main.querySelectorAll('button, a, input, h1, h2, h3, p, td, li')].filter((e) => {
    const r = e.getBoundingClientRect();
    return r.height > 0 && r.top > vh + 2;
  });
  const reachable = (e) => {
    for (let p = e.parentElement; p; p = p.parentElement) if (scrollsY(p)) return true;
    return doc.scrollHeight > doc.clientHeight;
  };
  return {
    textLen: text.length,
    blank: text.length < 30 && media === 0,
    hasMain: !!document.querySelector('main, [role=main]'),
    pageScrollY: doc.scrollHeight - doc.clientHeight,
    pageScrollX: doc.scrollWidth - doc.clientWidth,
    brokenImages: [...document.images].filter((i) => i.complete && i.naturalWidth === 0 && i.src).length,
    unreachable: below.filter((e) => !reachable(e)).length,
    clipped: [...document.querySelectorAll('body *')].filter((e) => {
      const r = e.getBoundingClientRect();
      return (
        r.right > vw + 4 &&
        r.width > 0 &&
        r.height > 0 &&
        getComputedStyle(e).position !== 'fixed' &&
        !e.closest('table, [class*=overflow-x], [style*=overflow]')
      );
    }).length,
    stuckLoading: !!document.querySelector(
      '[aria-busy=true], .animate-spin, .animate-pulse, [class*=skeleton i]',
    ),
    rawError:
      /TypeError|Cannot read|undefined is not|\[object Object\]|Internal error|SERVER_ERROR|status code \d|Network Error|Request failed/i.exec(
        text,
      )?.[0] ?? null,
    retry: [...document.querySelectorAll('button')].some((b) => /retry|try again|reload/i.test(b.innerText)),
    emptyShown:
      !!document.querySelector('[data-qa=empty-state]') ||
      /\b(no (data|records|items|results|requests)|nothing (here|to show)|all .* complete)\b/i.test(text),
  };
}

async function headerMovesOnScroll(page) {
  return page.evaluate(async () => {
    const els = [...document.querySelectorAll('*')].filter(
      (e) => /(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 2,
    );
    const target = els.sort((a, b) => b.clientHeight - a.clientHeight)[0] || document.scrollingElement;
    const header = document.querySelector('header');
    const before = header?.getBoundingClientRect().top ?? 0;
    target.scrollTop = target.scrollHeight;
    await new Promise((r) => setTimeout(r, 400));
    return header ? Math.abs((header.getBoundingClientRect().top ?? 0) - before) > 2 : false;
  });
}

async function visit(page, app, rec, url, dir) {
  const errors = [];
  const failed = [];
  const onConsole = (m) => m.type() === 'error' && errors.push(m.text().slice(0, 160));
  const onPageErr = (e) => errors.push(`PAGEERROR ${String(e.message).slice(0, 160)}`);
  const onResp = (r) =>
    r.status() >= 400 &&
    !/favicon/.test(r.url()) &&
    failed.push(`${r.status()} ${r.url().replace(app.baseUrl, '').slice(0, 90)}`);
  page.on('console', onConsole);
  page.on('pageerror', onPageErr);
  page.on('response', onResp);
  await page
    .goto(app.baseUrl + url, { waitUntil: 'load', timeout: 20000 })
    .catch((e) => errors.push(`NAV ${e.message.slice(0, 80)}`));
  await page.waitForTimeout(rec.mode === 'slow' ? 1500 : 2000);
  // Query clients retry before giving up: let an error settle before judging it (gate waits 12 s too).
  if (rec.mode === 'error')
    await page
      .waitForFunction(
        () => !document.querySelector('[aria-busy=true], .animate-spin, .animate-pulse, [class*=skeleton i]'),
        null,
        { timeout: 12000 },
      )
      .catch(() => {});
  const info = await page.evaluate(inspect).catch((e) => ({ inspectError: e.message.slice(0, 80) }));
  const headerMoved = rec.mode ? null : await headerMovesOnScroll(page).catch(() => null);
  const shot = `${rec.role}-${rec.vp ?? rec.mode}-${slug(url)}.png`;
  await page.screenshot({ path: path.join(dir, 'shots', shot) }).catch(() => {});
  page.off('console', onConsole);
  page.off('pageerror', onPageErr);
  page.off('response', onResp);
  return {
    ...rec,
    url,
    final: page.url().replace(app.baseUrl, ''),
    errors,
    failed,
    ...info,
    headerMoved,
    shot,
  };
}

function mutate(v, mode) {
  if (Array.isArray(v)) {
    if (mode === 'empty') return [];
    if (mode === 'many')
      return Array.from({ length: 60 }, (_, i) => v[i % Math.max(1, v.length)]).filter(
        (x) => x !== undefined,
      );
    return v.map((x) => mutate(x, mode));
  }
  if (v && typeof v === 'object')
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, mutate(x, mode)]));
  if (typeof v === 'string' && mode === 'long' && v.length > 3 && !/^\d|^[A-Z]{2,}-|^http|^\//.test(v))
    return `${v} ${LONG}`;
  return v;
}

async function crawl(browser, app, dir) {
  const results = [];
  for (const [role, routes] of Object.entries(app.routes)) {
    for (const [vp, viewport] of Object.entries(VIEWPORTS)) {
      const ctx = await browser.newContext({ viewport, serviceWorkers: app.serviceWorkers ?? 'allow' });
      const page = await ctx.newPage();
      const landed = await login(page, app, role).catch(() => null);
      const urls = [...new Set([landed, ...routes].filter(Boolean))];
      for (const url of urls) {
        results.push(await visit(page, app, { app: app.name, role, vp, kind: 'route' }, url, dir));
        if (vp !== 'desktop' || !app.detailSelector) continue;
        const before = page.url();
        const first = page.locator(app.detailSelector).first();
        if (await first.count().catch(() => 0)) {
          await first.click({ timeout: 2000 }).catch(() => {});
          await page.waitForTimeout(1200);
          const now = page.url().replace(app.baseUrl, '');
          if (page.url() !== before && !urls.includes(now))
            results.push(await visit(page, app, { app: app.name, role, vp, kind: 'detail' }, now, dir));
        }
      }
      if (vp === 'desktop')
        results.push(
          await visit(
            page,
            app,
            { app: app.name, role, vp, kind: 'unknown' },
            '/this-route-does-not-exist',
            dir,
          ),
        );
      await ctx.close();
      process.stdout.write(`crawl ${app.name} · ${role} · ${vp}: ${urls.length} routes\n`);
    }
  }
  return results;
}

async function stress(browser, app, dir) {
  const out = [];
  const MSW = { error: 'error', empty: 'empty', slow: 'slow', long: 'long-text', many: 'many-rows' };
  const api = new RegExp(app.apiPattern ?? '/api/(?!.*auth)');
  for (const [role, routes] of Object.entries(app.routes)) {
    for (const mode of Object.keys(MSW)) {
      const ctx = await browser.newContext({ viewport: VIEWPORTS.mobile ?? Object.values(VIEWPORTS)[0] });
      const page = await ctx.newPage();
      await login(page, app, role).catch(() => {});
      if (app.scenarios !== 'msw')
        await page.route(api, async (route) => {
          if (mode === 'error')
            return route.fulfill({
              status: 500,
              contentType: 'application/json',
              body: JSON.stringify({ code: 'server', message: 'Internal error' }),
            });
          if (mode === 'slow') {
            await new Promise((r) => setTimeout(r, 6000));
            return route.continue().catch(() => {});
          }
          const resp = await route.fetch().catch(() => null);
          if (!resp) return route.abort();
          const body = await resp.json().catch(() => undefined);
          return body === undefined
            ? route.fulfill({ response: resp })
            : route.fulfill({ response: resp, body: JSON.stringify(mutate(body, mode)) });
        });
      for (const url of routes) {
        const target =
          app.scenarios === 'msw' ? `${url}${url.includes('?') ? '&' : '?'}msw=${MSW[mode]}` : url;
        out.push(await visit(page, app, { app: app.name, role, mode }, target, dir));
      }
      await ctx.close();
      process.stdout.write(`stress ${app.name} · ${role} · ${mode}\n`);
    }
  }
  return out;
}

function summarize(byApp) {
  const row = (name, list, pick) => `| ${name} | ${byApp.map((a) => pick(a[list] ?? [])).join(' | ')} |`;
  const count = (f) => (l) => l.filter(f).length;
  const lines = [
    '# Runtime comparison',
    '',
    `Apps: ${byApp.map((a) => `**${a.name}** (${a.baseUrl})`).join(', ')}. Generated by \`npm run qa:compare\`.`,
    '',
    '## Crawl (default data)',
    '',
    `| Check | ${byApp.map((a) => a.name).join(' | ')} |`,
    `|---|${byApp.map(() => '---').join('|')}|`,
    row('Pages visited', 'crawl', (l) => l.length),
    row(
      'Crash (uncaught error)',
      'crawl',
      count((r) => r.errors?.some((e) => e.startsWith('PAGEERROR'))),
    ),
    row(
      'Blank / black screen',
      'crawl',
      count((r) => r.blank),
    ),
    row(
      'Whole page scrolls (shell not fixed)',
      'crawl',
      count((r) => r.pageScrollY > 2),
    ),
    row(
      'Sideways page scroll',
      'crawl',
      count((r) => r.pageScrollX > 2),
    ),
    row(
      'Content that cannot be scrolled to',
      'crawl',
      count((r) => r.unreachable > 0),
    ),
    row(
      'Header moves on scroll',
      'crawl',
      count((r) => r.headerMoved),
    ),
    row(
      'Content past the right edge',
      'crawl',
      count((r) => r.clipped > 0),
    ),
    row(
      'Raw error text on screen',
      'crawl',
      count((r) => r.rawError),
    ),
    row(
      'Loader still showing after 2 s',
      'crawl',
      count((r) => r.stuckLoading),
    ),
    row(
      'No `<main>` landmark',
      'crawl',
      count((r) => !r.hasMain),
    ),
    row(
      'Broken images',
      'crawl',
      count((r) => r.brokenImages > 0),
    ),
    '',
    '## API stress (mobile)',
    '',
    `| Check | ${byApp.map((a) => a.name).join(' | ')} |`,
    `|---|${byApp.map(() => '---').join('|')}|`,
    row(
      'Error: no retry offered',
      'stress',
      count((r) => r.mode === 'error' && !r.retry),
    ),
    row(
      'Error: raw error text',
      'stress',
      count((r) => r.mode === 'error' && r.rawError),
    ),
    row(
      'Error: shown as empty / "nothing to do"',
      'stress',
      count((r) => r.mode === 'error' && r.emptyShown),
    ),
    row(
      'Error/any: crash',
      'stress',
      count((r) => r.errors?.some((e) => e.startsWith('PAGEERROR'))),
    ),
    row(
      'Slow: no loader shown',
      'stress',
      count((r) => r.mode === 'slow' && !r.stuckLoading),
    ),
    row(
      'Empty: blank screen',
      'stress',
      count((r) => r.mode === 'empty' && r.blank),
    ),
    row(
      'Long text: content past the right edge',
      'stress',
      count((r) => r.mode === 'long' && r.clipped > 0),
    ),
    row(
      'Many rows: sideways page scroll',
      'stress',
      count((r) => r.mode === 'many' && r.pageScrollX > 2),
    ),
    '',
    'Counts are pages (route × role × viewport). Per-page detail and screenshots: `qa-report/compare/<app>/`.',
    'Text-based checks (raw error, "nothing to do") are heuristics: open the screenshot before filing a bug.',
    '',
  ];
  return lines.join('\n');
}

const browser = await chromium.launch();
const byApp = [];
try {
  for (const app of CFG.apps) {
    const dir = path.join(OUT, slug(app.name));
    fs.mkdirSync(path.join(dir, 'shots'), { recursive: true });
    const entry = { name: app.name, baseUrl: app.baseUrl };
    if (only !== 'stress') {
      entry.crawl = await crawl(browser, app, dir);
      fs.writeFileSync(path.join(dir, 'results.json'), JSON.stringify(entry.crawl, null, 1));
    }
    if (only !== 'crawl') {
      entry.stress = await stress(browser, app, dir);
      fs.writeFileSync(path.join(dir, 'stress.json'), JSON.stringify(entry.stress, null, 1));
    }
    byApp.push(entry);
  }
} finally {
  await browser.close();
}
fs.writeFileSync(path.join(OUT, 'COMPARE.md'), summarize(byApp));
console.log(`\ncompare → qa-report/compare/COMPARE.md`);
