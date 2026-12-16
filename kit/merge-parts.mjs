#!/usr/bin/env node
/**
 * For big apps built in parallel (several builders, one per area — see kit/templates/BUILD-BRIEF.md).
 * Builds the shared files from per-area parts, so no two builders edit the same file:
 *   src/shared/i18n/parts/<lang>/*.json → src/shared/i18n/messages/<lang>.json  (deep merge; a key
 *                                          defined twice with different text is an error)
 *   qa/parts/*.json  { routes: [], flows: [] } → qa/qa.config.json "routes" + "flows" (other fields untouched)
 *   design-ref/frames-parts/*.json  []   → design-ref/frames.json
 *   design-ref/coverage-parts/*.json {}  → design-ref/coverage.json
 * Each output is only written when its parts folder exists, so single-builder apps are unaffected.
 * Always: app.name from project.config.json → index.html <title> and public/config.json appName.
 * Run: npm run parts (the gate and dev/build run it first). Never hand-edit a generated file.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const list = (dir) =>
  fs.existsSync(dir)
    ? fs
        .readdirSync(dir)
        .filter((f) => f.endsWith('.json'))
        .sort()
        .map((f) => path.join(dir, f))
    : [];
const rel = (f) => path.relative(ROOT, f);
const sha = (buf) => crypto.createHash('sha1').update(buf).digest('hex');
/** Hash of each generated messages/<lang>.json as the last merge wrote it (to spot hand edits). */
const STAMP_FILE = path.join(ROOT, 'src/shared/i18n/parts/.merged.json');
const errors = [];
const summary = [];

function deepMerge(into, from, file, trail = []) {
  for (const [k, v] of Object.entries(from)) {
    const at = [...trail, k];
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      if (into[k] !== undefined && (typeof into[k] !== 'object' || into[k] === null))
        errors.push(`${file}: ${at.join('.')} is text elsewhere and an object here`);
      into[k] = into[k] && typeof into[k] === 'object' ? into[k] : {};
      deepMerge(into[k], v, file, at);
    } else {
      if (into[k] !== undefined && into[k] !== v)
        errors.push(`${file}: ${at.join('.')} defined twice with different text`);
      into[k] = v;
    }
  }
}

// i18n, per language folder.
const i18nParts = path.join(ROOT, 'src/shared/i18n/parts');
if (fs.existsSync(i18nParts))
  for (const lang of fs
    .readdirSync(i18nParts)
    .filter((d) => fs.statSync(path.join(i18nParts, d)).isDirectory())) {
    const messages = {};
    for (const f of list(path.join(i18nParts, lang))) deepMerge(messages, read(f), rel(f));
    const out = path.join(ROOT, `src/shared/i18n/messages/${lang}.json`);
    // messages/<lang>.json is generated. Keys typed straight into it were silently dropped by the next
    // merge (RM-PM run 5). If it was edited by hand since the last merge, refuse and name the keys.
    const stamps = fs.existsSync(STAMP_FILE) ? JSON.parse(fs.readFileSync(STAMP_FILE, 'utf8')) : {};
    if (fs.existsSync(out) && stamps[lang] && stamps[lang] !== sha(fs.readFileSync(out))) {
      const flat = (o, p = '', acc = {}) => {
        for (const [k, v] of Object.entries(o)) {
          const key = p ? `${p}.${k}` : k;
          if (v && typeof v === 'object') flat(v, key, acc);
          else acc[key] = v;
        }
        return acc;
      };
      const before = flat(JSON.parse(fs.readFileSync(out, 'utf8')));
      const after = flat(messages);
      const lost = Object.keys(before).filter((k) => before[k] !== after[k]);
      if (lost.length) {
        console.error(
          `✗ src/shared/i18n/messages/${lang}.json was edited by hand; merging would drop or change ${lost.length} key(s): ${lost.slice(0, 12).join(', ')}${lost.length > 12 ? ' …' : ''}\n  Move them into src/shared/i18n/parts/${lang}/<area>.json (the lead's keys: parts/${lang}/00-core.json), then run npm run parts again.`,
        );
        process.exit(1);
      }
    }
    const text = JSON.stringify(messages, null, 2) + '\n';
    fs.writeFileSync(out, text);
    stamps[lang] = sha(Buffer.from(text));
    fs.writeFileSync(STAMP_FILE, JSON.stringify(stamps, null, 2) + '\n');
    summary.push(`${lang}: ${Object.keys(messages).length} namespaces`);
  }

// QA routes.
const qaParts = path.join(ROOT, 'qa/parts');
if (fs.existsSync(qaParts)) {
  const qaFile = path.join(ROOT, 'qa/qa.config.json');
  const qa = read(qaFile);
  const routes = [];
  const flows = [];
  let partsHaveFlows = false;
  const seen = new Set();
  const flowNames = new Set();
  for (const f of list(qaParts)) {
    const part = read(f);
    if (part.flows) partsHaveFlows = true;
    for (const fl of part.flows ?? []) {
      if (flowNames.has(fl.name)) errors.push(`${rel(f)}: flow "${fl.name}" listed twice`);
      flowNames.add(fl.name);
      flows.push(fl);
    }
  }
  for (const f of list(qaParts))
    for (const r of read(f).routes ?? []) {
      const key = `${r.path}|${r.role ?? ''}`;
      if (seen.has(key)) errors.push(`${rel(f)}: route ${key} listed twice`);
      seen.add(key);
      routes.push(r);
    }
  qa.routes = routes;
  // Flows written straight into qa.config.json (no part has a "flows" key) are kept.
  if (partsHaveFlows) qa.flows = flows;
  fs.writeFileSync(qaFile, JSON.stringify(qa, null, 2) + '\n');
  summary.push(`${routes.length} QA routes · ${(qa.flows ?? []).length} flows`);
}

// Pixel-diff frame map.
const frameParts = path.join(ROOT, 'design-ref/frames-parts');
if (fs.existsSync(frameParts)) {
  const frames = [];
  for (const f of list(frameParts)) frames.push(...read(f));
  fs.writeFileSync(path.join(ROOT, 'design-ref/frames.json'), JSON.stringify(frames, null, 1) + '\n');
  summary.push(`${frames.length} pixel frames`);
}

// Coverage map.
const covParts = path.join(ROOT, 'design-ref/coverage-parts');
if (fs.existsSync(covParts)) {
  const cov = {};
  for (const f of list(covParts))
    for (const [k, v] of Object.entries(read(f))) {
      if (cov[k] !== undefined && cov[k] !== v) errors.push(`${rel(f)}: ${k} covered twice differently`);
      cov[k] = v;
    }
  fs.writeFileSync(path.join(ROOT, 'design-ref/coverage.json'), JSON.stringify(cov, null, 1) + '\n');
  summary.push(`${Object.keys(cov).length} coverage entries`);
}

// App name: project.config.json is the source; index.html <title> and public/config.json follow it
// (run 3 shipped a tab titled "App"). Runs for single-builder apps too.
{
  const cfgFile = path.join(ROOT, 'project.config.json');
  const name = fs.existsSync(cfgFile) ? read(cfgFile).app?.name?.trim() : '';
  if (name) {
    const esc = name.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const html = path.join(ROOT, 'index.html');
    const src = fs.readFileSync(html, 'utf8');
    const next = src.replace(/<title>[^<]*<\/title>/, `<title>${esc}</title>`);
    if (next !== src) fs.writeFileSync(html, next);
    const rc = path.join(ROOT, 'public/config.json');
    if (fs.existsSync(rc)) {
      const conf = read(rc);
      if (conf.appName !== name) fs.writeFileSync(rc, JSON.stringify({ ...conf, appName: name }) + '\n');
    }
    summary.push(`title "${name}"`);
  }
}

console.log(`parts: ${summary.join(' · ') || 'no parts folders (single builder)'}`);
if (errors.length) {
  console.error(errors.map((e) => `✗ ${e}`).join('\n'));
  process.exit(1);
}
