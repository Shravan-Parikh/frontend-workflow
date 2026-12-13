#!/usr/bin/env node
/**
 * Second-theme token map from the design itself: pairs every theme copy (e.g. "Light · <section>",
 * "<name> (Dark)") with its twin (twins.mjs: same section + name + viewport class, theme mark
 * ignored), walks both spec trees in step and counts which fill/border each value of the primary
 * frame becomes in the copy. The top mapping per primary colour is the copy theme's token value.
 *   npm run figma:light                    table "primary value → copy value ×count", per theme
 *   npm run figma:light -- "#262a38->"     which layer names carry that mapping (e.g. Field, Unit)
 * Theme words and the primary theme: design-ref/copies.json (see twins.mjs).
 */
import fs from 'node:fs';
import { findCopies, loadCopiesConfig, makeMatcher, readInventory } from './twins.mjs';

const cfg = loadCopiesConfig();
const m = makeMatcher(cfg);
const inv = readInventory();
const load = (f) => {
  try {
    return JSON.parse(fs.readFileSync(`design-ref/${f.spec ?? `frames/${f.slug}.json`}`, 'utf8')).spec;
  } catch {
    return null;
  }
};
const pairs = findCopies(inv, cfg).filter((c) => c.why === 'theme');
const map = {}; // "<theme> <kind> <primary value>" → { copyValue: count }
const add = (theme, kind, a, b) => {
  if (!a || !b || typeof a !== 'string' || typeof b !== 'string') return;
  const key = `${theme} ${kind} ${a}`;
  map[key] ??= {};
  map[key][b] = (map[key][b] ?? 0) + 1;
};
const want = process.argv[2];
const names = {};
function walk(theme, a, b) {
  if (!a || !b) return;
  add(theme, 'fill', a.fill, b.fill);
  add(theme, 'border', a.border, b.border);
  if (want) {
    const k = `${a.border ?? ''}->${b.border ?? ''}|${a.fill ?? ''}->${b.fill ?? ''}`;
    if (k.includes(want)) names[a.name] = (names[a.name] ?? 0) + 1;
  }
  const ca = a.children ?? [];
  const cb = b.children ?? [];
  for (let i = 0; i < Math.min(ca.length, cb.length); i++) if (ca[i].name === cb[i].name) walk(theme, ca[i], cb[i]);
}
for (const { copy, of } of pairs) walk(m.themeOf(copy) ?? 'copy', load(of), load(copy));
console.log(`${pairs.length} theme pair(s)`);
const total = (v) => v.reduce((s, x) => s + x[1], 0);
const rows = Object.entries(map)
  .map(([k, v]) => [k, Object.entries(v).sort((a, b) => b[1] - a[1])])
  .sort((a, b) => total(b[1]) - total(a[1]));
for (const [k, v] of rows.slice(0, 70)) console.log(k.padEnd(40), v.slice(0, 3).map(([c, n]) => `${c}×${n}`).join('  '));
if (want) console.log(want, Object.entries(names).sort((a, b) => b[1] - a[1]).slice(0, 15));
