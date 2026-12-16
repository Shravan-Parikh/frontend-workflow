#!/usr/bin/env node
/**
 * Figma pull — turns the Figma links in project.config.json into files in design-ref/, so every
 * value is measured, not guessed, and nothing depends on re-reading Figma later:
 *
 *   design-ref/file-index.json       every page / section / frame of the file (written first, cached)
 *   design-ref/inventory.json        every frame in scope (listed up front, before any spec is pulled):
 *                                    slug, id, page, section, name, path, size, viewport class, png,
 *                                    spec, pulled. Match copies by section + name (+ id), not by slug:
 *                                    slugs are cut at 60 chars and get -2/-3 suffixes.
 *   design-ref/frames/<slug>.json    compact spec tree per frame: layout, spacing, sizes, colours,
 *                                    type, radius, shadows, text content, component names, links
 *   design-ref/png/<slug>.png        2x export of each frame (for pixel diff and for looking at)
 *   design-ref/tokens-observed.json  every colour / font / size / radius / gap / shadow used, with counts
 *   design-ref/flows.json            prototype links: which element goes to which frame
 *   design-ref/assets/               images used in fills + nodes the designer marked for export
 *   design-ref/figma-pull.log        this run's progress (appended; qa-report/ is the gate's)
 *
 * Needs a Figma personal access token (Figma → Settings → Security → Personal access tokens,
 * scope "File content: read"). The developer puts it in .env.local as FIGMA_TOKEN=... themselves.
 * It is never pasted into the chat and never committed (.env.local is git-ignored).
 *
 * Usage:
 *   node kit/figma/figma-pull.mjs                      all links in project.config.json
 *   node kit/figma/figma-pull.mjs <figma-url> [...]    specific links
 *   node kit/figma/figma-pull.mjs --no-png             skip image exports (faster)
 *   node kit/figma/figma-pull.mjs --refresh            re-index and re-pull everything
 *   node kit/figma/figma-pull.mjs --selftest           offline: spec extraction + a whole pull against
 *                                                      a fake Figma API (429s, network errors, a lost PNG)
 * Resumable: the file index is cached in file-index.json, frames already pulled are skipped.
 * Rate limits (HTTP 429) and network errors back off exponentially (cap 120 s, 14 tries).
 * Exit 3 when some specs or PNGs are still missing at the end (run it again: it fetches only those).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let REF = path.join(ROOT, 'design-ref');
const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);

/** Progress goes to the console and to design-ref/figma-pull.log (the gate never touches design-ref/). */
let logFile = null;
function log(...parts) {
  const line = parts.join(' ');
  console.log(line);
  if (logFile) fs.appendFileSync(logFile, `${line}\n`);
}
// Waits scale down in the offline self-test.
let WAIT_SCALE = 1;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms * WAIT_SCALE));

// ------------------------------------------------------------ utilities ---

const slug = (s) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60) || 'frame';
const round = (n) => (typeof n === 'number' ? Math.round(n * 10) / 10 : n);
const hex = ({ r, g, b }, a = 1) => {
  const h = (v) =>
    Math.round(v * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}${a < 0.999 ? h(a) : ''}`;
};

function readToken() {
  if (process.env.FIGMA_TOKEN) return process.env.FIGMA_TOKEN.trim();
  for (const f of ['.env.local', '.env']) {
    const p = path.join(ROOT, f);
    if (!fs.existsSync(p)) continue;
    const m = fs.readFileSync(p, 'utf8').match(/^FIGMA_TOKEN\s*=\s*"?([^"\n]+)"?/m);
    if (m) return m[1].trim();
  }
  return null;
}

export function parseFigmaUrl(url) {
  const u = new URL(url);
  const m = u.pathname.match(/\/(?:file|design|proto|board)\/([A-Za-z0-9]+)/);
  if (!m) throw new Error(`Not a Figma file link: ${url}`);
  const node = u.searchParams.get('node-id') ?? u.searchParams.get('starting-point-node-id');
  return { fileKey: m[1], nodeId: node ? decodeURIComponent(node).replace('-', ':') : null, url };
}

let TOKEN = null;
const MAX_TRIES = 14;
/** Exponential backoff: 5 s, 10 s, 20 s … capped at 120 s, never shorter than Retry-After. */
export const backoff = (attempt, retryAfter) => Math.min(120, Math.max(Number(retryAfter) || 0, 5 * 2 ** Math.min(attempt, 5))) * 1000;

async function api(p, attempt = 0) {
  let res;
  try {
    res = await fetch(`https://api.figma.com/v1${p}`, { headers: { 'X-Figma-Token': TOKEN } });
  } catch (err) {
    // "fetch failed" (network blip, DNS, reset): retry like a rate limit.
    if (attempt + 1 >= MAX_TRIES) throw new Error(`network error after ${MAX_TRIES} tries for ${p.slice(0, 80)}: ${err.message}`);
    const wait = backoff(attempt);
    log(`  network error (${err.message}), retrying in ${wait / 1000}s (try ${attempt + 2}/${MAX_TRIES})`);
    await sleep(wait);
    return api(p, attempt + 1);
  }
  if ((res.status === 429 || res.status >= 500) && attempt + 1 < MAX_TRIES) {
    // A token shared by parallel runs keeps hitting the limit with short waits.
    const wait = backoff(attempt, res.headers.get('retry-after'));
    log(`  ${res.status === 429 ? 'rate limited' : `Figma ${res.status}`}, waiting ${wait / 1000}s (try ${attempt + 2}/${MAX_TRIES})`);
    await sleep(wait);
    return api(p, attempt + 1);
  }
  if (res.status === 403)
    throw new Error(
      'Figma said 403: the token is missing the "File content: read" scope, or this account cannot open the file.',
    );
  if (res.status === 404)
    throw new Error(
      `Figma said 404 for ${p}: check the link (and that the file is shared with the token's account).`,
    );
  if (!res.ok) throw new Error(`Figma API ${res.status} for ${p}: ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

/** Image download (S3 URLs from the images endpoint), with a few retries for network blips. */
async function download(url, file, tries = 4) {
  for (let i = 0; ; i++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`download ${res.status}`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
      return;
    } catch (err) {
      if (i + 1 >= tries) throw err;
      await sleep(2000 * (i + 1));
    }
  }
}

// ------------------------------------------------------ spec extraction ---

/**
 * A compact, readable spec of one node tree. Keeps what a developer needs to build it exactly
 * (layout, spacing, size, colour, type, radius, shadow, text, component, prototype link) and drops
 * the rest, so a whole screen fits in a few KB of context.
 */
export function specOf(node, frameBox, ctx, depth = 0) {
  if (node.visible === false) return null;
  const box = node.absoluteBoundingBox;
  const s = { name: node.name, type: node.type };
  if (box && frameBox)
    Object.assign(s, {
      x: round(box.x - frameBox.x),
      y: round(box.y - frameBox.y),
      w: round(box.width),
      h: round(box.height),
    });
  if (node.type === 'INSTANCE' && node.componentId)
    s.component = ctx.components[node.componentId]?.name ?? node.componentId;
  if (node.componentProperties)
    s.props = Object.fromEntries(
      Object.entries(node.componentProperties).map(([k, v]) => [k.split('#')[0], v.value]),
    );

  if (node.layoutMode && node.layoutMode !== 'NONE') {
    s.layout = {
      dir: node.layoutMode === 'HORIZONTAL' ? 'row' : 'column',
      gap: round(node.itemSpacing ?? 0),
      pad: [node.paddingTop, node.paddingRight, node.paddingBottom, node.paddingLeft]
        .map((v) => round(v ?? 0))
        .join(' '),
      main: node.primaryAxisAlignItems,
      cross: node.counterAxisAlignItems,
      ...(node.layoutWrap === 'WRAP' ? { wrap: true, rowGap: round(node.counterAxisSpacing ?? 0) } : {}),
    };
    ctx.count('gap', round(node.itemSpacing ?? 0));
    for (const v of [node.paddingTop, node.paddingRight, node.paddingBottom, node.paddingLeft])
      if (v) ctx.count('padding', round(v));
  }
  if (node.layoutSizingHorizontal || node.layoutSizingVertical)
    s.sizing = `${(node.layoutSizingHorizontal ?? '').toLowerCase()}/${(node.layoutSizingVertical ?? '').toLowerCase()}`;
  if (node.minWidth || node.maxWidth) s.minMaxW = [node.minWidth ?? null, node.maxWidth ?? null];
  if (node.clipsContent) s.clips = true;
  if (node.overflowDirection && node.overflowDirection !== 'NONE')
    s.scroll = node.overflowDirection.toLowerCase();

  const fills = (node.fills ?? []).filter((f) => f.visible !== false);
  if (fills.length) {
    s.fill = fills.map((f) => {
      if (f.type === 'SOLID') {
        const c = hex(f.color, (f.opacity ?? 1) * (f.color.a ?? 1));
        ctx.count(node.type === 'TEXT' ? 'textColor' : 'fill', c);
        return c;
      }
      if (f.type === 'IMAGE') {
        ctx.images.add(f.imageRef);
        return `image:${f.imageRef}`;
      }
      if (f.type?.startsWith('GRADIENT'))
        return `${f.type.toLowerCase()}(${(f.gradientStops ?? []).map((g) => `${hex(g.color, g.color.a)} ${Math.round(g.position * 100)}%`).join(', ')})`;
      return f.type.toLowerCase();
    });
    if (s.fill.length === 1) s.fill = s.fill[0];
  }
  const strokes = (node.strokes ?? []).filter((f) => f.visible !== false && f.type === 'SOLID');
  if (strokes.length && node.strokeWeight) {
    const sides = node.individualStrokeWeights;
    s.border = `${sides ? `${sides.top} ${sides.right} ${sides.bottom} ${sides.left}` : node.strokeWeight}px ${hex(strokes[0].color, (strokes[0].opacity ?? 1) * (strokes[0].color.a ?? 1))}${node.strokeAlign && node.strokeAlign !== 'INSIDE' ? ` ${node.strokeAlign.toLowerCase()}` : ''}`;
    ctx.count('border', s.border);
  }
  if (node.cornerRadius) {
    s.radius = round(node.cornerRadius);
    ctx.count('radius', s.radius);
  } else if (node.rectangleCornerRadii?.some(Boolean)) {
    s.radius = node.rectangleCornerRadii.map(round).join(' ');
    ctx.count('radius', s.radius);
  }
  if (node.opacity !== undefined && node.opacity < 0.999) s.opacity = round(node.opacity);
  const effects = (node.effects ?? []).filter((e) => e.visible !== false);
  if (effects.length) {
    s.effects = effects.map((e) =>
      e.type.includes('SHADOW')
        ? `${e.type === 'INNER_SHADOW' ? 'inset ' : ''}${round(e.offset?.x ?? 0)} ${round(e.offset?.y ?? 0)} ${round(e.radius ?? 0)} ${round(e.spread ?? 0)} ${hex(e.color, e.color.a)}`
        : `${e.type.toLowerCase()} ${round(e.radius)}`,
    );
    for (const e of s.effects) ctx.count('shadow', e);
  }

  if (node.type === 'TEXT') {
    const st = node.style ?? {};
    s.text = node.characters;
    s.font = `${st.fontFamily} ${st.fontWeight} ${round(st.fontSize)}/${st.lineHeightPx ? round(st.lineHeightPx) : 'auto'}`;
    if (st.letterSpacing) s.letterSpacing = round(st.letterSpacing);
    if (st.textCase && st.textCase !== 'ORIGINAL') s.textCase = st.textCase.toLowerCase();
    if (st.textAlignHorizontal && st.textAlignHorizontal !== 'LEFT')
      s.align = st.textAlignHorizontal.toLowerCase();
    if (st.textAutoResize) s.autoResize = st.textAutoResize.toLowerCase();
    if (node.style?.textTruncation === 'ENDING') s.truncate = node.style.maxLines ?? 1;
    ctx.count('font', s.font);
    ctx.count('fontFamily', st.fontFamily);
    ctx.texts.push(node.characters);
    if (node.characterStyleOverrides?.some(Boolean)) s.mixedStyles = true;
  }
  if (node.exportSettings?.length) {
    s.export = node.exportSettings.map((e) => e.format.toLowerCase()).join(',');
    ctx.exports.push({ id: node.id, name: node.name, format: node.exportSettings[0].format.toLowerCase() });
  }
  if (node.transitionNodeID || node.interactions?.length) {
    const dest =
      node.transitionNodeID ??
      node.interactions?.flatMap((i) => i.actions ?? []).find((a) => a?.destinationId)?.destinationId;
    const trigger = node.interactions?.[0]?.trigger?.type?.toLowerCase();
    const navigation = node.interactions
      ?.flatMap((i) => i.actions ?? [])
      .find((a) => a?.navigation)
      ?.navigation?.toLowerCase();
    if (dest) {
      s.goesTo = dest;
      ctx.flows.push({
        from: ctx.frameName,
        element: node.name,
        text: node.characters,
        to: dest,
        trigger,
        navigation,
      });
    }
  }
  // Icons and vectors: name + size is all a developer needs (the icon comes from lucide or an export).
  const leafy = ['VECTOR', 'BOOLEAN_OPERATION', 'STAR', 'LINE', 'ELLIPSE', 'POLYGON', 'REGULAR_POLYGON'];
  if (node.children?.length && !leafy.includes(node.type)) {
    const isIcon =
      (node.type === 'INSTANCE' ||
        node.type === 'COMPONENT' ||
        node.type === 'FRAME' ||
        node.type === 'GROUP') &&
      box &&
      box.width <= 48 &&
      box.height <= 48 &&
      node.children.every((c) => leafy.includes(c.type) || c.type === 'GROUP' || c.type === 'VECTOR');
    if (isIcon) s.icon = true;
    else if (depth < 14) {
      const kids = node.children.map((c) => specOf(c, frameBox, ctx, depth + 1)).filter(Boolean);
      if (kids.length) s.children = kids;
    } else s.truncated = `${node.children.length} children not expanded (too deep)`;
  }
  return s;
}

function newCtx(components) {
  const counts = {};
  return {
    components,
    counts,
    images: new Set(),
    exports: [],
    flows: [],
    texts: [],
    frameName: '',
    count(kind, value) {
      if (value === undefined || value === null || value === '') return;
      counts[kind] ??= {};
      counts[kind][value] = (counts[kind][value] ?? 0) + 1;
    },
  };
}

const viewportClass = (w) => (w <= 480 ? 'mobile' : w <= 900 ? 'tablet' : w <= 1366 ? 'laptop' : 'desktop');

// --------------------------------------------------------------- main ---

const FRAME_TYPES = ['FRAME', 'COMPONENT', 'COMPONENT_SET', 'INSTANCE', 'GROUP'];
const argVal = (f) => {
  const i = argv.indexOf(f);
  return i >= 0 ? argv[i + 1] : undefined;
};

/** Every frame under the given nodes, descending through sections (nested too). Prints progress. */
async function framesUnder(fileKey, roots, label = 'indexing') {
  const out = [];
  let queue = roots;
  let level = 0;
  let visited = 0;
  while (queue.length) {
    const next = [];
    level++;
    for (let i = 0; i < queue.length; i += 40) {
      const chunk = queue.slice(i, i + 40);
      const res = await api(
        `/files/${fileKey}/nodes?ids=${encodeURIComponent(chunk.map((t) => t.id).join(','))}&depth=1`,
      );
      for (const t of chunk) {
        const n = res.nodes[t.id]?.document;
        if (!n) continue;
        if (n.type === 'CANVAS' || n.type === 'SECTION') {
          const section = n.type === 'SECTION' ? [t.section, n.name].filter(Boolean).join(' / ') : t.section;
          // A child's type, name and size are already here: only sections need another fetch. (RM-PM
          // run 5: fetching every frame again at depth=1 made the index alone take ~20 min.)
          for (const c of n.children ?? []) {
            const row = { id: c.id, page: t.page, section, type: c.type, name: c.name, w: round(c.absoluteBoundingBox?.width ?? 0), h: round(c.absoluteBoundingBox?.height ?? 0) };
            if (FRAME_TYPES.includes(c.type)) out.push(row);
            else if (c.type === 'SECTION') next.push(row);
          }
        } else if (FRAME_TYPES.includes(n.type))
          out.push({ id: n.id, page: t.page, section: t.section ?? null, name: n.name, type: n.type, w: round(n.absoluteBoundingBox?.width ?? 0), h: round(n.absoluteBoundingBox?.height ?? 0) });
      }
      visited += chunk.length;
      log(`  ${label}: level ${level}, ${Math.min(i + 40, queue.length)}/${queue.length} node(s) · ${visited} visited · ${out.length} frame(s) found`);
    }
    queue = next;
  }
  return out;
}

const framePath = (f) => [f.page, f.section, f.name].filter(Boolean).join(' / ');

/**
 * Scope. A link with a node-id is a pointer INTO the design, not the scope of the job: by default the
 * whole page holding that node is pulled (every section, every frame), and the whole file is indexed
 * so intake can see every other page. Narrower or wider only on purpose:
 *   --scope link   only the linked node(s)          --scope file   every page of the file
 *   --page "<name>" (repeatable) add a page         --index-only   write file-index.json, pull nothing
 *   --first "<regex>" (repeatable) pull matching sections/frames first (default order: current
 *   design, then the rest, then old versions / WIP / light copies)
 */
async function pull(links) {
  fs.mkdirSync(path.join(REF, 'frames'), { recursive: true });
  logFile = path.join(REF, 'figma-pull.log');
  fs.appendFileSync(logFile, `\n=== figma-pull ${new Date().toISOString()} ${argv.filter((a) => !a.startsWith('http')).join(' ')}\n`);
  const scope = argVal('--scope') ?? 'page';
  const extraPages = argv.flatMap((a, i) => (argv[i - 1] === '--page' ? [a] : []));
  const refresh = has('--refresh');
  const inventoryFile = path.join(REF, 'inventory.json');
  const inventory = fs.existsSync(inventoryFile) ? JSON.parse(fs.readFileSync(inventoryFile, 'utf8')) : { frames: [] };
  const byId = new Map(inventory.frames.map((f) => [`${f.fileKey}:${f.id}`, f]));
  const usedSlugs = new Set(inventory.frames.map((f) => f.slug));
  const saveInventory = () => {
    inventory.frames = [...byId.values()];
    fs.writeFileSync(inventoryFile, JSON.stringify(inventory, null, 1));
  };
  const indexFile = path.join(REF, 'file-index.json');
  const previousIndex = fs.existsSync(indexFile) ? JSON.parse(fs.readFileSync(indexFile, 'utf8')) : { files: [] };
  const fileIndex = { indexedAt: new Date().toISOString(), files: [] };
  // Other files indexed earlier (not in this run's links) stay in the index.
  const writeIndex = () => {
    const keys = new Set(fileIndex.files.map((f) => f.fileKey));
    const kept = (previousIndex.files ?? []).filter((f) => !keys.has(f.fileKey));
    fs.writeFileSync(indexFile, JSON.stringify({ ...fileIndex, files: [...kept, ...fileIndex.files] }, null, 1));
  };
  const missingSpecs = [];
  let missingPngs = [];

  for (const link of links) {
    const { fileKey, nodeId } = parseFigmaUrl(link);
    log(`\n▸ ${fileKey}${nodeId ? ` node ${nodeId}` : ''} (scope: ${scope})`);
    const meta = await api(`/files/${fileKey}?depth=2`);
    const pages = meta.document.children;
    log(`  file "${meta.name}", ${pages.length} page(s): ${pages.map((p) => p.name).join(' · ')}`);

    // 1. Index the whole file: every page, every section, every frame (names and sizes only).
    //    Reused from an earlier run's file-index.json unless --refresh, so a resumed pull doesn't re-index.
    const cached = refresh ? null : (previousIndex.files ?? []).find((f) => f.fileKey === fileKey && f.pages?.every((p) => p.list));
    if (cached) log(`  file index: cached (${cached.indexedAt ?? previousIndex.indexedAt}) — --refresh to re-index`);
    else log(`  indexing ${pages.length} page(s) …`);
    const all = cached
      ? cached.pages.flatMap((p) => p.list.map((f) => ({ ...f, page: p.name })))
      : await framesUnder(
          fileKey,
          pages.map((p) => ({ id: p.id, page: p.name })),
        );
    const pageOfNode = nodeId
      ? (pages.find((p) => p.id === nodeId || p.children?.some((c) => c.id === nodeId))?.name ??
        all.find((f) => f.id === nodeId)?.page)
      : null;
    fileIndex.files.push({
      fileKey,
      name: meta.name,
      indexedAt: cached?.indexedAt ?? new Date().toISOString(),
      linkedNode: nodeId,
      linkedPage: pageOfNode ?? null,
      pages: pages.map((p) => {
        const frames = all.filter((f) => f.page === p.name);
        return {
          name: p.name,
          id: p.id,
          frames: frames.length,
          sections: [...new Set(frames.map((f) => f.section).filter(Boolean))],
          list: frames.map(({ id, section, name, type, w, h }) => ({ id, section, name, type, w, h })),
        };
      }),
    });
    // Written now, before any spec or PNG: intake reads it while the rest is still coming.
    writeIndex();
    for (const p of fileIndex.files.at(-1).pages)
      log(`  ${p.name === pageOfNode ? '★' : ' '} ${p.name}: ${p.frames} frame(s), ${p.sections.length} section(s)`);
    log(`  → design-ref/file-index.json`);
    if (has('--index-only')) continue;

    // 2. What to pull.
    let targets;
    if (scope === 'file') targets = all;
    else if (scope === 'link' && nodeId) {
      const n = (await api(`/files/${fileKey}/nodes?ids=${encodeURIComponent(nodeId)}&depth=1`)).nodes[nodeId]?.document;
      if (!n) throw new Error(`Node ${nodeId} not found in ${fileKey}`);
      targets = FRAME_TYPES.includes(n.type)
        ? all.filter((f) => f.id === nodeId).concat(all.some((f) => f.id === nodeId) ? [] : [{ id: nodeId, page: pageOfNode, name: n.name }])
        : await framesUnder(fileKey, [{ id: nodeId, page: pageOfNode }], 'linked node');
    } else {
      const wanted = new Set([...(pageOfNode ? [pageOfNode] : pages.map((p) => p.name)), ...extraPages]);
      targets = all.filter((f) => wanted.has(f.page));
    }

    // 3. Every targeted frame goes into inventory.json now, before its spec is pulled, so coverage
    //    and intake see the whole scope from the start (run 4: 38 frames were on disk but not listed).
    for (const t of targets) {
      const key = `${fileKey}:${t.id}`;
      const ex = byId.get(key);
      if (ex) {
        Object.assign(ex, { page: t.page, section: t.section ?? null, path: framePath({ ...ex, page: t.page, section: t.section }) });
        continue;
      }
      let s = slug(`${t.page ? `${t.page}-` : ''}${t.name}`);
      const base = s;
      for (let k = 2; usedSlugs.has(s); k++) s = `${base}-${k}`;
      usedSlugs.add(s);
      byId.set(key, {
        slug: s,
        id: t.id,
        fileKey,
        page: t.page,
        section: t.section ?? null,
        name: t.name,
        path: framePath(t),
        type: t.type ?? null,
        w: t.w ?? 0,
        h: t.h ?? 0,
        viewport: viewportClass(t.w ?? 0),
        png: `${s}.png`,
        spec: `frames/${s}.json`,
        pulled: false,
        exports: [],
        images: [],
      });
    }
    saveInventory();
    // Current design first: frames matching --first "<regex>" (repeatable), then the rest, then
    // sections that read like old versions, WIP or archives (DigiScrapyard run 2 lost its first hour
    // to older versions and light twins under the REST rate limit).
    const first = argv.flatMap((a, i) => (a === '--first' && argv[i + 1] ? [new RegExp(argv[i + 1], 'i')] : []));
    const later = /\b(old|older|archive[d]?|wip|deprecated|unused|copy|v\d+|version \d+|light)\b/i;
    const rank = (t) => {
      const label = `${t.section ?? ''} / ${t.name ?? ''}`;
      return first.some((r) => r.test(label)) ? 0 : later.test(label) ? 2 : 1;
    };
    const todo = targets
      .filter((t) => refresh || !fs.existsSync(path.join(REF, byId.get(`${fileKey}:${t.id}`).spec)))
      .map((t, i) => ({ t, i }))
      .sort((a, b) => rank(a.t) - rank(b.t) || a.i - b.i)
      .map(({ t }) => t);
    log(`  ${targets.length} frame(s) in scope (all listed in design-ref/inventory.json), ${targets.length - todo.length} already pulled, ${todo.length} to pull`);

    // 4. Full trees, in batches, with geometry. A batch that still fails after the API's own retries
    //    is retried once more frame by frame; what is left is reported at the end (exit 3).
    const fresh = [];
    const batches = [];
    for (let i = 0; i < todo.length; i += 8) batches.push(todo.slice(i, i + 8));
    let done = 0;
    const pullSpecs = async (batch) => {
      const res = await api(`/files/${fileKey}/nodes?ids=${encodeURIComponent(batch.map((b) => b.id).join(','))}`);
      for (const t of batch) {
        const entry = res.nodes?.[t.id];
        const n = entry?.document;
        if (!n) continue;
        const ctx = newCtx(entry.components ?? {});
        ctx.frameName = n.name;
        const spec = specOf(n, n.absoluteBoundingBox, ctx);
        const row = byId.get(`${fileKey}:${t.id}`);
        const w = round(n.absoluteBoundingBox?.width ?? 0);
        const h = round(n.absoluteBoundingBox?.height ?? 0);
        fs.writeFileSync(
          path.join(REF, row.spec),
          JSON.stringify(
            {
              frame: n.name,
              id: n.id,
              fileKey,
              page: t.page,
              section: t.section ?? null,
              path: row.path,
              spec,
              _counts: ctx.counts,
              _texts: ctx.texts,
              _flows: ctx.flows,
            },
            null,
            1,
          ),
        );
        Object.assign(row, {
          name: n.name,
          path: framePath({ page: t.page, section: t.section, name: n.name }),
          type: n.type,
          w,
          h,
          viewport: viewportClass(w),
          pulled: true,
          exports: ctx.exports,
          images: [...ctx.images],
        });
        fresh.push(row);
      }
    };
    const runBatch = async (batch) => {
      try {
        await pullSpecs(batch);
      } catch (err) {
        log(`  ! spec batch failed (${err.message.slice(0, 120)}), retrying frame by frame`);
        for (const t of batch) await pullSpecs([t]).catch((e) => log(`  ! spec ${framePath(t)}: ${e.message.slice(0, 120)}`));
      }
      done += batch.length;
      log(`  specs ${done}/${todo.length}`);
    };
    const parallel = Math.max(1, Number(process.env.FIGMA_PARALLEL ?? 1));
    for (let i = 0; i < batches.length; i += parallel) {
      await Promise.all(batches.slice(i, i + parallel).map(runBatch));
      // Save as we go, so a stopped pull resumes where it was.
      saveInventory();
    }
    for (const t of targets)
      if (!fs.existsSync(path.join(REF, byId.get(`${fileKey}:${t.id}`).spec))) missingSpecs.push(byId.get(`${fileKey}:${t.id}`));

    // 5. PNGs (also for frames pulled earlier whose PNG is missing), image fills, marked exports.
    //    Each batch is retried; frames still without a PNG get a second pass, then are reported.
    if (!has('--no-png')) {
      fs.mkdirSync(path.join(REF, 'png'), { recursive: true });
      const inScope = new Set(targets.map((t) => t.id));
      const lacking = () =>
        [...byId.values()].filter(
          (f) => f.fileKey === fileKey && inScope.has(f.id) && !fs.existsSync(path.join(REF, 'png', f.png)),
        );
      const firstPass = refresh ? [...byId.values()].filter((f) => f.fileKey === fileKey && inScope.has(f.id)) : lacking();
      for (const [pass, list] of [[1, firstPass], [2, null]]) {
        const needPng = list ?? lacking();
        if (!needPng.length) break;
        if (pass === 2) log(`  ${needPng.length} PNG(s) still missing, second pass`);
        for (let i = 0; i < needPng.length; i += 20) {
          const batch = needPng.slice(i, i + 20);
          const url = `/images/${fileKey}?ids=${encodeURIComponent(batch.map((b) => b.id).join(','))}&format=png&scale=2`;
          let res = null;
          for (let attempt = 1; attempt <= 3 && !res; attempt++) {
            res = await api(url).catch((e) => (log(`  ! png batch (try ${attempt}/3): ${e.message.slice(0, 120)}`), null));
            if (!res && attempt < 3) await sleep(5000 * attempt);
          }
          await Promise.all(
            batch.map((b) =>
              res?.images?.[b.id]
                ? download(res.images[b.id], path.join(REF, 'png', b.png)).catch((e) => log(`  ! png ${b.name}: ${e.message}`))
                : null,
            ),
          );
          log(`  png ${Math.min(i + 20, needPng.length)}/${needPng.length}${pass === 2 ? ' (second pass)' : ''}`);
        }
      }
      missingPngs = missingPngs.concat(lacking());
      const refs = new Set(fresh.flatMap((f) => f.images));
      if (refs.size) {
        const fills = await api(`/files/${fileKey}/images`).catch((e) => (log(`  ! image fills: ${e.message}`), {}));
        for (const ref of refs) {
          const url = fills.meta?.images?.[ref];
          if (url)
            await download(url, path.join(REF, 'assets', `fill-${ref.slice(0, 12)}.png`)).catch(() => {});
        }
      }
      const exports = fresh.flatMap((f) => f.exports);
      for (const fmt of ['svg', 'png', 'jpg', 'pdf']) {
        const list = exports.filter((e) => e.format === fmt);
        for (let i = 0; i < list.length; i += 50) {
          const batch = list.slice(i, i + 50);
          const res = await api(
            `/images/${fileKey}?ids=${encodeURIComponent(batch.map((b) => b.id).join(','))}&format=${fmt}${fmt === 'png' ? '&scale=2' : ''}`,
          ).catch((e) => (log(`  ! ${fmt} exports: ${e.message}`), {}));
          for (const b of batch)
            if (res.images?.[b.id])
              await download(res.images[b.id], path.join(REF, 'assets', `${slug(b.name)}.${fmt}`)).catch(
                () => {},
              );
        }
      }
      if (refs.size || exports.length)
        log(`  ${refs.size} image fill(s), ${exports.length} marked export(s) → design-ref/assets/`);
    }
  }

  writeIndex();
  if (has('--index-only')) {
    log('\nWrote design-ref/file-index.json (every page / section / frame). Nothing pulled (--index-only).');
    return;
  }

  // Totals are rebuilt from every frame file, so a resumed or partial pull still gives complete tokens/flows.
  inventory.frames = [...byId.values()];
  inventory.pulledAt = new Date().toISOString();
  const allFlows = [];
  const allCounts = {};
  const sampleTexts = new Set();
  for (const f of inventory.frames) {
    const p = path.join(REF, f.spec);
    if (!fs.existsSync(p)) continue;
    const j = JSON.parse(fs.readFileSync(p, 'utf8'));
    for (const [kind, vals] of Object.entries(j._counts ?? {})) {
      allCounts[kind] ??= {};
      for (const [v, c] of Object.entries(vals)) allCounts[kind][v] = (allCounts[kind][v] ?? 0) + c;
    }
    for (const t of j._texts ?? []) sampleTexts.add(t);
    allFlows.push(...(j._flows ?? []).map((x) => ({ ...x, fileKey: f.fileKey })));
  }
  const nameOf = (fileKey, id) =>
    byId.get(`${fileKey}:${id}`)?.name ?? `(node ${id}, not in the pulled frames)`;
  const flows = allFlows.map((f) => ({ ...f, to: nameOf(f.fileKey, f.to) }));
  fs.writeFileSync(path.join(REF, 'inventory.json'), JSON.stringify(inventory, null, 1));
  fs.writeFileSync(path.join(REF, 'flows.json'), JSON.stringify(flows, null, 1));
  const sorted = Object.fromEntries(
    Object.entries(allCounts).map(([k, v]) => [
      k,
      Object.fromEntries(Object.entries(v).sort((a, b) => b[1] - a[1])),
    ]),
  );
  const placeholders = [...sampleTexts].filter((t) =>
    /untitled|olivia|lorem|ipsum|john doe|jane doe|@example|phoenix baker|lana steiner|\bxxx+\b|placeholder/i.test(
      t,
    ),
  );
  fs.writeFileSync(
    path.join(REF, 'tokens-observed.json'),
    JSON.stringify({ ...sorted, sampleTextFound: placeholders }, null, 1),
  );
  log(
    `\n${inventory.frames.length} frames in design-ref/inventory.json · ${flows.length} prototype links · tokens in design-ref/tokens-observed.json`,
  );
  if (placeholders.length)
    log(`! Figma sample text found (ask the designer for real copy): ${placeholders.slice(0, 5).join(' | ')}`);
  for (const [what, list] of [['spec', missingSpecs], ['PNG', missingPngs]]) {
    if (!list.length) continue;
    log(`! ${list.length} frame ${what}(s) missing — run the pull again (it fetches only these):`);
    for (const f of list.slice(0, 40)) log(`    ${f.path ?? f.name} (${f.id})`);
    if (list.length > 40) log(`    … ${list.length - 40} more`);
    process.exitCode = 3;
  }
  if (!missingSpecs.length && !missingPngs.length) log('✓ every frame in scope has a spec' + (has('--no-png') ? '' : ' and a PNG'));
  return { missingSpecs, missingPngs };
}

async function selfTest() {
  const frame = {
    id: '1:1',
    name: 'Items',
    type: 'FRAME',
    absoluteBoundingBox: { x: 100, y: 100, width: 1440, height: 900 },
    layoutMode: 'VERTICAL',
    itemSpacing: 24,
    paddingTop: 32,
    paddingRight: 32,
    paddingBottom: 32,
    paddingLeft: 32,
    fills: [{ type: 'SOLID', color: { r: 0.97, g: 0.97, b: 0.98, a: 1 } }],
    children: [
      {
        id: '1:2',
        name: 'Title',
        type: 'TEXT',
        characters: 'Items',
        absoluteBoundingBox: { x: 132, y: 132, width: 80, height: 32 },
        style: { fontFamily: 'Inter', fontWeight: 600, fontSize: 24, lineHeightPx: 32 },
        fills: [{ type: 'SOLID', color: { r: 0.08, g: 0.09, b: 0.11, a: 1 } }],
      },
      {
        id: '1:3',
        name: 'Button',
        type: 'INSTANCE',
        componentId: 'c1',
        cornerRadius: 8,
        absoluteBoundingBox: { x: 1300, y: 132, width: 108, height: 40 },
        transitionNodeID: '9:9',
        effects: [
          {
            type: 'DROP_SHADOW',
            offset: { x: 0, y: 1 },
            radius: 2,
            spread: 0,
            color: { r: 0, g: 0, b: 0, a: 0.05 },
          },
        ],
        children: [],
      },
      {
        id: '1:4',
        name: 'Email',
        type: 'TEXT',
        characters: 'olivia@untitledui.com',
        absoluteBoundingBox: { x: 0, y: 0, width: 1, height: 1 },
        style: { fontFamily: 'Inter', fontWeight: 400, fontSize: 14, lineHeightPx: 20 },
      },
      { id: '1:5', name: 'Hidden', type: 'TEXT', visible: false, characters: 'x' },
    ],
  };
  const ctx = newCtx({ c1: { name: 'Button/Primary' } });
  ctx.frameName = 'Items';
  const s = specOf(frame, frame.absoluteBoundingBox, ctx);
  const checks = [
    ['layout', s.layout?.gap === 24 && s.layout.pad === '32 32 32 32' && s.layout.dir === 'column'],
    ['fill hex', s.fill === '#f7f7fa'],
    ['text font', s.children[0].font === 'Inter 600 24/32'],
    ['relative position', s.children[0].x === 32 && s.children[0].y === 32],
    ['component name', s.children[1].component === 'Button/Primary'],
    ['radius', s.children[1].radius === 8],
    ['shadow', s.children[1].effects?.[0] === '0 1 2 0 #0000000d'],
    ['flow', ctx.flows[0]?.to === '9:9'],
    ['hidden dropped', s.children.length === 3],
    ['url parse', parseFigmaUrl('https://www.figma.com/design/AbC123/App?node-id=12-34').nodeId === '12:34'],
  ];
  checks.push(
    ['backoff doubles from 5 s', backoff(0) === 5000 && backoff(1) === 10000 && backoff(3) === 40000],
    ['backoff capped at 120 s', backoff(13) === 120000 && backoff(0, 999) === 120000],
    ['backoff honours Retry-After', backoff(0, 30) === 30000],
  );
  checks.push(...(await fakePullTest()));
  let ok = true;
  for (const [name, pass] of checks) {
    ok &&= pass;
    console.log(`${pass ? '✓' : '✗'} ${name}`);
  }
  process.exit(ok ? 0 : 1);
}

/**
 * A whole pull against a fake Figma API, offline: one rate limit, one network error, one 500 on an
 * image batch, one PNG that only renders on the second pass and one that never renders. Then a
 * resumed run, which must not re-index or re-pull specs.
 */
async function fakePullTest() {
  const os = await import('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'figma-pull-selftest-'));
  const realFetch = globalThis.fetch;
  const realLog = console.log;
  const box = (x, w, h) => ({ x, y: 0, width: w, height: h });
  const long = 'Shopfloor dispatch confirmation with a very long frame name that goes past sixty chars';
  const frames = {
    '1:1': { id: '1:1', name: 'Home', type: 'FRAME', absoluteBoundingBox: box(0, 390, 844) },
    '1:2': { id: '1:2', name: long, type: 'FRAME', absoluteBoundingBox: box(400, 390, 844) },
    '1:3': { id: '1:3', name: long, type: 'FRAME', absoluteBoundingBox: box(800, 390, 844) },
    '1:9': { id: '1:9', name: 'Home desktop', type: 'FRAME', absoluteBoundingBox: box(0, 1440, 900) },
    '2:1': { id: '2:1', name: 'Old home', type: 'FRAME', absoluteBoundingBox: box(0, 390, 844) },
  };
  const containers = {
    '0:1': { id: '0:1', name: 'App', type: 'CANVAS', children: [{ id: '1:0' }, frames['1:9']] },
    '0:2': { id: '0:2', name: 'Old', type: 'CANVAS', children: [frames['2:1']] },
    '1:0': { id: '1:0', name: 'Mobile', type: 'SECTION', children: [frames['1:1'], frames['1:2'], frames['1:3']] },
  };
  containers['0:1'].children[0] = { id: '1:0', type: 'SECTION', name: 'Mobile' };
  const calls = { meta: 0, index: 0, specs: 0, images: 0 };
  const seen = {};
  const resp = (status, body, headers = {}) => ({
    status,
    ok: status < 400,
    headers: { get: (k) => headers[k.toLowerCase()] ?? null },
    json: async () => body,
    text: async () => JSON.stringify(body),
    arrayBuffer: async () => new Uint8Array([137, 80, 78, 71]).buffer,
  });
  globalThis.fetch = async (url) => {
    const u = new URL(url);
    if (u.host === 'fake.s3') return resp(200, null);
    const ids = (u.searchParams.get('ids') ?? '').split(',').filter(Boolean);
    if (/\/files\/FAKE$/.test(u.pathname)) {
      if (calls.meta++ === 0) return resp(429, {}, { 'retry-after': '1' });
      return resp(200, { name: 'Fake', document: { children: [{ id: '0:1', name: 'App', type: 'CANVAS', children: [{ id: '1:0' }] }, { id: '0:2', name: 'Old', type: 'CANVAS', children: [] }] } });
    }
    if (/\/files\/FAKE\/nodes$/.test(u.pathname) && u.searchParams.get('depth') === '1') {
      calls.index++;
      return resp(200, { nodes: Object.fromEntries(ids.map((id) => [id, { document: containers[id] ?? frames[id] }])) });
    }
    if (/\/files\/FAKE\/nodes$/.test(u.pathname)) {
      if (calls.specs++ === 0) {
        seen.inventoryAtFirstSpec = JSON.parse(fs.readFileSync(path.join(dir, 'inventory.json'), 'utf8')).frames.length;
        seen.indexAtFirstSpec = fs.existsSync(path.join(dir, 'file-index.json'));
        throw new TypeError('fetch failed');
      }
      return resp(200, { nodes: Object.fromEntries(ids.map((id) => [id, { document: frames[id], components: {} }])) });
    }
    if (/\/images\/FAKE$/.test(u.pathname)) {
      if (calls.images++ === 0) return resp(500, {});
      // 1:2 never renders; 1:3 renders only when asked on its own (second pass).
      const images = Object.fromEntries(ids.map((id) => [id, id === '1:2' || (id === '1:3' && ids.length > 2) ? null : `https://fake.s3/${id}.png`]));
      return resp(200, { images });
    }
    return resp(404, {});
  };
  const prevRef = REF;
  const prevExit = process.exitCode;
  REF = dir;
  WAIT_SCALE = 0;
  console.log = () => {};
  const out = [];
  try {
    const link = 'https://www.figma.com/design/FAKE/App?node-id=1-1';
    const r1 = await pull([link]);
    const inv = JSON.parse(fs.readFileSync(path.join(dir, 'inventory.json'), 'utf8')).frames;
    const idx = JSON.parse(fs.readFileSync(path.join(dir, 'file-index.json'), 'utf8'));
    const longRows = inv.filter((f) => f.name === long);
    const before = { ...calls };
    const r2 = await pull([link]);
    out.push(
      ['pull: 429 and network errors retried', calls.meta >= 2 && inv.every((f) => f.pulled)],
      ['pull: file-index.json written before the first spec request', seen.indexAtFirstSpec === true],
      ['pull: inventory lists every targeted frame before specs', seen.inventoryAtFirstSpec === 4],
      ['pull: index covers every page', idx.files[0].pages.length === 2 && idx.files[0].pages[1].frames === 1],
      ['pull: inventory rows carry section + name + id + path', longRows.length === 2 && longRows.every((f) => f.section === 'Mobile' && f.id && f.path === `App / Mobile / ${long}`)],
      ['pull: truncated slugs stay unique', new Set(inv.map((f) => f.slug)).size === inv.length && longRows.some((f) => /-2$/.test(f.slug))],
      ['pull: second PNG pass fetches what the first missed', fs.existsSync(path.join(dir, 'png', inv.find((f) => f.id === '1:3').png))],
      ['pull: PNG that never renders is reported (exit 3)', r1.missingPngs.length === 1 && r1.missingPngs[0].id === '1:2' && process.exitCode === 3],
      ['pull: log is in design-ref/figma-pull.log', /rate limited/.test(fs.readFileSync(path.join(dir, 'figma-pull.log'), 'utf8'))],
      ['resume: index cached, no specs re-pulled', calls.index === before.index && calls.specs === before.specs && r2.missingPngs.length === 1],
    );
  } catch (err) {
    out.push([`pull against fake API threw: ${err.message}`, false]);
  } finally {
    console.log = realLog;
    globalThis.fetch = realFetch;
    REF = prevRef;
    WAIT_SCALE = 1;
    logFile = null;
    process.exitCode = prevExit;
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return out;
}

async function main() {
  if (has('--selftest')) return selfTest();
  TOKEN = readToken();
  if (!TOKEN) {
    console.error(
      'No FIGMA_TOKEN. Ask the developer to add a line FIGMA_TOKEN=<their token> to .env.local (git-ignored), then rerun. Never paste it in chat.',
    );
    process.exit(2);
  }
  let links = argv.filter((a) => a.startsWith('http'));
  if (!links.length) {
    const cfgPath = path.join(ROOT, 'project.config.json');
    if (!fs.existsSync(cfgPath)) throw new Error('project.config.json not found. Run setup.html first.');
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    links = (cfg.design?.figmaLinks ?? []).map((l) => (typeof l === 'string' ? l : l.url)).filter(Boolean);
  }
  if (!links.length) throw new Error('No Figma links given.');
  await pull(links);
  // A pull started in a shell that later died stops silently mid-way (RM-PM run 5 at 432/1502):
  // this line in design-ref/figma-pull.log is how to tell a finished pull from a dead one.
  log(`figma-pull finished ${new Date().toISOString()} (exit code ${process.exitCode ?? 0})`);
}

main().catch((e) => {
  console.error(`✗ ${e.message}`);
  process.exit(1);
});
