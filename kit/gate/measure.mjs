#!/usr/bin/env node
/**
 * Measure — prints the computed size, spacing, type and colour of elements, so they can be checked
 * against the Figma spec (design-ref/frames/<frame>.json) number by number instead of by eye.
 * Usage:
 *   node kit/gate/measure.mjs /items "h1" "[data-qa-open=create-item]" --viewport desktop --role admin
 *   node kit/gate/measure.mjs /login "form button" --viewport mobile --json
 */
import { chromium } from 'playwright';
import { ensureServer, loadConfig, newContext, parseArgs, urlFor } from './lib.mjs';

const argv = process.argv.slice(2);
const args = parseArgs(argv);
const positional = [];
for (let i = 0; i < argv.length; i++) {
  if (argv[i].startsWith('--')) {
    if (!['--json'].includes(argv[i])) i++;
  } else positional.push(argv[i]);
}
const [route, ...selectors] = positional;
if (!route || !selectors.length) {
  console.error(
    'Usage: measure.mjs <route> <selector> [selector…] [--viewport desktop] [--role admin] [--theme light] [--locale en] [--scenario default] [--json]',
  );
  process.exit(2);
}
const cfg = loadConfig();
const stop = await ensureServer(cfg);
const browser = await chromium.launch();
try {
  const ctx = await newContext(browser, cfg, {
    viewport: args.val('--viewport') ?? 'desktop',
    theme: args.val('--theme') ?? 'light',
    locale: args.val('--locale') ?? 'en',
    role: args.val('--role') ?? cfg.routes.find((r) => r.path === route)?.role ?? null,
  });
  const page = await ctx.newPage();
  await page.goto(urlFor(cfg, route, args.val('--scenario')), { waitUntil: 'networkidle' });
  await page.evaluate(() => document.fonts.ready);
  const result = await page.evaluate((sels) => {
    const px = (v) => (v.endsWith('px') ? Math.round(parseFloat(v) * 10) / 10 : v);
    return sels.map((sel) => ({
      selector: sel,
      matches: Array.from(document.querySelectorAll(sel))
        .slice(0, 5)
        .map((el) => {
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          return {
            text: (el.innerText || '').trim().slice(0, 40),
            box: {
              x: Math.round(r.left),
              y: Math.round(r.top),
              w: Math.round(r.width * 10) / 10,
              h: Math.round(r.height * 10) / 10,
            },
            font: `${cs.fontFamily.split(',')[0].replace(/"/g, '')} ${cs.fontWeight} ${px(cs.fontSize)}/${px(cs.lineHeight)}`,
            letterSpacing: px(cs.letterSpacing),
            color: cs.color,
            background: cs.backgroundColor,
            padding: [cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft].map(px).join(' '),
            gap: px(cs.gap),
            radius: px(cs.borderTopLeftRadius),
            border: `${px(cs.borderTopWidth)} ${cs.borderTopColor}`,
            shadow: cs.boxShadow === 'none' ? 'none' : cs.boxShadow,
          };
        }),
    }));
  }, selectors);
  if (args.has('--json')) console.log(JSON.stringify(result, null, 2));
  else
    for (const r of result) {
      console.log(`\n${r.selector}${r.matches.length ? '' : '  (no match)'}`);
      for (const m of r.matches)
        console.log(
          `  "${m.text}" ${m.box.w}×${m.box.h} @${m.box.x},${m.box.y} · ${m.font} · ls ${m.letterSpacing} · ${m.color} on ${m.background} · pad ${m.padding} · gap ${m.gap} · r ${m.radius} · border ${m.border} · shadow ${m.shadow}`,
        );
    }
} finally {
  await browser.close();
  stop();
}
