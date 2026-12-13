/**
 * Matching copies of a frame in design-ref/inventory.json: light/dark twins, older versions of a
 * screen, exact repeats. By section + frame name + viewport class (never by slug: slugs are cut at
 * 60 chars and get -2/-3 suffixes, so twins rarely share one). Used by coverage-copies.mjs and
 * light-tokens.mjs.
 *
 * Works without configuration for the usual namings ("Light · Orders", "Orders (Dark)",
 * "V8 Mobile — Admin" vs "V9 Mobile — Admin", "V2 / Login" vs "V3 / Login"). Per project, optional
 * design-ref/copies.json:
 *   {
 *     "themeWords": { "light": ["light", "light mode"], "dark": ["dark"] },
 *     "primaryTheme": "dark",            // when both twins are marked ("Light · X" and "Dark · X")
 *     "versions": [{ "older": "^V8 Mobile — (.+)$", "current": "V9 Mobile — $1" }],  // section rules
 *     "aliases": [["\\bdialog\\b", "sheet"]],   // names that mean the same screen
 *     "repeats": true                    // identical section + name + size → same-as the first
 *   }
 */
import fs from 'node:fs';
import path from 'node:path';

export function loadCopiesConfig(ref = 'design-ref') {
  const file = path.join(ref, 'copies.json');
  const cfg = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  return {
    themeWords: cfg.themeWords ?? { light: ['light mode', 'light'], dark: ['dark mode', 'dark'] },
    primaryTheme: cfg.primaryTheme ?? null,
    versions: (cfg.versions ?? []).map((v) => ({ older: new RegExp(v.older), current: v.current })),
    aliases: (cfg.aliases ?? []).map(([re, to]) => [new RegExp(re, 'gi'), to]),
    repeats: cfg.repeats !== false,
  };
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function makeMatcher(cfg) {
  const themeRes = Object.entries(cfg.themeWords).map(([theme, words]) => [
    theme,
    new RegExp(`(^|[^\\p{L}])(${words.map(esc).join('|')})(?=$|[^\\p{L}])`, 'iu'),
  ]);
  const VERSION = /(^|[^\p{L}\d])v(\d+)(?=$|[^\p{L}\d])/giu;
  const themeOf = (f) => {
    const label = `${f.section ?? ''} | ${f.name ?? ''}`;
    for (const [theme, re] of themeRes) if (re.test(label)) return theme;
    return null;
  };
  const versionOf = (f) => {
    const nums = [...`${f.section ?? ''} ${f.name ?? ''}`.matchAll(VERSION)].map((m) => Number(m[2]));
    return nums.length ? Math.max(...nums) : null;
  };
  const norm = (s, { theme = true, version = true } = {}) => {
    let out = String(s ?? '');
    if (theme) for (const [, re] of themeRes) out = out.replace(new RegExp(re.source, 'giu'), '$1');
    if (version) out = out.replace(VERSION, '$1');
    for (const [re, to] of cfg.aliases) out = out.replace(re, to);
    return out
      .toLowerCase()
      .replace(/[^\p{L}\d]+/gu, ' ')
      .trim();
  };
  /** The screen a frame shows, ignoring theme and version marks. */
  const screenKey = (f, opts) => `${norm(f.section, opts)}||${norm(f.name, opts)}||${f.viewport ?? ''}`;
  return { themeOf, versionOf, norm, screenKey };
}

/**
 * Every frame that is a copy of another: [{ copy, of, why }] with why = repeat | theme | version.
 * `of` is always the more "primary" frame (unmarked theme or primaryTheme, newest version, first
 * repeat), so the mapping has no cycles.
 */
export function findCopies(inventory, cfg = loadCopiesConfig()) {
  const m = makeMatcher(cfg);
  const out = [];
  const taken = new Set();
  const push = (copy, of, why) => {
    if (copy.slug === of.slug || taken.has(copy.slug)) return;
    taken.add(copy.slug);
    out.push({ copy, of, why });
  };
  // 1. Exact repeats.
  if (cfg.repeats) {
    const first = new Map();
    for (const f of inventory) {
      const k = `${f.section ?? ''}||${f.name}||${Math.round(f.w ?? 0)}x${Math.round(f.h ?? 0)}`;
      if (first.has(k)) push(f, first.get(k), 'repeat');
      else first.set(k, f);
    }
  }
  // 2. Explicit section version rules (copies.json "versions").
  for (const f of inventory) {
    for (const rule of cfg.versions) {
      const sec = f.section ?? '';
      if (!rule.older.test(sec)) continue;
      const want = sec.replace(rule.older, rule.current);
      const twin = inventory.find(
        (x) => x.section === want && m.norm(x.name) === m.norm(f.name) && (x.viewport ?? '') === (f.viewport ?? ''),
      );
      if (twin) push(f, twin, 'version');
    }
  }
  // 3. Versions marked V<n>: older → the newest version of the same screen (same theme).
  const byScreen = new Map();
  for (const f of inventory) {
    const k = `${m.screenKey(f, { theme: false })}`;
    (byScreen.get(k) ?? byScreen.set(k, []).get(k)).push(f);
  }
  for (const group of byScreen.values()) {
    const versions = group.map((f) => m.versionOf(f)).filter((v) => v !== null);
    if (new Set(versions).size < 2) continue;
    const newest = Math.max(...versions);
    const target = group.find((f) => m.versionOf(f) === newest);
    for (const f of group) if (m.versionOf(f) !== null && m.versionOf(f) < newest) push(f, target, 'version');
  }
  // 4. Theme twins: a frame marked with a theme → its unmarked twin, or the primaryTheme twin.
  const primaryOf = new Map();
  for (const f of inventory) {
    if (taken.has(f.slug)) continue;
    const k = m.screenKey(f, { version: false });
    const cur = primaryOf.get(k);
    const rank = (x) => (m.themeOf(x) === null ? 0 : m.themeOf(x) === cfg.primaryTheme ? 1 : 2);
    if (!cur || rank(f) < rank(cur)) primaryOf.set(k, f);
  }
  for (const f of inventory) {
    if (taken.has(f.slug) || m.themeOf(f) === null) continue;
    const p = primaryOf.get(m.screenKey(f, { version: false }));
    if (p && p.slug !== f.slug && m.themeOf(p) !== m.themeOf(f)) push(f, p, 'theme');
  }
  return out;
}

export function readInventory(ref = 'design-ref') {
  const file = path.join(ref, 'inventory.json');
  if (!fs.existsSync(file)) throw new Error(`${file} not found — run npm run figma:pull first`);
  return JSON.parse(fs.readFileSync(file, 'utf8')).frames ?? [];
}

/** Offline self-test for the matcher. */
export function twinsSelfTest() {
  const inv = [
    { slug: 'home', section: 'Mobile — Admin', name: 'Home', viewport: 'mobile', w: 390, h: 844 },
    { slug: 'home-light', section: 'Light · Mobile — Admin', name: 'Home', viewport: 'mobile', w: 390, h: 844 },
    { slug: 'home-desktop', section: 'Desktop — Admin', name: 'Home', viewport: 'desktop', w: 1440, h: 900 },
    { slug: 'orders-v8', section: 'V8 Mobile — Admin', name: 'Orders', viewport: 'mobile', w: 390, h: 844 },
    { slug: 'orders-v9', section: 'V9 Mobile — Admin', name: 'Orders', viewport: 'mobile', w: 390, h: 844 },
    { slug: 'login-dark', section: 'Auth', name: 'Login (Dark)', viewport: 'mobile', w: 390, h: 844 },
    { slug: 'login', section: 'Auth', name: 'Login', viewport: 'mobile', w: 390, h: 844 },
    { slug: 'login-2', section: 'Auth', name: 'Login', viewport: 'mobile', w: 390, h: 844 },
    { slug: 'darkroom', section: 'Media', name: 'Darkroom gallery', viewport: 'mobile', w: 390, h: 844 },
  ];
  const got = Object.fromEntries(findCopies(inv, loadCopiesConfig('/nonexistent')).map((c) => [c.copy.slug, `${c.why}:${c.of.slug}`]));
  const checks = [
    ['light copy → dark (unmarked) twin', got['home-light'] === 'theme:home'],
    ['mobile and desktop are not twins', !got['home-desktop']],
    ['older version → newest', got['orders-v8'] === 'version:orders-v9'],
    ['"(Dark)" in the name is a theme mark', got['login-dark'] === 'theme:login'],
    ['exact repeat → first', got['login-2'] === 'repeat:login'],
    ['a word containing "dark" is not a theme mark', !got.darkroom],
    ['primary frames are not copies', !got.home && !got.login && !got['orders-v9']],
  ];
  return checks;
}
