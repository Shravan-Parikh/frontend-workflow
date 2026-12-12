#!/usr/bin/env node
/**
 * Static check — reads the source, no browser. Catches what breaks Figma fidelity and the scroll
 * contract before anything runs:
 *   - scroll contract: h-screen, w-screen, 100vh/100vw, min-h-screen
 *   - tokens only: stock Tailwind colours, raw hex/rgb, arbitrary px values, dark: variants
 *   - copy: hard-coded text in JSX, missing/unused/unmatched i18n keys, Figma sample text, emoji
 *   - hygiene: inline <svg> outside assets, console.log, inline style colours
 * A file can opt out of one rule with a comment:  // qa-ignore: <rule> — <reason>
 * Writes qa-report/static.json + static.md. Exit 1 on errors.
 */
import fs from 'node:fs';
import path from 'node:path';
import { OUT_DIR, ROOT, writeOut } from './lib.mjs';

const SRC = path.join(ROOT, 'src');
const MESSAGES = path.join(SRC, 'shared/i18n/messages');
const SKIP_DIRS = new Set(['mocks', 'test']);

const RULES = [
  {
    id: 'viewport-unit',
    severity: 'error',
    re: /\b(min-|max-)?(h|w)-screen\b|100d?vh|100vw/g,
    why: 'Breaks the scroll contract. Use h-full / min-h-0 inside the shell, or h-dvh only on the shell root.',
  },
  {
    id: 'stock-colour',
    severity: 'error',
    re: /\b(bg|text|border|ring|fill|stroke|from|to|via|outline|divide|placeholder|shadow)-(slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|black|white)(-\d{2,3})?\b/g,
    why: 'Stock colours do not exist in this theme. Use a semantic token (bg-surface, text-muted, bg-primary …) or add one to styles/theme.css.',
  },
  {
    id: 'raw-colour',
    severity: 'error',
    re: /#[0-9a-fA-F]{3,8}\b(?![\w-])|rgba?\(|hsla?\(|oklch\(/g,
    why: 'Colours live in styles/theme.css only.',
  },
  {
    id: 'arbitrary-px',
    severity: 'error',
    re: /\b[a-z-]+-\[-?\d+(\.\d+)?px\]/g,
    why: 'Use the spacing scale (p-4, gap-3, min-w-160 …) or a named token, not an arbitrary px value.',
  },
  {
    id: 'dark-variant',
    severity: 'warn',
    re: /\bdark:[\w-]+/g,
    why: 'Semantic tokens already switch in dark mode; dark: overrides drift from the theme.',
  },
  {
    id: 'inline-svg',
    severity: 'warn',
    re: /<svg[\s>]/g,
    why: 'Use lucide-react or an exported asset in src/assets, not inline SVG.',
  },
  { id: 'console-log', severity: 'error', re: /console\.(log|debug|info)\(/g, why: 'Remove debug logging.' },
  {
    id: 'inline-style-colour',
    severity: 'error',
    re: /style=\{\{[^}]*(color|background|border)[^}]*\}\}/g,
    why: 'Use token classes, not inline colour styles.',
  },
  {
    id: 'sample-text',
    severity: 'error',
    re: /untitledui|olivia rhye|olivia@|lorem ipsum|dolor sit amet|john doe|jane doe|@example\.com|phoenix baker|lana steiner/gi,
    why: 'Figma/kit sample text left in the code.',
  },
  {
    id: 'emoji',
    severity: 'warn',
    re: /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu,
    why: 'Use icons, not emoji, unless the design has them.',
  },
];

const walk = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) return SKIP_DIRS.has(d.name) ? [] : walk(p);
    return /\.(tsx?|css)$/.test(d.name) && !/\.test\.tsx?$/.test(d.name) ? [p] : [];
  });

const files = walk(SRC);
const findings = [];
const rel = (p) => path.relative(ROOT, p);
const lineOf = (text, index) => text.slice(0, index).split('\n').length;

for (const file of files) {
  const text = fs.readFileSync(file, 'utf8');
  const ignored = new Set([...text.matchAll(/qa-ignore:\s*([\w-]+)/g)].map((m) => m[1]));
  const isTheme = file.endsWith('styles/theme.css');
  for (const rule of RULES) {
    if (ignored.has(rule.id)) continue;
    if (isTheme && ['raw-colour', 'viewport-unit'].includes(rule.id)) continue;
    if (file.endsWith('.css') && !['raw-colour', 'viewport-unit'].includes(rule.id)) continue;
    for (const m of text.matchAll(rule.re)) {
      const line = text.split('\n')[lineOf(text, m.index) - 1] ?? '';
      if (/^\s*(\*|\/\/)/.test(line)) continue; // comments explain rules; they are not violations
      if (rule.id === 'viewport-unit' && /h-dvh/.test(line) && file.endsWith('AppShell.tsx')) continue;
      findings.push({
        rule: rule.id,
        severity: rule.severity,
        file: rel(file),
        line: lineOf(text, m.index),
        match: m[0],
        why: rule.why,
      });
    }
  }
  // Hard-coded copy in JSX: text between tags that has letters and is not an expression.
  if (file.endsWith('.tsx') && !ignored.has('hardcoded-text')) {
    for (const m of text.matchAll(/>\s*(\p{L}[^<>{}]*[\p{L}.!?:])\s*</gu)) {
      const s = m[1].trim();
      if (s.length < 2 || /^(&\w+;|[A-Z_]+)$/.test(s)) continue;
      findings.push({
        rule: 'hardcoded-text',
        severity: 'error',
        file: rel(file),
        line: lineOf(text, m.index),
        match: s.slice(0, 60),
        why: 'Put user-facing text in shared/i18n/messages and use t().',
      });
    }
    for (const m of text.matchAll(/\b(aria-label|placeholder|title|alt)="([^"]*[A-Za-z][^"]*)"/g)) {
      findings.push({
        rule: 'hardcoded-text',
        severity: 'error',
        file: rel(file),
        line: lineOf(text, m.index),
        match: `${m[1]}="${m[2]}"`,
        why: 'Attribute text must come from t() too.',
      });
    }
  }
}

// i18n: every locale has the same keys; every key used in code exists.
const flatten = (obj, prefix = '') =>
  Object.entries(obj).flatMap(([k, v]) =>
    v && typeof v === 'object' ? flatten(v, `${prefix}${k}.`) : [`${prefix}${k}`],
  );
const locales = fs.existsSync(MESSAGES) ? fs.readdirSync(MESSAGES).filter((f) => f.endsWith('.json')) : [];
const keysBy = Object.fromEntries(
  locales.map((f) => [f, new Set(flatten(JSON.parse(fs.readFileSync(path.join(MESSAGES, f), 'utf8'))))]),
);
const base = keysBy['en.json'] ?? new Set();
// Placeholder screens (RM-PM run 1, QA #1/#4): a "coming soon" route or button is an unbuilt screen.
// Every action must go somewhere real; if a frame is truly out of scope it is listed in
// design-ref/not-built.json with the developer's decision, and its nav entry is removed.
{
  const enFile = path.join(MESSAGES, 'en.json');
  const leaves = (obj, prefix = '') =>
    Object.entries(obj).flatMap(([k, v]) =>
      v && typeof v === 'object' ? leaves(v, `${prefix}${k}.`) : [[`${prefix}${k}`, String(v)]],
    );
  if (fs.existsSync(enFile))
    for (const [k, v] of leaves(JSON.parse(fs.readFileSync(enFile, 'utf8'))))
      if (/coming soon|not (yet )?implemented|under construction|work in progress|\bTBD\b|\bTODO\b/i.test(v))
        findings.push({
          rule: 'placeholder-screen',
          severity: 'error',
          file: 'src/shared/i18n/messages/en.json',
          line: 0,
          match: `${k}: ${v}`,
          why: 'Placeholder copy means an unbuilt screen or action. Build it, or get it descoped in DECISIONS and remove the entry point.',
        });
}
for (const [f, keys] of Object.entries(keysBy)) {
  if (f === 'en.json') continue;
  for (const k of base)
    if (!keys.has(k))
      findings.push({
        rule: 'i18n-missing',
        severity: 'error',
        file: `src/shared/i18n/messages/${f}`,
        line: 0,
        match: k,
        why: `Key exists in en.json but not in ${f}.`,
      });
  for (const k of keys)
    if (!base.has(k))
      findings.push({
        rule: 'i18n-extra',
        severity: 'warn',
        file: `src/shared/i18n/messages/${f}`,
        line: 0,
        match: k,
        why: 'Key is not in en.json.',
      });
}
const used = new Set();
for (const file of files.filter((f) => /\.tsx?$/.test(f))) {
  const text = fs.readFileSync(file, 'utf8');
  for (const m of text.matchAll(/\bt\(\s*['"]([\w.-]+)['"]/g)) {
    used.add(m[1]);
    if (!base.has(m[1]))
      findings.push({
        rule: 'i18n-unknown-key',
        severity: 'error',
        file: rel(file),
        line: lineOf(text, m.index),
        match: m[1],
        why: 'Key used in code is missing from en.json.',
      });
  }
  for (const m of text.matchAll(/(labelKey|titleKey|message):\s*['"]([a-z][\w-]*\.[\w.-]+)['"]/g))
    used.add(m[2]);
}
// Breakpoints must be in rem: px ones sort before Tailwind's rem defaults, so `xl:` lost to `md:` (RM-PM run 1).
{
  const themeFile = path.join(SRC, 'styles/theme.css');
  const css = fs.existsSync(themeFile) ? fs.readFileSync(themeFile, 'utf8') : '';
  for (const m of css.matchAll(/--breakpoint-[\w-]+:\s*[\d.]+px/g))
    findings.push({
      rule: 'breakpoint-px',
      severity: 'error',
      file: 'src/styles/theme.css',
      line: lineOf(css, m.index),
      match: m[0],
      why: 'Use rem for --breakpoint-* (64rem = 1024px), or Tailwind orders the variants wrongly.',
    });
}
// A crash inside one page must keep the shell (nav, header) and offer a way out. One app-level
// boundary replaces the whole app with the error (team RM-PM app, WH sent-history crash).
{
  const routerFile = path.join(SRC, 'app/router.tsx');
  const routesDir = path.join(SRC, 'app/routes');
  const routerText = fs.existsSync(routerFile) ? fs.readFileSync(routerFile, 'utf8') : '';
  const shellAt = routerText.indexOf('<AppShell');
  const childrenAt = shellAt > -1 ? routerText.indexOf('children:', shellAt) : -1;
  const insideShell = childrenAt > -1 && routerText.slice(childrenAt).includes('errorElement');
  const helperFiles = [routesDir, path.join(SRC, 'app')]
    .filter((d) => fs.existsSync(d))
    .flatMap((d) =>
      fs
        .readdirSync(d)
        .filter((f) => /\.tsx?$/.test(f) && f !== 'router.tsx')
        .map((f) => path.join(d, f)),
    );
  const inHelper = helperFiles.some((f) => /errorElement/.test(fs.readFileSync(f, 'utf8')));
  if (routerText && !insideShell && !inHelper)
    findings.push({
      rule: 'route-error-boundary',
      severity: 'error',
      file: 'src/app/router.tsx',
      line: lineOf(routerText, Math.max(shellAt, 0)),
      match: 'no errorElement inside the AppShell routes',
      why: 'Give the routes inside the shell their own errorElement (<RouteError />), so a page crash keeps the nav.',
    });
}
// The browser tab shows the app's name, from project.config.json (kit/merge-parts.mjs writes it).
{
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const title = html.match(/<title>([^<]*)<\/title>/)?.[1]?.trim() ?? '';
  if (!title || /^(app|vite \+ react|example app)$/i.test(title))
    findings.push({
      rule: 'app-title',
      severity: /^example app$/i.test(title) ? 'warn' : 'error',
      file: 'index.html',
      line: lineOf(html, html.indexOf('<title>')),
      match: `<title>${title}</title>`,
      why: 'Set app.name in project.config.json; npm run parts writes it into the <title> and config.json.',
    });
}
const dynamicPrefixes = ['errors.', 'theme.'];
for (const k of base) {
  if (!used.has(k) && !dynamicPrefixes.some((p) => k.startsWith(p))) {
    const anywhere = files.some(
      (f) => fs.readFileSync(f, 'utf8').includes(`'${k}'`) || fs.readFileSync(f, 'utf8').includes(`"${k}"`),
    );
    if (!anywhere)
      findings.push({
        rule: 'i18n-unused',
        severity: 'warn',
        file: 'src/shared/i18n/messages/en.json',
        line: 0,
        match: k,
        why: 'Key is never used.',
      });
  }
}

const errors = findings.filter((f) => f.severity === 'error');
const warns = findings.filter((f) => f.severity !== 'error');
const line = (f) => `- **${f.rule}** \`${f.file}${f.line ? `:${f.line}` : ''}\` — \`${f.match}\` · ${f.why}`;
writeOut('static.json', JSON.stringify({ errors: errors.length, warnings: warns.length, findings }, null, 2));
writeOut(
  'static.md',
  [
    '# Static check',
    '',
    `**${errors.length} errors, ${warns.length} warnings** in ${files.length} files`,
    '',
    '## Errors',
    errors.map(line).join('\n') || 'None.',
    '',
    '## Warnings',
    warns.map(line).join('\n') || 'None.',
    '',
  ].join('\n'),
);
for (const f of findings.slice(0, 40))
  console.log(`${f.severity === 'error' ? '✗' : '!'} ${f.rule} ${f.file}:${f.line} ${f.match}`);
console.log(
  `\nstatic: ${errors.length} errors, ${warns.length} warnings → ${path.relative(process.cwd(), path.join(OUT_DIR, 'static.md'))}`,
);
process.exit(errors.length ? 1 : 0);
