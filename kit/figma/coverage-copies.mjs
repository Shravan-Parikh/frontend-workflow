#!/usr/bin/env node
/**
 * Writes design-ref/coverage-parts/00-auto.json: the frames that are copies of another frame, as
 * "same-as:<slug>" — light/dark twins, older versions of a screen, exact repeats (see twins.mjs for
 * the matching rules and the optional design-ref/copies.json). Matching is by section + frame name +
 * viewport class, never by slug.
 * Frames already mapped in another coverage part are left alone; frames it can't match are left for
 * the area builders (they map them in their own parts).
 *   npm run figma:copies             write 00-auto.json (then npm run parts)
 *   npm run figma:copies -- --dry    print what would be mapped
 *   node kit/figma/coverage-copies.mjs --selftest
 */
import fs from 'node:fs';
import path from 'node:path';
import { findCopies, loadCopiesConfig, readInventory, twinsSelfTest } from './twins.mjs';

if (process.argv.includes('--selftest')) {
  let ok = true;
  for (const [name, pass] of twinsSelfTest()) {
    ok &&= pass;
    console.log(`${pass ? '✓' : '✗'} ${name}`);
  }
  process.exit(ok ? 0 : 1);
}

const REF = 'design-ref';
const PARTS = path.join(REF, 'coverage-parts');
const AUTO = path.join(PARTS, '00-auto.json');
const inv = readInventory(REF);

// A single-builder app keeps coverage in coverage.json; once a parts folder exists, merge-parts
// rebuilds coverage.json from the parts only. Move the existing entries into a part first.
if (!fs.existsSync(PARTS) && fs.existsSync(path.join(REF, 'coverage.json')) && !process.argv.includes('--dry')) {
  const existing = JSON.parse(fs.readFileSync(path.join(REF, 'coverage.json'), 'utf8'));
  if (Object.keys(existing).length) {
    fs.mkdirSync(PARTS, { recursive: true });
    fs.writeFileSync(path.join(PARTS, '10-main.json'), JSON.stringify(existing, null, 1) + '\n');
    console.log(`moved ${Object.keys(existing).length} existing coverage.json entries to ${PARTS}/10-main.json`);
  }
}
const manual = new Set();
if (fs.existsSync(PARTS))
  for (const f of fs.readdirSync(PARTS).filter((x) => x.endsWith('.json') && x !== '00-auto.json'))
    for (const k of Object.keys(JSON.parse(fs.readFileSync(path.join(PARTS, f), 'utf8')))) manual.add(k);

const copies = findCopies(inv, loadCopiesConfig(REF)).filter((c) => !manual.has(c.copy.slug));
const out = Object.fromEntries(copies.map((c) => [c.copy.slug, `same-as:${c.of.slug}`]));
const why = copies.reduce((acc, c) => ((acc[c.why] = (acc[c.why] ?? 0) + 1), acc), {});
const mapped = new Set([...Object.keys(out), ...manual]);
const left = inv.filter((f) => !mapped.has(f.slug));
if (process.argv.includes('--dry')) {
  for (const c of copies) console.log(`${c.why.padEnd(7)} ${c.copy.path ?? `${c.copy.section} / ${c.copy.name}`}  →  ${c.of.path ?? `${c.of.section} / ${c.of.name}`}`);
} else {
  fs.mkdirSync(PARTS, { recursive: true });
  fs.writeFileSync(AUTO, JSON.stringify(out, null, 2) + '\n');
}
console.log(
  `auto coverage: ${Object.keys(out).length} frames mapped as copies (${Object.entries(why).map(([k, n]) => `${k} ${n}`).join(', ') || 'none'})${process.argv.includes('--dry') ? ' [dry run]' : ` → ${AUTO}`}; ${left.length} frames left for builders`,
);
