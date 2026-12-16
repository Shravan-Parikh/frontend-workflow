#!/usr/bin/env node
/**
 * Spec check — the built page against the Figma spec, value by value, for every pixel-mapped frame.
 *
 * Why: the pixel diff can't tell a wrong screen from a right one on dark designs (both run-5 fidelity
 * audits: wrong screens scored 0.4–9%), while comparing values found every real defect — titles at
 * 16/22 instead of 20/24, labels 14 px instead of 12, wrong colours, "Login ID" where Figma says
 * "Username". For each TEXT node in the frame's spec (design-ref/frames/<slug>.json):
 *   - found on the page (same text, nearest to its Figma position): font size, weight, line height and
 *     colour must match (spec-style, error), and it should sit within 8 px of its Figma place
 *     (spec-moved, warn);
 *   - not found: if it reads like UI copy (no digits, ≤ 40 chars) it's a copy mismatch (spec-copy, warn);
 *     data (IDs, names, dates) is skipped, since mocks don't carry Figma's sample records.
 * qa.config "specCheck": { "styleErrors": false } downgrades style mismatches to warnings.
 * Usage: node kit/gate/spec-check.mjs [--only <frame|route>]
 * Writes qa-report/spec.md and qa-report/spec.json. Exit 1 on any error.
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { ensureServer, loadConfig, parseArgs, ROOT, urlFor, writeOut } from './lib.mjs';

const args = parseArgs();
const cfg = loadConfig();
const read = (rel, d) => {
  const p = path.join(ROOT, rel);
  return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : d;
};
const frames = read('design-ref/frames.json', []);
const inventory = new Map((read('design-ref/inventory.json', { frames: [] }).frames ?? []).map((f) => [f.slug, f]));
const only = args.val('--only');
const todo = frames.filter((f) => !only || f.frame.toLowerCase().includes(only.toLowerCase()) || f.route.includes(only));
const styleSeverity = cfg.specCheck?.styleErrors === false ? 'warn' : 'error';

/** Every string value in the messages files: Figma copy that the app holds somewhere. */
const copy = new Set();
const msgDir = path.join(ROOT, 'src/shared/i18n/messages');
const collect = (o) => {
  for (const v of Object.values(o ?? {})) typeof v === 'string' ? copy.add(v.trim()) : collect(v);
};
if (fs.existsSync(msgDir)) for (const f of fs.readdirSync(msgDir)) if (f.endsWith('.json')) collect(read(path.join('src/shared/i18n/messages', f), {}));

/** TEXT nodes of a spec, with absolute positions (spec coordinates are frame-relative already). */
function specTexts(spec) {
  const out = [];
  const walk = (n) => {
    if (n.type === 'TEXT' && typeof n.text === 'string' && n.text.trim()) {
      const m = /^(.+?)\s+(\d{3})\s+([\d.]+)\/([\d.]+|auto)/.exec(n.font ?? '');
      out.push({
        text: n.text.replace(/\s+/g, ' ').trim(),
        x: n.x,
        y: n.y,
        w: n.w,
        h: n.h,
        align: String(n.align ?? 'left').toLowerCase(),
        family: m?.[1],
        weight: m ? Number(m[2]) : undefined,
        size: m ? Number(m[3]) : undefined,
        lineHeight: m && m[4] !== 'auto' ? Number(m[4]) : undefined,
        fill: typeof n.fill === 'string' ? n.fill.toLowerCase() : undefined,
      });
    }
    for (const c of n.children ?? []) walk(c);
  };
  walk(spec);
  return out;
}

/** Runs in the page: every element that holds visible text of its own, plus input placeholders. */
function pageTexts() {
  const out = [];
  const hex = (c) => {
    const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/.exec(c);
    if (!m) return c;
    const h = (v) => Math.round(Number(v)).toString(16).padStart(2, '0');
    const a = m[4] === undefined ? '' : Number(m[4]) >= 0.999 ? '' : h(Number(m[4]) * 255);
    return `#${h(m[1])}${h(m[2])}${h(m[3])}${a}`;
  };
  const push = (el, text, placeholder, textNodes = []) => {
    // Glyph box of the text itself (not its element), so centred and padded text compare fairly.
    let r = el.getBoundingClientRect();
    if (textNodes.length) {
      const range = document.createRange();
      range.setStartBefore(textNodes[0]);
      range.setEndAfter(textNodes.at(-1));
      const g = range.getBoundingClientRect();
      if (g.width && g.height) r = g;
    }
    if (!r.width || !r.height) return;
    const s = getComputedStyle(el);
    if (s.visibility === 'hidden' || Number(s.opacity) === 0) return;
    out.push({
      text,
      x: r.x + window.scrollX,
      y: r.y + window.scrollY,
      w: r.width,
      h: r.height,
      size: parseFloat(s.fontSize),
      weight: Number(s.fontWeight),
      lineHeight: s.lineHeight === 'normal' ? undefined : parseFloat(s.lineHeight),
      color: hex(s.color),
      family: s.fontFamily.split(',')[0].trim().replace(/^["']|["']$/g, ''),
      placeholder,
    });
  };
  for (const el of document.querySelectorAll('body *')) {
    if (['SCRIPT', 'STYLE', 'SVG', 'PATH'].includes(el.tagName.toUpperCase())) continue;
    const nodes = [...el.childNodes].filter((n) => n.nodeType === 3 && n.nodeValue.trim());
    const own = nodes
      .map((n) => n.nodeValue)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (own) push(el, own, false, nodes);
    else if (el.children.length && el.innerText && el.innerText.length < 80 && ![...el.children].some((c) => c.innerText?.trim()))
      push(el, el.innerText.replace(/\s+/g, ' ').trim(), false);
    if ((el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') && el.placeholder) push(el, el.placeholder.trim(), true);
  }
  return out;
}

const sameColour = (a, b) => {
  if (!a || !b) return true;
  const p = (h) => h.replace('#', '').match(/../g).map((x) => parseInt(x, 16));
  const x = p(a.length === 7 ? `${a}ff` : a);
  const y = p(b.length === 7 ? `${b}ff` : b);
  return x.every((v, i) => Math.abs(v - y[i]) <= 3);
};

if (!todo.length) {
  writeOut('spec.md', '# Spec check\n\nNo frames mapped in design-ref/frames.json.\n');
  console.log('spec: no frames mapped — skipped');
  process.exit(0);
}

const stop = await ensureServer(cfg);
const browser = await chromium.launch();
const findings = [];
let checked = 0;
let matched = 0;
try {
  for (const f of todo) {
    const slug = f.png.replace(/\.png$/, '');
    const inv = inventory.get(slug);
    const specFile = inv?.spec ? path.join(ROOT, 'design-ref', inv.spec) : null;
    if (!specFile || !fs.existsSync(specFile)) continue;
    const spec = JSON.parse(fs.readFileSync(specFile, 'utf8')).spec;
    const texts = specTexts(spec);
    if (!texts.length) continue;
    const width = f.viewport?.width ?? spec.w;
    const height = f.viewport?.height ?? spec.h;
    const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce', colorScheme: f.theme === 'dark' ? 'dark' : 'light' });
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
    try {
      await page.goto(urlFor(cfg, f.route, f.scenario), { waitUntil: 'networkidle', timeout: 45_000 });
      await page.evaluate(() => document.fonts.ready);
      if (f.open) {
        await page.click(`[data-qa-open="${f.open}"]`).catch(() => {});
        await page.waitForTimeout(500);
      }
      const onPage = await page.evaluate(pageTexts);
      for (const t of texts) {
        checked++;
        const candidates = onPage.filter((p) => p.text === t.text);
        if (!candidates.length) {
          const looksLikeCopy = !/\d/.test(t.text) && t.text.length <= 40;
          if (looksLikeCopy)
            findings.push({
              frame: f.frame,
              severity: 'warn',
              check: 'spec-copy',
              detail: `Figma text "${t.text}" is not on the page${copy.has(t.text) ? ' (it is in the messages, so a different key or state is shown)' : ' and not in the messages: wrong copy?'}`,
            });
          continue;
        }
        matched++;
        // Compare where the glyphs sit: Figma's text box may be wider than its text (fill width,
        // centred), so use the box's centre / right edge / left edge by its alignment, and centre y.
        const anchorX = (x, w, align) => (align === 'center' ? x + w / 2 : align === 'right' ? x + w : x);
        const tx = t.w ? (t.align === 'center' ? t.x + t.w / 2 : t.align === 'right' ? t.x + t.w : t.x) : t.x;
        const ty = t.h ? t.y + t.h / 2 : t.y;
        const off = (p) => Math.hypot(anchorX(p.x, p.w, t.align) - tx, p.y + p.h / 2 - ty);
        const near = candidates.sort((a, b) => off(a) - off(b))[0];
        const diffs = [];
        if (t.size && Math.abs(near.size - t.size) > 0.5) diffs.push(`size ${near.size} vs ${t.size}`);
        if (t.weight && near.weight !== t.weight) diffs.push(`weight ${near.weight} vs ${t.weight}`);
        if (t.lineHeight && near.lineHeight && Math.abs(near.lineHeight - t.lineHeight) > 1) diffs.push(`line height ${near.lineHeight} vs ${t.lineHeight}`);
        if (!near.placeholder && t.fill && !sameColour(near.color, t.fill)) diffs.push(`colour ${near.color} vs ${t.fill}`);
        if (diffs.length)
          findings.push({ frame: f.frame, severity: styleSeverity, check: 'spec-style', detail: `"${t.text.slice(0, 40)}": ${diffs.join(', ')} (app vs Figma)` });
        const moved = off(near);
        if (moved > 8 && !near.placeholder)
          findings.push({
            frame: f.frame,
            severity: 'warn',
            check: 'spec-moved',
            detail: `"${t.text.slice(0, 40)}" is ${Math.round(moved)} px from its Figma place (app ${Math.round(near.x)},${Math.round(near.y)}, Figma box ${t.x},${t.y} ${t.w}×${t.h}, ${t.align})`,
          });
      }
    } catch (err) {
      findings.push({ frame: f.frame, severity: 'error', check: 'spec-load-failed', detail: String(err.message).split('\n')[0].slice(0, 200) });
    } finally {
      await ctx.close();
    }
    const mine = findings.filter((x) => x.frame === f.frame);
    console.log(`${mine.some((x) => x.severity === 'error') ? '✗' : mine.length ? '!' : '✓'} ${f.frame} (${texts.length} texts, ${mine.length} findings)`);
  }
} finally {
  await browser.close();
  stop();
}

const errors = findings.filter((f) => f.severity === 'error');
const warns = findings.filter((f) => f.severity !== 'error');
writeOut('spec.json', JSON.stringify({ checked, matched, findings }, null, 2));
const byFrame = new Map();
for (const f of findings) byFrame.set(f.frame, [...(byFrame.get(f.frame) ?? []), f]);
writeOut(
  'spec.md',
  [
    `# Spec check vs Figma — ${errors.length} errors, ${warns.length} warnings`,
    '',
    `${todo.length} frames · ${checked} Figma texts · ${matched} found on the page and measured. Style (size/weight/line height/colour) mismatches are ${styleSeverity}s; position (> 8 px) and copy are warnings.`,
    '',
    ...[...byFrame].flatMap(([frame, list]) => [`## ${frame}`, '', ...list.map((x) => `- **${x.check}** (${x.severity}) ${x.detail}`), '']),
  ].join('\n'),
);
console.log(`\nspec: ${errors.length} errors, ${warns.length} warnings (${matched}/${checked} texts measured) → qa-report/spec.md`);
process.exit(errors.length ? 1 : 0);
