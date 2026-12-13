#!/usr/bin/env node
/**
 * Lists, per area, the frames a builder still has to build and map (frames not yet in any coverage
 * part or coverage.json — run npm run figma:copies first so copies are already mapped), into
 * docs/screens/<area>.md. Hand each builder its file.
 *
 * Areas: design-ref/areas.json, { "<area>": ["<regex on 'page / section / frame name'>", …] }, first
 * match wins, e.g. { "admin": ["— Admin$", "/ Admin /"], "shopfloor": ["Shopfloor"] }.
 * Without it, each top-level Figma section is an area (the page when a frame has no section).
 *   node kit/figma/area-frames.mjs            write docs/screens/*.md
 *   node kit/figma/area-frames.mjs --dry      print the counts only
 */
import fs from 'node:fs';
import path from 'node:path';
import { readInventory } from './twins.mjs';

const REF = 'design-ref';
const inv = readInventory(REF);
const readJson = (f) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {});
const covered = new Set(Object.keys(readJson(path.join(REF, 'coverage.json'))));
const partsDir = path.join(REF, 'coverage-parts');
if (fs.existsSync(partsDir))
  for (const f of fs.readdirSync(partsDir).filter((x) => x.endsWith('.json')))
    for (const k of Object.keys(readJson(path.join(partsDir, f)))) covered.add(k);
for (const f of Array.isArray(readJson(path.join(REF, 'frames.json'))) ? readJson(path.join(REF, 'frames.json')) : [])
  covered.add(String(f.png ?? '').replace(/\.png$/, ''));

const areasFile = path.join(REF, 'areas.json');
const rules = fs.existsSync(areasFile)
  ? Object.entries(readJson(areasFile)).map(([area, res]) => [area, res.map((r) => new RegExp(r))])
  : null;
const label = (f) => f.path ?? [f.page, f.section, f.name].filter(Boolean).join(' / ');
const slugify = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'other';
const areaOf = (f) => {
  if (rules) return rules.find(([, res]) => res.some((re) => re.test(label(f))))?.[0] ?? 'other';
  return slugify((f.section ?? '').split(' / ')[0] || f.page || 'other');
};

const byArea = new Map();
for (const f of inv.filter((x) => !covered.has(x.slug))) {
  const a = areaOf(f);
  (byArea.get(a) ?? byArea.set(a, []).get(a)).push(f);
}
const dry = process.argv.includes('--dry');
if (!dry) fs.mkdirSync('docs/screens', { recursive: true });
for (const [area, rows] of [...byArea.entries()].sort()) {
  const md = [
    `# ${area}: frames to build and map`,
    '',
    `${rows.length} frames not yet covered (copies already mapped by npm run figma:copies are not listed).`,
    '',
    '| Section | Frame | Id | Slug (spec: design-ref/frames/<slug>.json, png: design-ref/png/<slug>.png) | Size |',
    '|---|---|---|---|---|',
    ...rows.map((f) => `| ${f.section ?? ''} | ${f.name} | ${f.id} | \`${f.slug}\` | ${f.w}×${f.h} |`),
  ];
  if (!dry) fs.writeFileSync(`docs/screens/${area}.md`, md.join('\n') + '\n');
  console.log(`${area}: ${rows.length}`);
}
if (rules && byArea.has('other')) console.log('! frames matching no area in design-ref/areas.json are in "other"');
