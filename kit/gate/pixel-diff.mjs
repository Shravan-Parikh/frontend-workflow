#!/usr/bin/env node
/**
 * Pixel diff — screenshots each mapped screen and compares it with the Figma export in design-ref/png.
 * Mapping lives in design-ref/frames.json (written during extraction):
 *   [{ "frame": "Items – desktop", "png": "items-desktop.png", "route": "/items", "role": "admin",
 *      "viewport": { "width": 1440, "height": 900 }, "scale": 2, "theme": "light", "locale": "en",
 *      "scenario": "default", "open": "create-item", "mask": ["[data-qa=clock]"] }]
 * Figma exports at 2x by default; set "scale" to match the export. The PNG's size decides the viewport
 * height if "viewport.height" is omitted (full-frame exports).
 * Each frame is also compared in the other theme against its same-as twin (see twinJobs below).
 * Thresholds: qa.config "pixel": { "warnAbovePercent": 1, "errorAbovePercent": 2.5, "twins": true }.
 * Usage: node kit/gate/pixel-diff.mjs [--only items]
 * Writes qa-report/pixel/<frame>.{actual,diff}.png and qa-report/pixel.md. Exit 1 if any frame is over the error threshold.
 */
import fs from 'node:fs';
import path from 'node:path';
import pixelmatch from 'pixelmatch';
import { chromium } from 'playwright';
import { PNG } from 'pngjs';
import { ensureServer, loadConfig, OUT_DIR, parseArgs, ROOT, urlFor, writeOut } from './lib.mjs';

const args = parseArgs();
const cfg = loadConfig();
const framesFile = path.join(ROOT, 'design-ref/frames.json');
const frames = fs.existsSync(framesFile) ? JSON.parse(fs.readFileSync(framesFile, 'utf8')) : [];
const only = args.val('--only');
const mapped = frames.filter(
  (f) => !only || f.frame.toLowerCase().includes(only.toLowerCase()) || f.route.includes(only),
);
// Other-theme twins. On a near-black theme pixelmatch (threshold 0.15) can't see wrong cards, panels or
// overlays: 21 known-wrong DigiScrapyard screens and 11 wrong RM-PM pairs scored under 9%. Their light
// twins scored 50–83%. So each mapped frame is also compared in the other theme against its
// `same-as:` twin in coverage.json (theme read from the twin PNG's brightness). qa.config
// "pixel": { "twins": false } turns it off.
const twinJobs = [];
if (cfg.pixel?.twins !== false && (cfg.themes?.length ?? 0) > 1) {
  const covFile = path.join(ROOT, 'design-ref/coverage.json');
  const invFile = path.join(ROOT, 'design-ref/inventory.json');
  const coverage = fs.existsSync(covFile) ? JSON.parse(fs.readFileSync(covFile, 'utf8')) : {};
  const inv = fs.existsSync(invFile) ? (JSON.parse(fs.readFileSync(invFile, 'utf8')).frames ?? []) : [];
  const pngOf = new Map(inv.map((x) => [x.slug, x.png ?? `${x.slug}.png`]));
  const themeOf = (file) => {
    const img = PNG.sync.read(fs.readFileSync(file));
    let sum = 0;
    const step = 4 * 97;
    let n = 0;
    for (let i = 0; i < img.data.length; i += step, n++)
      sum += 0.2126 * img.data[i] + 0.7152 * img.data[i + 1] + 0.0722 * img.data[i + 2];
    return sum / n > 140 ? 'light' : 'dark';
  };
  for (const f of mapped) {
    const slug = f.png.replace(/\.png$/, '');
    const own = f.theme ?? cfg.themes[0];
    for (const [twin, v] of Object.entries(coverage)) {
      if (v !== `same-as:${slug}`) continue;
      const file = path.join(ROOT, 'design-ref/png', pngOf.get(twin) ?? `${twin}.png`);
      if (!fs.existsSync(file)) continue;
      const theme = themeOf(file);
      if (theme === own || !cfg.themes.includes(theme)) continue;
      const already = mapped.some(
        (m) => m.route === f.route && (m.theme ?? cfg.themes[0]) === theme && m.viewport?.width === f.viewport?.width && m.open === f.open,
      );
      if (already) break;
      twinJobs.push({ ...f, frame: `${f.frame} (${theme} twin)`, png: path.relative(path.join(ROOT, 'design-ref/png'), file), theme });
      break;
    }
  }
}
const todo = [...mapped, ...twinJobs];
if (!todo.length) {
  console.log('pixel: no frames mapped in design-ref/frames.json — skipped');
  writeOut('pixel.md', '# Pixel diff\n\nNo frames mapped in design-ref/frames.json.\n');
  process.exit(0);
}
// Screens that really match score ≤ ~1% on this metric; visibly wrong ones 1–9% (DigiScrapyard run 2
// and RM-PM run 5 fidelity audits). 3% / 12% passed every wrong screen, so the defaults are tight.
// Live data that can't match Figma (clocks, counts): mask it ("mask") or serve Figma's records.
const warnAt = cfg.pixel?.warnAbovePercent ?? 1;
const errorAt = cfg.pixel?.errorAbovePercent ?? 2.5;
const dir = path.join(OUT_DIR, 'pixel');
fs.mkdirSync(dir, { recursive: true });
const slug = (s) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const stop = await ensureServer(cfg);
const browser = await chromium.launch();
const rows = [];
try {
  for (const f of todo) {
    const pngPath = path.join(ROOT, 'design-ref/png', f.png);
    if (!fs.existsSync(pngPath)) {
      rows.push({
        frame: f.frame,
        status: 'missing',
        note: `design-ref/png/${f.png} not found (export it from Figma)`,
      });
      continue;
    }
    const expected = PNG.sync.read(fs.readFileSync(pngPath));
    const scale = f.scale ?? 2;
    const width = f.viewport?.width ?? Math.round(expected.width / scale);
    const height = f.viewport?.height ?? Math.round(expected.height / scale);
    const ctx = await browser.newContext({
      viewport: { width, height },
      deviceScaleFactor: scale,
      reducedMotion: 'reduce',
      colorScheme: f.theme === 'dark' ? 'dark' : 'light',
    });
    const session = f.role ? cfg.auth.sessions[f.role] : null;
    await ctx.addInitScript(
      ([k, a, s, t, l]) => {
        localStorage.setItem(k.theme, t ?? 'light');
        localStorage.setItem(k.locale, l ?? 'en');
        const store = a.storage === 'localStorage' ? localStorage : sessionStorage;
        if (s) store.setItem(a.key, JSON.stringify(s));
      },
      [cfg.storageKeys, cfg.auth, session, f.theme, f.locale],
    );
    const page = await ctx.newPage();
    await page.goto(urlFor(cfg, f.route, f.scenario), { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    if (f.open) {
      await page.click(`[data-qa-open="${f.open}"]`);
      await page.waitForTimeout(500);
    }
    await page.addStyleTag({
      content:
        '*,*::before,*::after{transition:none!important;animation:none!important;caret-color:transparent!important}',
    });
    const shot = await page.screenshot({
      fullPage: !f.viewport?.height,
      mask: (f.mask ?? []).map((m) => page.locator(m)),
    });
    await ctx.close();
    const actual = PNG.sync.read(shot);
    const w = Math.min(actual.width, expected.width);
    const h = Math.min(actual.height, expected.height);
    const crop = (img) => {
      const out = new PNG({ width: w, height: h });
      PNG.bitblt(img, out, 0, 0, w, h, 0, 0);
      return out;
    };
    const a = crop(actual),
      e = crop(expected),
      diff = new PNG({ width: w, height: h });
    const changed = pixelmatch(e.data, a.data, diff.data, w, h, { threshold: 0.15, includeAA: false });
    const pct = (changed / (w * h)) * 100;
    const sizeNote =
      actual.width !== expected.width || actual.height !== expected.height
        ? `size differs: app ${actual.width}×${actual.height}, Figma ${expected.width}×${expected.height}`
        : '';
    fs.writeFileSync(path.join(dir, `${slug(f.frame)}.actual.png`), shot);
    fs.writeFileSync(path.join(dir, `${slug(f.frame)}.diff.png`), PNG.sync.write(diff));
    const status =
      pct > errorAt || (sizeNote && Math.abs(actual.height - expected.height) > 40 * scale)
        ? 'error'
        : pct > warnAt
          ? 'warn'
          : 'ok';
    rows.push({ frame: f.frame, route: f.route, status, pct: pct.toFixed(2), note: sizeNote });
    console.log(
      `${status === 'ok' ? '✓' : status === 'warn' ? '!' : '✗'} ${f.frame} ${pct.toFixed(2)}% ${sizeNote}`,
    );
  }
} finally {
  await browser.close();
  stop();
}
writeOut('pixel.json', JSON.stringify(rows, null, 2));
writeOut(
  'pixel.md',
  [
    '# Pixel diff vs Figma',
    '',
    `warn > ${warnAt}% · error > ${errorAt}% · diffs in qa-report/pixel/`,
    '',
    '| Frame | Route | Status | Diff % | Note |',
    '|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.frame} | ${r.route ?? ''} | ${r.status} | ${r.pct ?? ''} | ${r.note ?? ''} |`),
    '',
  ].join('\n'),
);
process.exit(rows.some((r) => r.status === 'error' || r.status === 'missing') ? 1 : 0);
