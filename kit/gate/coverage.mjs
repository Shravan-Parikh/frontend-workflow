#!/usr/bin/env node
/**
 * Coverage — every Figma frame in scope is accounted for, so a build can't quietly cover one
 * corner of the design (RM-PM run 1: one Figma link → only the Shopfloor list was built).
 *
 * A frame counts as covered when it is:
 *   - mapped for pixel diff in design-ref/frames.json (by png), or
 *   - listed in design-ref/coverage.json as one of:
 *       "route:/path?query"        built; reproduced at that route (path must be in qa.config routes).
 *                                  ?state=s / ?open=d are opened by the audit, which needs
 *                                  data-qa-state="s" / data-qa="d" on screen (coverage-state-unverified)
 *       "same-as:<slug>"           same screen/state as another covered frame (e.g. light copy, duplicate);
 *                                  frames with different names need "same-as:<slug> — <why>"
 *       "component"                design-system / component sheet, not a screen
 *       "not-a-screen: <why>"      cover, notes, flow arrows, annotations …
 *       "descoped: <decision id>"  the developer said not to build it; the id must be in docs/DECISIONS.md
 *
 * Also: pages of the Figma file that were not pulled must be named in docs/DECISIONS.md (someone
 * decided they are old/out of scope), never skipped silently.
 *
 *   node kit/gate/coverage.mjs          error on anything unaccounted for (full gate)
 *   node kit/gate/coverage.mjs --warn   report only (quick gate, while building)
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, writeOut } from './lib.mjs';

const args = parseArgs();
const warnOnly = args.has('--warn');
const REF = path.join(ROOT, 'design-ref');
const readJson = (p, d) => (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : d);

const inventory = readJson(path.join(REF, 'inventory.json'), { frames: [] }).frames ?? [];
const fileIndex = readJson(path.join(REF, 'file-index.json'), { files: [] });
const frameMap = readJson(path.join(REF, 'frames.json'), []);
const coverage = readJson(path.join(REF, 'coverage.json'), {});
const qa = readJson(path.join(ROOT, 'qa/qa.config.json'), { routes: [] });
const decisionsFile = path.join(ROOT, 'docs/DECISIONS.md');
const decisions = fs.existsSync(decisionsFile) ? fs.readFileSync(decisionsFile, 'utf8') : '';

const routes = new Set((qa.routes ?? []).map((r) => r.path));
const pixel = new Set(frameMap.map((f) => String(f.png ?? '').replace(/\.png$/, '')));
const bySlug = new Map(inventory.map((f) => [f.slug, f]));

const problems = [];
const counts = { pixel: 0, route: 0, 'same-as': 0, component: 0, 'not-a-screen': 0, descoped: 0, missing: 0 };
const missing = [];

/** A frame name without theme / copy / version words, to tell twins from different states. */
const sameAsName = (name) =>
  String(name ?? '')
    .toLowerCase()
    .replace(/\b(light|dark|copy|v\d+|new|old|final|latest)\b/g, '')
    .replace(/[\s·()_-]+\d*$/, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

function resolve(slug, seen = new Set()) {
  if (pixel.has(slug)) return 'pixel';
  const v = coverage[slug];
  if (typeof v !== 'string') return null;
  if (v.startsWith('route:')) {
    const p = v.slice(6).trim().split('?')[0];
    if (!routes.has(p)) problems.push(`${slug}: route ${p} is not in qa/qa.config.json routes`);
    return 'route';
  }
  if (v.startsWith('same-as:')) {
    const [target, reason] = v.slice(8).split(/\s+—\s+/);
    const other = target.trim();
    // A light/dark twin or a copy has the same name; a different name is a different state, and
    // RM-PM run 5 mapped "camera permission error" → "camera live" and "filled" → "empty". Say why.
    const a = bySlug.get(slug);
    const b = bySlug.get(other);
    if (a && b && sameAsName(a.name) !== sameAsName(b.name) && !reason?.trim())
      problems.push(
        `${slug}: same-as ${other}, but "${a.name}" and "${b.name}" are different frames: build its state (route:…?state=) or write "same-as:${other} — <why it looks the same>"`,
      );
    if (!bySlug.has(other)) problems.push(`${slug}: same-as ${other}, which is not in the inventory`);
    if (seen.has(other)) return null;
    seen.add(slug);
    return resolve(other, seen) ? 'same-as' : null;
  }
  if (v === 'component') return 'component';
  if (v.startsWith('not-a-screen')) {
    if (!/not-a-screen:\s*\S/.test(v)) problems.push(`${slug}: "not-a-screen" needs a reason`);
    return 'not-a-screen';
  }
  if (v.startsWith('descoped')) {
    // The decision id may sit anywhere: "descoped: V2", "descoped (V2: superseded)" (RM-PM run 5 failed
    // its full gate late on the second form).
    const ids = v.match(/\b[A-Z]{1,4}-?\d+\b/g) ?? [];
    const id = ids.find((x) => decisions.includes(x)) ?? ids[0];
    if (!id || !decisions.includes(id))
      problems.push(`${slug}: descoped without a developer decision in docs/DECISIONS.md (${id ?? 'no id'})`);
    return 'descoped';
  }
  problems.push(`${slug}: unknown coverage value "${v}"`);
  return null;
}

for (const f of inventory) {
  const kind = resolve(f.slug);
  if (kind) counts[kind]++;
  else {
    counts.missing++;
    missing.push(f);
  }
}
for (const k of Object.keys(coverage))
  if (!bySlug.has(k)) problems.push(`coverage.json lists ${k}, which is not in design-ref/inventory.json`);

// Pages nobody decided about.
const pulledPages = new Set(inventory.map((f) => f.page));
const skippedPages = fileIndex.files.flatMap((file) =>
  file.pages.filter((p) => p.frames > 0 && !pulledPages.has(p.name)).map((p) => p.name),
);
for (const p of skippedPages)
  if (!decisions.includes(p))
    problems.push(
      `Figma page "${p}" was not pulled and docs/DECISIONS.md doesn't say why (old version? out of scope? — ask the developer)`,
    );

const bySection = {};
for (const f of missing) {
  const k = `${f.page}${f.section ? ` / ${f.section}` : ''}`;
  (bySection[k] ??= []).push(f.name);
}
const total = inventory.length;
const built = counts.pixel + counts.route + counts['same-as'];
const pct = total ? Math.round(((total - counts.missing) / total) * 100) : 0;
// same-as chains resolve a frame more than once: report each problem once.
problems.splice(0, problems.length, ...new Set(problems));
const fail = !warnOnly && (counts.missing > 0 || problems.length > 0);

const md = [
  `# Coverage ${total === 0 ? 'no Figma inventory yet' : fail ? 'FAILED ❌' : counts.missing || problems.length ? 'incomplete (warn) ⚠️' : 'complete ✅'}`,
  '',
  `${total} frames in scope · ${pct}% accounted for · built ${built} (pixel ${counts.pixel}, route ${counts.route}, same-as ${counts['same-as']}) · component ${counts.component} · not-a-screen ${counts['not-a-screen']} · descoped ${counts.descoped} · **missing ${counts.missing}**`,
  '',
  skippedPages.length ? `Pages not pulled: ${skippedPages.map((p) => `"${p}"`).join(', ')}` : '',
  '',
  ...(problems.length ? ['## Problems', '', ...problems.map((p) => `- ${p}`), ''] : []),
  ...(missing.length
    ? [
        '## Frames not built or accounted for',
        '',
        ...Object.entries(bySection).map(
          ([k, names]) =>
            `- **${k}** (${names.length}): ${names.slice(0, 12).join(' · ')}${names.length > 12 ? ' …' : ''}`,
        ),
      ]
    : []),
].join('\n');
writeOut('coverage.md', md);
console.log(md.split('\n').slice(0, 30).join('\n'));
if (total === 0) console.log('No design-ref/inventory.json frames — run the Figma pull first.');
process.exit(fail ? 1 : 0);
