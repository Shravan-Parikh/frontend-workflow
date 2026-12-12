#!/usr/bin/env node
/**
 * Figma pull — turns the Figma links in project.config.json into files in design-ref/, so every
 * value is measured, not guessed, and nothing depends on re-reading Figma later:
 *
 *   design-ref/inventory.json        every frame: id, page, name, size, viewport class, png, spec
 *   design-ref/frames/<slug>.json    compact spec tree per frame: layout, spacing, sizes, colours,
 *                                    type, radius, shadows, text content, component names, links
 *   design-ref/png/<slug>.png        2x export of each frame (for pixel diff and for looking at)
 *   design-ref/tokens-observed.json  every colour / font / size / radius / gap / shadow used, with counts
 *   design-ref/flows.json            prototype links: which element goes to which frame
 *   design-ref/assets/               images used in fills + nodes the designer marked for export
 *
 * Needs a Figma personal access token (Figma → Settings → Security → Personal access tokens,
 * scope "File content: read"). The developer puts it in .env.local as FIGMA_TOKEN=... themselves.
 * It is never pasted into the chat and never committed (.env.local is git-ignored).
 *
 * Usage:
 *   node kit/figma/figma-pull.mjs                      all links in project.config.json
 *   node kit/figma/figma-pull.mjs <figma-url> [...]    specific links
 *   node kit/figma/figma-pull.mjs --no-png             skip image exports (faster)
 *   node kit/figma/figma-pull.mjs --selftest           check the spec extraction offline
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const REF = path.join(ROOT, 'design-ref');
const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);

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
async function api(p, attempt = 0) {
  const res = await fetch(`https://api.figma.com/v1${p}`, { headers: { 'X-Figma-Token': TOKEN } });
  if (res.status === 429 && attempt < 5) {
    const wait = Number(res.headers.get('retry-after') ?? 10) * 1000;
    console.log(`  rate limited, waiting ${wait / 1000}s`);
    await new Promise((r) => setTimeout(r, wait));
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

async function download(url, file) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`download ${res.status}`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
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

/** Every frame under the given nodes, descending through sections (nested too). */
async function framesUnder(fileKey, roots) {
  const out = [];
  let queue = roots;
  while (queue.length) {
    const next = [];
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
          for (const c of n.children ?? [])
            next.push({ id: c.id, page: t.page, section, type: c.type, name: c.name, w: round(c.absoluteBoundingBox?.width ?? 0), h: round(c.absoluteBoundingBox?.height ?? 0) });
        } else if (FRAME_TYPES.includes(n.type))
          out.push({ id: n.id, page: t.page, section: t.section ?? null, name: n.name, type: n.type, w: round(n.absoluteBoundingBox?.width ?? 0), h: round(n.absoluteBoundingBox?.height ?? 0) });
      }
    }
    queue = next;
  }
  return out;
}

/**
 * Scope. A link with a node-id is a pointer INTO the design, not the scope of the job: by default the
 * whole page holding that node is pulled (every section, every frame), and the whole file is indexed
 * so intake can see every other page. Narrower or wider only on purpose:
 *   --scope link   only the linked node(s)          --scope file   every page of the file
 *   --page "<name>" (repeatable) add a page         --index-only   write file-index.json, pull nothing
 */
async function pull(links) {
  fs.mkdirSync(path.join(REF, 'frames'), { recursive: true });
  const scope = argVal('--scope') ?? 'page';
  const extraPages = argv.flatMap((a, i) => (argv[i - 1] === '--page' ? [a] : []));
  const refresh = has('--refresh');
  const inventory = fs.existsSync(path.join(REF, 'inventory.json'))
    ? JSON.parse(fs.readFileSync(path.join(REF, 'inventory.json'), 'utf8'))
    : { frames: [] };
  const byId = new Map(inventory.frames.map((f) => [`${f.fileKey}:${f.id}`, f]));
  const usedSlugs = new Set(inventory.frames.map((f) => f.slug));
  const fileIndex = { indexedAt: new Date().toISOString(), files: [] };

  for (const link of links) {
    const { fileKey, nodeId } = parseFigmaUrl(link);
    console.log(`\n▸ ${fileKey}${nodeId ? ` node ${nodeId}` : ''} (scope: ${scope})`);
    const meta = await api(`/files/${fileKey}?depth=2`);
    const pages = meta.document.children;
    console.log(`  file "${meta.name}", ${pages.length} page(s): ${pages.map((p) => p.name).join(' · ')}`);

    // 1. Index the whole file: every page, every section, every frame (names and sizes only).
    const all = await framesUnder(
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
    for (const p of fileIndex.files.at(-1).pages)
      console.log(`  ${p.name === pageOfNode ? '★' : ' '} ${p.name}: ${p.frames} frame(s), ${p.sections.length} section(s)`);
    if (has('--index-only')) continue;

    // 2. What to pull.
    let targets;
    if (scope === 'file') targets = all;
    else if (scope === 'link' && nodeId) {
      const n = (await api(`/files/${fileKey}/nodes?ids=${encodeURIComponent(nodeId)}&depth=1`)).nodes[nodeId]?.document;
      if (!n) throw new Error(`Node ${nodeId} not found in ${fileKey}`);
      targets = FRAME_TYPES.includes(n.type)
        ? all.filter((f) => f.id === nodeId).concat(all.some((f) => f.id === nodeId) ? [] : [{ id: nodeId, page: pageOfNode, name: n.name }])
        : await framesUnder(fileKey, [{ id: nodeId, page: pageOfNode }]);
    } else {
      const wanted = new Set([...(pageOfNode ? [pageOfNode] : pages.map((p) => p.name)), ...extraPages]);
      targets = all.filter((f) => wanted.has(f.page));
    }
    const todo = targets.filter((t) => {
      const ex = byId.get(`${fileKey}:${t.id}`);
      return refresh || !ex || !fs.existsSync(path.join(REF, ex.spec));
    });
    console.log(`  ${targets.length} frame(s) in scope, ${targets.length - todo.length} already pulled, ${todo.length} to pull`);

    // 3. Full trees, in batches, with geometry (3 batches at a time).
    const fresh = [];
    const batches = [];
    for (let i = 0; i < todo.length; i += 8) batches.push(todo.slice(i, i + 8));
    let done = 0;
    const runBatch = async (batch) => {
      const res = await api(`/files/${fileKey}/nodes?ids=${encodeURIComponent(batch.map((b) => b.id).join(','))}`);
      for (const t of batch) {
        const entry = res.nodes[t.id];
        const n = entry?.document;
        if (!n) continue;
        const ctx = newCtx(entry.components ?? {});
        ctx.frameName = n.name;
        const spec = specOf(n, n.absoluteBoundingBox, ctx);
        let s = slug(`${t.page ? `${t.page}-` : ''}${n.name}`);
        const existing = byId.get(`${fileKey}:${n.id}`);
        if (existing) s = existing.slug;
        else {
          let k = 2;
          const base = s;
          while (usedSlugs.has(s)) s = `${base}-${k++}`;
          usedSlugs.add(s);
        }
        fs.writeFileSync(
          path.join(REF, 'frames', `${s}.json`),
          JSON.stringify(
            {
              frame: n.name,
              id: n.id,
              fileKey,
              page: t.page,
              section: t.section ?? null,
              spec,
              _counts: ctx.counts,
              _texts: ctx.texts,
              _flows: ctx.flows,
            },
            null,
            1,
          ),
        );
        const w = round(n.absoluteBoundingBox?.width ?? 0);
        const h = round(n.absoluteBoundingBox?.height ?? 0);
        const row = {
          slug: s,
          id: n.id,
          fileKey,
          page: t.page,
          section: t.section ?? null,
          name: n.name,
          type: n.type,
          w,
          h,
          viewport: viewportClass(w),
          png: `${s}.png`,
          spec: `frames/${s}.json`,
          exports: ctx.exports,
          images: [...ctx.images],
        };
        byId.set(`${fileKey}:${n.id}`, row);
        fresh.push(row);
      }
      done += batch.length;
      process.stdout.write(`  specs ${done}/${todo.length}\n`);
    };
    for (let i = 0; i < batches.length; i += 3) {
      await Promise.all(batches.slice(i, i + 3).map(runBatch));
      // Save as we go, so a stopped pull resumes where it was.
      if (i % 30 === 0) {
        inventory.frames = [...byId.values()];
        fs.writeFileSync(path.join(REF, 'inventory.json'), JSON.stringify(inventory, null, 1));
      }
    }

    // 4. PNGs (also for frames pulled earlier whose PNG is missing), image fills, marked exports.
    if (!has('--no-png')) {
      fs.mkdirSync(path.join(REF, 'png'), { recursive: true });
      const inScope = new Set(targets.map((t) => t.id));
      const needPng = [...byId.values()].filter(
        (f) => f.fileKey === fileKey && inScope.has(f.id) && (refresh || !fs.existsSync(path.join(REF, 'png', f.png))),
      );
      for (let i = 0; i < needPng.length; i += 20) {
        const batch = needPng.slice(i, i + 20);
        const res = await api(
          `/images/${fileKey}?ids=${encodeURIComponent(batch.map((b) => b.id).join(','))}&format=png&scale=2`,
        ).catch((e) => (console.log(`  ! png batch: ${e.message}`), {}));
        await Promise.all(
          batch.map((b) =>
            res.images?.[b.id]
              ? download(res.images[b.id], path.join(REF, 'png', b.png)).catch((e) =>
                  console.log(`  ! png ${b.name}: ${e.message}`),
                )
              : null,
          ),
        );
        process.stdout.write(`  png ${Math.min(i + 20, needPng.length)}/${needPng.length}\n`);
      }
      const refs = new Set(fresh.flatMap((f) => f.images));
      if (refs.size) {
        const fills = await api(`/files/${fileKey}/images`);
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
          );
          for (const b of batch)
            if (res.images?.[b.id])
              await download(res.images[b.id], path.join(REF, 'assets', `${slug(b.name)}.${fmt}`)).catch(
                () => {},
              );
        }
      }
      if (refs.size || exports.length)
        console.log(`  ${refs.size} image fill(s), ${exports.length} marked export(s) → design-ref/assets/`);
    }
  }

  fs.writeFileSync(path.join(REF, 'file-index.json'), JSON.stringify(fileIndex, null, 1));
  if (has('--index-only')) {
    console.log('\nWrote design-ref/file-index.json (every page / section / frame). Nothing pulled (--index-only).');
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
  console.log(
    `\n${inventory.frames.length} frames in design-ref/inventory.json · ${flows.length} prototype links · tokens in design-ref/tokens-observed.json`,
  );
  if (placeholders.length)
    console.log(
      `! Figma sample text found (ask the designer for real copy): ${placeholders.slice(0, 5).join(' | ')}`,
    );
}

function selfTest() {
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
  let ok = true;
  for (const [name, pass] of checks) {
    ok &&= pass;
    console.log(`${pass ? '✓' : '✗'} ${name}`);
  }
  process.exit(ok ? 0 : 1);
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
}

main().catch((e) => {
  console.error(`✗ ${e.message}`);
  process.exit(1);
});
