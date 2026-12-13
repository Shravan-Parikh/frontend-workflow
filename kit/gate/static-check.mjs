#!/usr/bin/env node
/**
 * Static check — reads the source, no browser. Catches what breaks Figma fidelity and the scroll
 * contract before anything runs:
 *   - scroll contract: h-screen, w-screen, 100vh/100vw, min-h-screen
 *   - tokens only: stock Tailwind colours, raw hex/rgb, arbitrary px values, dark: variants
 *   - copy: hard-coded text in JSX (JsxText nodes from the TypeScript AST, so generics, comparisons
 *     and comments never count), missing/unused/unmatched i18n keys, Figma sample text, emoji
 *   - hygiene: inline <svg> outside assets, console.log, inline style colours
 *   - theme: a token name in two Tailwind namespaces that share a utility (--text-x + --color-x)
 * Rules never fire inside comments. `node kit/gate/static-check.mjs --selftest` proves the rules.
 * A file can opt out of one rule with a comment:  // qa-ignore: <rule> — <reason>
 * Writes qa-report/static.json + static.md. Exit 1 on errors.
 */
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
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
    // DigiScrapyard audit (12 Dec): `rows.find(r => r.id === id) ?? rows[0]` sent an Accept for a
    // different bag after the list refreshed. An action must target the record the user opened.
    id: 'selection-fallback',
    severity: 'error',
    re: /\?\?\s*[\w.?]*(rows|items|list|data|results|entries)\??\.?\[0\]/g,
    why: 'Never fall back to another record (e.g. the first row) for the selected one: keep the id the user opened and load it by id; if it is gone, say so.',
  },
  {
    // Same audit: a double tap on Dispatch / Approve / Save sent two requests.
    id: 'raw-use-mutation',
    severity: 'error',
    re: /\buseMutation\s*[<(]/g,
    why: 'Use useSubmitMutation (src/shared/api/mutation.ts): a double tap must send one request.',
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

const lineOf = (text, index) => text.slice(0, index).split('\n').length;
const TEXT_ATTRS = new Set(['aria-label', 'placeholder', 'title', 'alt']);

/**
 * Comment ranges [start, end) of a TS/TSX file, from the parser (not a regex): leading/trailing
 * comments of every node, plus JSX comments {/* … *\/}. Rules never fire inside a comment.
 */
function commentRanges(sf, text) {
  const ranges = new Map();
  const addAll = (list) => {
    for (const r of list ?? []) ranges.set(r.pos, r.end);
  };
  const visit = (node) => {
    addAll(ts.getLeadingCommentRanges(text, node.pos));
    addAll(ts.getTrailingCommentRanges(text, node.end));
    if (ts.isJsxExpression(node) && !node.expression) ranges.set(node.pos, node.end);
    ts.forEachChild(node, visit);
  };
  visit(sf);
  addAll(ts.getLeadingCommentRanges(text, sf.endOfFileToken.pos));
  return [...ranges.entries()];
}

/**
 * Hard-coded copy in JSX, from the TypeScript AST: JsxText nodes with letters, and string literals
 * in aria-label / placeholder / title / alt. Generics (`Promise<Foo>`), comparisons (`a > b && c < d`)
 * and comments mentioning `<main …>` are not JSX text, so they never match (run 4 / DigiScrapyard
 * false positives).
 */
function hardcodedText(sf, text) {
  const out = [];
  const at = (pos) => sf.getLineAndCharacterOfPosition(pos).line + 1;
  const visit = (node) => {
    if (ts.isJsxText(node)) {
      const raw = text.slice(node.pos, node.end);
      const s = raw.replace(/\s+/g, ' ').trim();
      const words = s.replace(/&#?\w+;/g, ' ').trim(); // &nbsp; &middot; are not copy
      if (/\p{L}/u.test(words) && words.length >= 2 && !/^[A-Z_]+$/.test(words))
        out.push({ line: at(node.pos + Math.max(0, raw.search(/\S/))), match: s.slice(0, 60), attr: false });
    } else if (ts.isJsxAttribute(node) && TEXT_ATTRS.has(node.name.getText(sf))) {
      let init = node.initializer;
      if (init && ts.isJsxExpression(init)) init = init.expression;
      if (init && (ts.isStringLiteral(init) || ts.isNoSubstitutionTemplateLiteral(init)) && /[A-Za-z]/.test(init.text))
        out.push({ line: at(node.getStart(sf)), match: `${node.name.getText(sf)}="${init.text.slice(0, 50)}"`, attr: true });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

/** Colour names the project defines as tokens (--color-<name>), which are not stock colours. */
export function projectColoursOf(css) {
  return new Set([...css.matchAll(/--color-([\w-]+)\s*:/g)].map((m) => m[1]));
}

/** All rule findings for one source file (without file name / why). */
export function checkSource(fileName, text, { projectColours = new Set() } = {}) {
  const findings = [];
  const ignored = new Set([...text.matchAll(/qa-ignore:\s*([\w-]+)/g)].map((m) => m[1]));
  const isCss = fileName.endsWith('.css');
  const isTheme = fileName.endsWith('styles/theme.css');
  const sf = isCss
    ? null
    : ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const comments = isCss ? [...text.matchAll(/\/\*[\s\S]*?\*\//g)].map((m) => [m.index, m.index + m[0].length]) : commentRanges(sf, text);
  const inComment = (i) => comments.some(([a, b]) => i >= a && i < b);
  const lines = text.split('\n');
  for (const rule of RULES) {
    if (ignored.has(rule.id)) continue;
    if (isTheme && ['raw-colour', 'viewport-unit'].includes(rule.id)) continue;
    if (isCss && !['raw-colour', 'viewport-unit'].includes(rule.id)) continue;
    for (const m of text.matchAll(rule.re)) {
      const lineNo = lineOf(text, m.index);
      const line = lines[lineNo - 1] ?? '';
      if (inComment(m.index) || /^\s*(\*|\/\/)/.test(line)) continue; // comments explain rules; they are not violations
      if (rule.id === 'viewport-unit' && /h-dvh/.test(line) && fileName.endsWith('AppShell.tsx')) continue;
      if (rule.id === 'stock-colour' && projectColours.has(m[0].replace(/^[a-z]+-/, ''))) continue;
      if (rule.id === 'raw-use-mutation' && fileName.endsWith('shared/api/mutation.ts')) continue;
      findings.push({ rule: rule.id, severity: rule.severity, line: lineNo, match: m[0], why: rule.why });
    }
  }
  if (fileName.endsWith('.tsx') && !ignored.has('hardcoded-text'))
    for (const h of hardcodedText(sf, text))
      findings.push({
        rule: 'hardcoded-text',
        severity: 'error',
        line: h.line,
        match: h.match,
        why: h.attr ? 'Attribute text must come from t() too.' : 'Put user-facing text in shared/i18n/messages and use t().',
      });
  return findings;
}

/**
 * Tailwind theme namespaces that share a utility prefix. A token name defined in two of them is
 * ambiguous: with --text-page (font size) and --color-page (colour), `text-page` resolved to the
 * colour and every desktop title lost its size (RM-PM run 4).
 */
const NAMESPACES = ['text-shadow', 'inset-shadow', 'drop-shadow', 'font-weight', 'color', 'text', 'font', 'shadow'];
const SHARED_PREFIX = [
  ['text', 'color', 'text'],
  ['shadow', 'color', 'shadow'],
  ['inset-shadow', 'color', 'inset-shadow'],
  ['drop-shadow', 'color', 'drop-shadow'],
  ['text-shadow', 'color', 'text-shadow'],
  ['font', 'font', 'font-weight'],
];
/** [start, end) of every `@theme { … }` block: only declarations there are Tailwind theme tokens. */
function themeBlocks(css) {
  const out = [];
  for (const m of css.matchAll(/@theme\b[^{]*\{/g)) {
    let depth = 1;
    let i = m.index + m[0].length;
    for (; i < css.length && depth; i++) depth += css[i] === '{' ? 1 : css[i] === '}' ? -1 : 0;
    out.push([m.index, i]);
  }
  return out;
}
export function tokenNamespaceClashes(css) {
  const defined = {}; // namespace → Map(name → line)
  const blocks = themeBlocks(css);
  for (const m of css.matchAll(/--([a-z][\w-]*)\s*:/g)) {
    if (!blocks.some(([a, b]) => m.index > a && m.index < b)) continue; // :root helpers like --text-muted

    const ns = NAMESPACES.find((n) => m[1].startsWith(`${n}-`));
    if (!ns) continue;
    const name = m[1].slice(ns.length + 1);
    if (!name || name.includes('--')) continue; // --text-sm--line-height is a sub-value, not a token
    (defined[ns] ??= new Map()).has(name) || defined[ns].set(name, lineOf(css, m.index));
  }
  const out = [];
  for (const [prefix, a, b] of SHARED_PREFIX)
    for (const [name, lineA] of defined[a] ?? [])
      if (defined[b]?.has(name))
        out.push({
          line: Math.max(lineA, defined[b].get(name)),
          match: `--${a}-${name} and --${b}-${name}`,
          why: `\`${prefix}-${name}\` is ambiguous (Tailwind can resolve it to either token). Rename one, e.g. --${b}-${name}-size.`,
        });
  return out;
}

function selfTest() {
  const tsx = (src) => checkSource('src/x.tsx', src).filter((f) => f.rule === 'hardcoded-text').map((f) => f.match);
  const cases = [
    ['JSX text is flagged', tsx('export const A = () => <p>Save changes</p>;').length === 1],
    ['text after an expression is flagged', tsx('export const A = ({ n }: { n: number }) => <p>{n} items</p>;')[0] === 'items'],
    ['attribute text is flagged', tsx('export const A = () => <input placeholder="Search items" />;').length === 1],
    ['attribute expression string is flagged', tsx("export const A = () => <img alt={'Logo'} />;").length === 1],
    ['t() text is clean', tsx("export const A = () => <p>{t('a.b')}</p>;").length === 0],
    ['generic return type is clean', tsx('type F = () => Promise<Foo>; export const g = async (): Promise<Array<Bar>> => [];').length === 0],
    ['comparisons are clean', tsx('export const ok = (a: number, b: number, c: number, d: number) => a > b && c < d;').length === 0],
    ['iso < max is clean', tsx("export const inRange = (iso: string, max: string) => iso < max && iso > 'a';").length === 0],
    ['JSX comment is clean', tsx('export const A = () => <div>{/* the shell owns <main data-scroll-root> */}</div>;').length === 0],
    ['doc comment is clean', tsx('/** Pages live inside <main data-scroll-root> and never scroll. */\nexport const A = () => <div />;').length === 0],
    ['line comment is clean', tsx('// renders <b>Bold text</b> here\nexport const A = () => <div />;').length === 0],
    ['entities / symbols are clean', tsx('export const A = () => <p>&nbsp;·{1}/{2}×</p>;').length === 0],
    ['qa-ignore opts out', tsx('// qa-ignore: hardcoded-text — brand name\nexport const A = () => <p>Acme</p>;').length === 0],
  ];
  const colours = projectColoursOf('@theme { --color-neutral: #777; --color-surface: #fff; }');
  const stock = (src) => checkSource('src/x.tsx', src, { projectColours: colours }).filter((f) => f.rule === 'stock-colour').length;
  cases.push(
    ['stock colour is flagged', stock('export const c = "bg-blue-500 text-gray-700";') === 2],
    ['project token named like a stock colour is allowed', stock('export const c = "bg-neutral text-neutral border-neutral";') === 0],
    ['stock shade of a project token name is still flagged', stock('export const c = "bg-neutral-500";') === 1],
    ['rule match inside a comment is ignored', stock('/* was bg-blue-500 before */ export const c = "bg-surface";') === 0],
  );
  const clash = (css) => tokenNamespaceClashes(css).map((c) => c.match);
  cases.push(
    ['--text-page + --color-page clash', clash('@theme { --text-page: 1.5rem; --color-page: #000; }')[0] === '--color-page and --text-page'],
    ['--shadow-card + --color-card clash', clash('@theme { --shadow-card: 0 1px 2px #0003; --color-card: #fff; }').length === 1],
    ['--font-x + --font-weight-x clash', clash('@theme { --font-display: Inter; --font-weight-display: 700; }').length === 1],
    ['distinct names are clean', clash('@theme { --text-title: 2rem; --text-title--line-height: 2.5rem; --color-title: #111; --font-weight-bold: 700; --radius-page: 4px; --color-page2: #fff; }').length === 1],
    ['sub-values and other namespaces are clean', clash('@theme { --text-sm: 1rem; --text-sm--line-height: 1.2; --radius-sm: 2px; --spacing-sm: 4px; }').length === 0],
    ['plain vars outside @theme are not tokens', clash(':root { --text-muted: #666; }\n@theme inline { --color-muted: var(--text-muted); }').length === 0],
  );
  let ok = true;
  for (const [name, pass] of cases) {
    ok &&= pass;
    console.log(`${pass ? '✓' : '✗ FAILED'} ${name}`);
  }
  process.exit(ok ? 0 : 1);
}
if (process.argv.includes('--selftest')) selfTest();

const files = walk(SRC);
const findings = [];
const rel = (p) => path.relative(ROOT, p);

// Colour names the project defines as tokens (--color-<name> in src/styles/*.css) are not stock colours,
// e.g. a semantic `neutral` tone (DigiScrapyard run: bg-neutral was flagged and had to be renamed).
const themeFile = path.join(SRC, 'styles/theme.css');
const styleCss = files.filter((f) => f.endsWith('.css')).map((f) => fs.readFileSync(f, 'utf8')).join('\n');
const projectColours = projectColoursOf(styleCss);

for (const file of files) {
  const text = fs.readFileSync(file, 'utf8');
  for (const f of checkSource(file, text, { projectColours })) findings.push({ ...f, file: rel(file) });
}
if (fs.existsSync(themeFile)) {
  const css = fs.readFileSync(themeFile, 'utf8');
  for (const c of tokenNamespaceClashes(css))
    findings.push({ rule: 'token-namespace-clash', severity: 'error', file: rel(themeFile), ...c });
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
