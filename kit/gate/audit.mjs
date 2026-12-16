#!/usr/bin/env node
/**
 * UI audit — the part of the QA gate that opens the app in a real browser. DOM checks only,
 * no screenshots, so it is cheap to run and cheap for Claude to read.
 *
 * For every route in qa/qa.config.json it opens the page at every viewport × theme × locale
 * (signed in as the route's role, with mock data) and checks for the bugs QA keeps finding:
 * sideways scroll, stray / double / nested scroll, pages that keep growing, overlapping controls,
 * text cut off or running into neighbours, small tap targets, broken images, untranslated keys,
 * Figma sample text, raw error text, console errors, failed requests, accessibility (axe),
 * layout shift when switching language or theme. Then, per route: every [data-qa-open] trigger is
 * clicked and the dialog/menu it opens is audited too; every [data-qa-form] is submitted empty
 * and with letters in number fields; every mock scenario (empty, error, slow, long text, many
 * rows) must show the right shared state; denied roles must see the access-denied state; and the
 * 404 route must show the not-found state.
 *
 * Usage:
 *   node kit/gate/audit.mjs                     full run
 *   node kit/gate/audit.mjs --only /items       routes whose path contains "/items"
 *   node kit/gate/audit.mjs --viewports mobile,desktop --themes light --locales en
 *   node kit/gate/audit.mjs --no-scenarios --no-axe --no-open     faster partial runs
 *   node kit/gate/audit.mjs --only /items --states   that route plus its coverage states (?state= /
 *                                               ?open= entries in coverage.json) — without --only
 *                                               coverage states always run
 *   node kit/gate/audit.mjs --workers 4         parallel workers (default min(4, cpus/2), or
 *                                               qa.config "auditWorkers"); the report is identical
 *                                               whatever the worker count (fully sorted)
 *   node kit/gate/audit.mjs --recheck           after a full run: re-audit only routes a change since
 *                                               the last run can reach, plus routes that had errors;
 *                                               carry the rest (see recheck.mjs). Falls back to full.
 *   node kit/gate/audit.mjs --routes /a,/b      exactly these route paths (+ their coverage states)
 *   node kit/gate/audit.mjs --selftest          prove every check still fires
 * Coverage states run at the viewport closest to their Figma frame's width (a 390px frame → a phone
 * viewport) and in the theme the frame's section/name says (light/dark), so phone-only states (nav
 * drawer, mobile search) are verified where they exist.
 * Writes: qa-report/audit.json and qa-report/audit.md. Exit 1 when any error-level finding exists.
 */
import AxeBuilder from '@axe-core/playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { chooseWorkers, ensureServer, loadConfig, newContext, OUT_DIR, parseArgs, ROOT, urlFor, writeOut } from './lib.mjs';
import { GLOBAL_STATES, hashFiles, loadBaseline, pathOf, planRecheck, requestToFile, saveBaseline, snapshot } from './recheck.mjs';

const args = parseArgs();

// ------------------------------------------------------- in-page checks ---

/** Runs inside the page. Returns raw findings; severity is decided in node. */
function inspectPage({ fit, isMobile, scope }) {
  const out = [];
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const doc = document.documentElement;
  const root = scope ? (document.querySelector(scope) ?? document.body) : document.body;

  const describe = (el, withText = true) => {
    if (!el || el === document.body) return 'body';
    const parts = [];
    let cur = el;
    for (let i = 0; cur && cur !== document.body && i < 4; i++) {
      let s = cur.tagName.toLowerCase();
      if (cur.id) s += `#${cur.id}`;
      const label =
        cur.getAttribute('aria-label') || cur.getAttribute('data-qa') || cur.getAttribute('data-testid');
      if (label) s += `[${label.slice(0, 30)}]`;
      else if (typeof cur.className === 'string' && cur.className.trim())
        s += '.' + cur.className.trim().split(/\s+/).slice(0, 3).join('.');
      parts.unshift(s);
      cur = cur.parentElement;
    }
    const text = (el.innerText || el.getAttribute?.('aria-label') || '')
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, 50);
    return parts.join(' > ') + (withText && text ? `  "${text}"` : '');
  };

  const visibleRect = (el) => {
    const r = el.getBoundingClientRect();
    let left = r.left,
      top = r.top,
      right = r.right,
      bottom = r.bottom;
    for (let p = el.parentElement; p && p !== document.body && p !== doc; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') {
        const pr = p.getBoundingClientRect();
        if (cs.overflowX !== 'visible') {
          left = Math.max(left, pr.left);
          right = Math.min(right, pr.right);
        }
        if (cs.overflowY !== 'visible') {
          top = Math.max(top, pr.top);
          bottom = Math.min(bottom, pr.bottom);
        }
      }
      if (cs.position === 'fixed') break;
    }
    return { left, top, right, bottom, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
  };

  const visible = (el) => {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return false;
    if (r.width <= 1 && r.height <= 1) return false; // sr-only text is 1px on purpose
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.01;
  };
  const scrollsX = (el) => {
    const o = getComputedStyle(el).overflowX;
    return (o === 'auto' || o === 'scroll') && el.scrollWidth > el.clientWidth + 1;
  };
  const scrollsY = (el) => {
    const o = getComputedStyle(el).overflowY;
    return (o === 'auto' || o === 'scroll') && el.scrollHeight > el.clientHeight + 1;
  };
  const insideXScroller = (el) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement)
      if (scrollsX(p)) return true;
    return false;
  };
  const clipsX = (el) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const o = getComputedStyle(p).overflowX;
      if (o === 'hidden' || o === 'clip') return p;
    }
    return null;
  };

  const all = Array.from(root.querySelectorAll('*'));

  if (!scope) {
    // 1. Sideways scroll of the whole page.
    const overflowX = Math.max(doc.scrollWidth, document.body.scrollWidth) - vw;
    if (overflowX > 1) {
      const culprits = all
        .filter((el) => visible(el) && !insideXScroller(el) && !clipsX(el))
        .filter((el) => el.getBoundingClientRect().right > vw + 1)
        .filter((el) => !Array.from(el.children).some((c) => c.getBoundingClientRect().right > vw + 1))
        .slice(0, 5)
        .map((el) => `${describe(el)} (right edge ${Math.round(el.getBoundingClientRect().right)}px)`);
      out.push({
        check: 'horizontal-scroll',
        detail: `Page is ${overflowX}px wider than the screen`,
        where: culprits,
      });
    }

    // 2. Page-level scroll. The app shell owns scrolling (<main data-scroll-root>), so the document
    //    itself should never scroll inside the shell; fit pages must never scroll at all.
    const overflowY = Math.max(doc.scrollHeight, document.body.scrollHeight) - vh;
    const inShell = !!document.querySelector('[data-scroll-root]');
    if (fit && overflowY > 1) {
      out.push({
        check: 'page-scroll-on-fit-page',
        detail: `Page should fit one screen but scrolls by ${overflowY}px`,
      });
    } else if (inShell && overflowY > 1) {
      out.push({
        check: 'stray-page-scroll',
        detail: `Document scrolls by ${overflowY}px outside the shell's scroll area (h-screen/100vh + padding, or content escaping the shell)`,
      });
    } else if (!inShell && !fit && overflowY > 1 && overflowY <= 48) {
      out.push({
        check: 'stray-page-scroll',
        detail: `Page scrolls by only ${overflowY}px — usually an h-screen + padding/margin bug`,
      });
    }

    // 3. Scroll inside scroll.
    const yScrollers = all.filter((el) => visible(el) && scrollsY(el));
    const pageScrolls = overflowY > 1;
    for (const el of yScrollers) {
      const r = el.getBoundingClientRect();
      if (r.height < 120) continue; // small lists and dropdowns are fine
      const parent = yScrollers.find((p) => p !== el && p.contains(el));
      if (parent) {
        out.push({
          check: 'nested-scroll',
          detail: 'Scroll area inside another scroll area',
          where: [describe(el), `inside ${describe(parent)}`],
        });
      } else if (pageScrolls && r.height >= vh * 0.5) {
        out.push({
          check: 'double-scroll',
          detail: 'Page scrolls AND a large inner area scrolls too',
          where: [describe(el)],
        });
      }
    }
  }

  // 4. Text cut off, or running into a neighbour.
  for (const el of all) {
    if (!visible(el) || el.children.length > 0) continue;
    const text = (el.textContent || '').trim();
    if (text.length < 2) continue;
    const cs = getComputedStyle(el);
    if (cs.textOverflow === 'ellipsis' || cs.webkitLineClamp !== 'none') continue; // intentional truncation
    if (scrollsX(el)) continue;
    if (el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0 && cs.display !== 'inline') {
      const clipped = cs.overflowX === 'hidden' || cs.overflowX === 'clip';
      const range = document.createRange();
      range.selectNodeContents(el);
      const tr = range.getBoundingClientRect();
      const neighbours = [
        ...(el.parentElement?.children ?? []),
        ...(el.parentElement?.parentElement?.children ?? []),
      ].filter((n) => n !== el && n !== el.parentElement && !n.contains(el) && visible(n));
      const hits = neighbours.find((n) => {
        const nr = n.getBoundingClientRect();
        return (
          Math.min(tr.right, nr.right) - Math.max(tr.left, nr.left) > 1 &&
          Math.min(tr.bottom, nr.bottom) - Math.max(tr.top, nr.top) > 1
        );
      });
      if (clipped || hits) {
        out.push({
          check: 'text-overflow',
          detail: clipped
            ? `Text is cut off: ${el.scrollWidth - el.clientWidth}px hidden`
            : `Text runs ${el.scrollWidth - el.clientWidth}px past its box into a neighbour`,
          where: hits ? [describe(el), `runs into ${describe(hits)}`] : [describe(el)],
        });
      }
    }
  }

  // 5. Overlapping controls and small tap targets.
  const controls = all.filter(
    (el) =>
      el.matches(
        'button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=switch], [role=checkbox]',
      ) && visible(el),
  );
  // While a modal dialog is open, everything outside it is inert: only the dialog's controls count.
  const modal = document.querySelector('[role=dialog][data-state=open], [role=alertdialog][data-state=open]');
  const onScreen = controls.filter((el) => {
    if (modal && !modal.contains(el)) return false;
    const v = visibleRect(el);
    return v.width > 2 && v.height > 2;
  });
  const pinned = (el) => {
    for (let p = el; p && p !== document.body; p = p.parentElement) {
      const pos = getComputedStyle(p).position;
      if (pos === 'fixed' || pos === 'sticky') return true;
    }
    return false;
  };
  const topmost = (el) => {
    const r = el.getBoundingClientRect();
    if (r.bottom <= 0 || r.top >= vh || r.right <= 0 || r.left >= vw) return true;
    const hit = document.elementFromPoint(
      Math.min(vw - 1, Math.max(0, r.left + r.width / 2)),
      Math.min(vh - 1, Math.max(0, r.top + r.height / 2)),
    );
    return hit && (el === hit || el.contains(hit) || hit.contains(el));
  };
  for (let i = 0; i < onScreen.length; i++) {
    for (let j = i + 1; j < onScreen.length; j++) {
      const a = onScreen[i],
        b = onScreen[j];
      if (a.contains(b) || b.contains(a)) continue;
      if (pinned(a) !== pinned(b)) continue;
      // Intended: an icon button sitting inside its input (show password, clear, unit picker).
      if (a.closest('[data-adornment]') || b.closest('[data-adornment]')) continue;
      const ra = visibleRect(a),
        rb = visibleRect(b);
      const w = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
      const h = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
      if (w <= 2 || h <= 2) continue;
      const smaller = Math.min(ra.width * ra.height, rb.width * rb.height);
      if ((w * h) / smaller > 0.3)
        out.push({ check: 'overlap', detail: 'Two controls overlap', where: [describe(a), describe(b)] });
    }
    const el = onScreen[i];
    // A control that is covered by something else at its centre can't be tapped.
    // A floating control (FAB) may cover a row at rest; that's fine if the row can scroll clear of it.
    const scrollsClear = (node) => {
      const root = document.querySelector('[data-scroll-root]');
      if (!root) return false;
      const before = root.scrollTop;
      node.scrollIntoView({ block: 'center', behavior: 'instant' });
      const ok = topmost(node);
      root.scrollTop = before;
      return ok;
    };
    if (!topmost(el) && !el.closest('[aria-hidden=true]') && !scrollsClear(el)) {
      const r = el.getBoundingClientRect();
      const cover = document.elementFromPoint(
        Math.min(vw - 1, r.left + r.width / 2),
        Math.min(vh - 1, r.top + r.height / 2),
      );
      const inDialogBackdrop = cover && cover.matches('[data-state=open]') && !cover.contains(el);
      if (cover && !inDialogBackdrop && !scope)
        out.push({
          check: 'covered-control',
          detail: 'A control is covered by another element and cannot be clicked',
          where: [describe(el), `covered by ${describe(cover)}`],
        });
    }
    const vr = visibleRect(el);
    const hitRect = (node) => {
      const b = node.getBoundingClientRect();
      const ps = getComputedStyle(node, '::before');
      if (ps.content === 'none' || ps.position !== 'absolute') return b;
      const pr = { w: parseFloat(ps.width) || 0, h: parseFloat(ps.height) || 0 };
      return { width: Math.max(b.width, pr.w), height: Math.max(b.height, pr.h) };
    };
    let r = hitRect(el);
    const lbl = el.closest('label');
    if (lbl) {
      const lr = hitRect(lbl);
      if (lr.width * lr.height > r.width * r.height) r = lr;
    }
    const box = el.getBoundingClientRect();
    if (vr.width < box.width - 1 || vr.height < box.height - 1) continue;
    if (
      isMobile &&
      (r.width < 40 || r.height < 40) &&
      !el.matches('input[type=checkbox], input[type=radio]') &&
      topmost(el)
    ) {
      const inText = el.tagName === 'A' && getComputedStyle(el).display === 'inline';
      if (!inText)
        out.push({
          check: 'small-tap-target',
          detail: `Tap target ${Math.round(r.width)}×${Math.round(r.height)}px (min 40, aim for 44)`,
          where: [describe(el, false)],
        });
    }
  }

  // 6. Broken images and media that never loaded.
  for (const img of root.querySelectorAll('img')) {
    if (img.complete && img.naturalWidth === 0 && visible(img) && img.getAttribute('src')) {
      out.push({
        check: 'broken-image',
        detail: 'Image failed to load',
        where: [img.getAttribute('src').slice(0, 120)],
      });
    }
  }
  for (const video of root.querySelectorAll('video')) {
    if (visible(video) && video.readyState < 2 && !video.poster) {
      out.push({
        check: 'blank-media',
        detail: 'Video has no frame and no poster yet (shows a black box)',
        where: [describe(video, false)],
      });
    }
  }

  // 7. Text that must never reach a user.
  const text = root.innerText || '';
  const fieldText = Array.from(root.querySelectorAll('input, textarea'))
    .map((i) => `${i.getAttribute('placeholder') ?? ''} ${i.value ?? ''}`)
    .join(' ');
  const rawKey = text.match(/⟦[^⟧]+⟧/);
  if (rawKey) out.push({ check: 'raw-i18n-key', detail: `Untranslated key on screen: ${rawKey[0]}` });
  const sample = (text + ' ' + fieldText).match(
    /untitledui|olivia rhye|olivia@|lorem ipsum|dolor sit amet|john doe|jane doe|@example\.com|phoenix baker|lana steiner/i,
  );
  if (sample) out.push({ check: 'sample-text', detail: `Figma/kit sample text on screen: "${sample[0]}"` });
  const rawError = text.match(
    /Failed to fetch|NetworkError|TypeError|ReferenceError|SyntaxError|Unexpected token|\[object Object\]|\bundefined\b|\bNaN\b|Internal Server Error|at [\w.]+ \(.*:\d+:\d+\)/,
  );
  if (rawError)
    out.push({ check: 'raw-error-text', detail: `Raw technical text on screen: "${rawError[0]}"` });

  // Lists the user navigates (RM-PM run 1, QA #2): every item of a [data-qa=list] is, or holds, a link/button.
  for (const list of root.querySelectorAll('[data-qa=list]')) {
    const items = [...list.children].filter((c) => c.tagName !== 'TEMPLATE' && visible(c)).slice(0, 30);
    for (const item of items) {
      const tappable =
        item.matches('a[href], button, [role=button], [role=link]') ||
        item.querySelector('a[href], button, [role=button], [role=link]') ||
        item.closest('a[href], [role=link]');
      if (!tappable) {
        out.push({
          check: 'item-not-tappable',
          detail: 'A list item cannot be tapped (no link or button opens it)',
          where: [describe(item)],
        });
        break;
      }
    }
  }
  // DigiScrapyard audit (12 Dec): at 1024×768 list tables pushed Qty/UOM/Status into a sideways
  // scroll with no hint. A data table must fit its box at every viewport where it is shown (phones get
  // the dense mobile table / cards). Opt out per table with data-qa-wide="why".
  for (const table of root.querySelectorAll('table')) {
    if (!visible(table) || table.closest('[data-qa-wide]')) continue;
    let box = table.parentElement;
    while (box && box !== document.body && getComputedStyle(box).overflowX === 'visible') box = box.parentElement;
    if (box && box !== document.body && box.scrollWidth > box.clientWidth + 2) {
      out.push({
        check: 'table-clipped',
        detail: `Table needs sideways scrolling (${box.scrollWidth}px in ${box.clientWidth}px): show cards at this width or fit the key columns`,
        where: [describe(table, false)],
      });
      break;
    }
  }
  // RM-PM run 5 audit: Req IDs broke as "REQ-2026-" / "01420" in 3-column card grids. IDs, quantities,
  // amounts and dates must never wrap mid-token (nowrap + tabular figures, or truncate with a title).
  {
    const TOKEN = /[A-Z]{2,}[-/][A-Z0-9][A-Z0-9/-]*\d|\d[\d,.:/-]*\d(?:\s?(?:AM|PM|kg|KG|EA|L))?/g;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let n = 0;
    for (let node = walker.nextNode(); node && n < 4000; node = walker.nextNode()) {
      const text = node.nodeValue;
      if (!text || text.length < 5 || !visible(node.parentElement)) continue;
      TOKEN.lastIndex = 0;
      let wrapped = null;
      for (let m = TOKEN.exec(text); m && !wrapped; m = TOKEN.exec(text)) {
        if (m[0].length < 5) continue;
        n++;
        const range = document.createRange();
        range.setStart(node, m.index);
        range.setEnd(node, m.index + m[0].length);
        const tops = new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top)));
        if (tops.size > 1) wrapped = m[0];
      }
      if (wrapped) {
        out.push({
          check: 'token-wrapped',
          detail: `"${wrapped}" breaks across lines: give IDs, quantities and dates whitespace-nowrap (and tabular-nums), or truncate with a title`,
          where: [describe(node.parentElement, false)],
        });
        break;
      }
    }
  }
  // DigiScrapyard run 2: a quantity input squeezed to 34px beside its unit, so "KG" overflowed and the
  // number could not be read. Text inputs need room for their content (min 56px, value not clipped).
  for (const input of root.querySelectorAll('input, textarea, select')) {
    if (['checkbox', 'radio', 'hidden', 'range', 'file', 'color'].includes(input.type) || !visible(input)) continue;
    const w = input.getBoundingClientRect().width;
    // A long value in a normal-width text field just scrolls; a clipped number or a narrow field is
    // the bug (the value can't be read where it's typed).
    const numeric = input.type === 'number' || /numeric|decimal/.test(input.inputMode ?? '');
    const clipped =
      input.value && input.tagName !== 'SELECT' && (numeric || w < 120) && input.scrollWidth > input.clientWidth + 2;
    if (w < 56 || clipped) {
      out.push({
        check: 'input-squeezed',
        detail: `${input.tagName.toLowerCase()} is ${Math.round(w)}px wide${clipped ? ` and its value "${String(input.value).slice(0, 20)}" is cut off` : ''}: give the field min-w-0 flex-1 (and the unit a fixed width), or wrap the row`,
        where: [describe(input, false)],
      });
      break;
    }
  }
  // RM-PM run 5: theme.css named Inter but no font was ever loaded, so every screen used the system
  // font (different widths, wraps, heights) while computed styles still said "Inter".
  if (!scope) {
    const family = getComputedStyle(document.body).fontFamily.split(',')[0].trim().replace(/^["']|["']$/g, '');
    const generic = /^(system-ui|ui-sans-serif|ui-serif|ui-monospace|sans-serif|serif|monospace|-apple-system|BlinkMacSystemFont|Segoe UI|Roboto|Helvetica|Arial)$/i;
    if (family && !generic.test(family)) {
      const faces = [...document.fonts].filter((f) => f.family.replace(/^["']|["']$/g, '') === family);
      if (!faces.some((f) => f.status === 'loaded'))
        out.push({
          check: 'font-not-loaded',
          detail: `The page asks for "${family}" but no ${family} font file is loaded (${faces.length ? 'declared, never loaded' : 'no @font-face at all'}): the browser falls back to the system font. Install it (e.g. @fontsource/${family.toLowerCase().replace(/\s+/g, '-')}) and import it in main.tsx`,
        });
    }
  }
  // Same audit: page titles shrank to "M…" at 1024. The page title must be readable.
  for (const h of root.querySelectorAll('h1')) {
    if (!visible(h)) continue;
    if (h.scrollWidth > h.clientWidth + 1 && h.clientWidth < 120)
      out.push({
        check: 'title-truncated',
        detail: `Page title squeezed to ${h.clientWidth}px: "${h.innerText.trim().slice(0, 40)}"`,
        where: [describe(h, false)],
      });
  }
  // Run 2 audit: status chips in tables read "Rejected (GS…" / "Dispatched (…" at 1024 and 1440.
  // A status is the one thing a worker scans the list for: it must never be cut off.
  for (const chip of root.querySelectorAll('[data-qa=status-chip]')) {
    if (!visible(chip)) continue;
    const cut = [chip, ...chip.querySelectorAll('*')].some((el) => el.scrollWidth > el.clientWidth + 1);
    const box = chip.getBoundingClientRect();
    const cell = chip.parentElement?.getBoundingClientRect();
    if (cut || (cell && box.right > cell.right + 1 && getComputedStyle(chip.parentElement).overflow !== 'visible')) {
      out.push({
        check: 'chip-truncated',
        detail: `Status chip cut off: "${chip.innerText.trim().slice(0, 40)}" — give its column room or wrap the row`,
        where: [describe(chip, false)],
      });
      break;
    }
  }
  // Same audit: split-view Approve/Reject sat 1000px below the screen. Action bars (data-qa="actions")
  // of a detail / form must be on screen without scrolling the page.
  for (const bar of document.querySelectorAll('[data-qa=actions]')) {
    if (!visible(bar) || bar.closest('[role=dialog]')) continue;
    const r = bar.getBoundingClientRect();
    if (r.bottom > vh + 1 || r.top < 0)
      out.push({
        check: 'actions-offscreen',
        detail: `Action bar is off screen (top ${Math.round(r.top)}px, screen ${vh}px): the detail pane must scroll on its own and keep its actions visible`,
        where: [describe(bar)],
      });
  }
  // Toasts (RM-PM run 1, QA #9): bottom third of the screen, never over the page bar, one at a time.
  const toasts = [...document.querySelectorAll('[data-qa=toast]')].filter(visible);
  if (toasts.length > 1)
    out.push({
      check: 'toast-position',
      detail: `${toasts.length} toasts on screen at once`,
      where: toasts.map((t) => describe(t)),
    });
  const bar = document.querySelector('[data-qa=page-bar]')?.getBoundingClientRect();
  for (const t of toasts) {
    const r = t.getBoundingClientRect();
    if (r.top < vh * 0.55 || (bar && r.top < bar.bottom))
      out.push({
        check: 'toast-position',
        detail: 'Toast is not at the bottom of the screen',
        where: [describe(t)],
      });
  }
  return out;
}

/** Positions of stable chrome (header, nav, tabs, page title) — compared before/after a toggle. */
function stableRects() {
  const els = Array.from(
    document.querySelectorAll(
      'header > *, header button, nav a, nav button, [role=tab], [role=group] > button, h1',
    ),
  )
    .filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    })
    .slice(0, 80);
  return els.map((el, i) => {
    const r = el.getBoundingClientRect();
    // Identity by structure, not label (labels change with language/theme).
    const id = `${el.tagName.toLowerCase()}#${i}`;
    return {
      id,
      x: Math.round(r.left),
      y: Math.round(r.top),
      w: Math.round(r.width),
      h: Math.round(r.height),
      header: !!el.closest('header, nav, [role=tablist]'),
    };
  });
}

async function checkGrowth(page) {
  const heights = [];
  let requests = 0;
  const onReq = (r) => {
    if (['xhr', 'fetch'].includes(r.resourceType())) requests++;
  };
  page.on('request', onReq);
  for (let i = 0; i < 4; i++) {
    heights.push(
      await page.evaluate(() => {
        const s = document.querySelector('[data-scroll-root]') ?? document.documentElement;
        return s.scrollHeight;
      }),
    );
    await page.evaluate(() => {
      window.scrollTo(0, document.documentElement.scrollHeight);
      document.querySelectorAll('*').forEach((el) => {
        const o = getComputedStyle(el).overflowY;
        if ((o === 'auto' || o === 'scroll') && el.scrollHeight > el.clientHeight + 1)
          el.scrollTop = el.scrollHeight;
      });
    });
    await page.waitForTimeout(500);
  }
  page.off('request', onReq);
  // Sticky list controls (RM-PM run 1, QA #5): scrolled to the end, the toolbar is still on screen.
  const toolbarGone = await page.evaluate(() => {
    const tb = document.querySelector('[data-qa=toolbar]');
    const root = document.querySelector('[data-scroll-root]');
    if (!tb || !root || root.scrollHeight <= root.clientHeight + 40) return false;
    const r = tb.getBoundingClientRect();
    return r.bottom <= 0 || r.top >= window.innerHeight;
  });
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    document.querySelectorAll('*').forEach((el) => {
      if (el.scrollTop) el.scrollTop = 0;
    });
  });
  const findings = [];
  // Real infinite scroll (a list with a load sentinel) is meant to grow; only flag layout growth.
  const infinite = await page.evaluate(() => !!document.querySelector('[data-qa=load-sentinel]'));
  if (!infinite && heights.every((h, i) => i === 0 || h > heights[i - 1] + 20))
    findings.push({
      check: 'page-keeps-growing',
      detail: `Height grew on every scroll: ${heights.join(' → ')}px`,
    });
  if (toolbarGone)
    findings.push({
      check: 'toolbar-scrolls-away',
      detail: 'List controls ([data-qa=toolbar]) scroll off screen; keep them in the sticky PageBar',
    });
  if (requests >= 6)
    findings.push({ check: 'requests-on-scroll', detail: `${requests} API calls fired just from scrolling` });
  return findings;
}

// -------------------------------------------------------------- severity ---

const SEVERITY = {
  'horizontal-scroll': 'error',
  'page-scroll-on-fit-page': 'error',
  'stray-page-scroll': 'error',
  'nested-scroll': 'warn',
  'double-scroll': 'error',
  'page-keeps-growing': 'error',
  'requests-on-scroll': 'warn',
  'text-overflow': 'warn',
  overlap: 'error',
  'covered-control': 'error',
  'item-not-tappable': 'error',
  'toast-position': 'error',
  'toolbar-scrolls-away': 'error',
  'small-tap-target': 'warn',
  'broken-image': 'error',
  'blank-media': 'warn',
  'raw-i18n-key': 'error',
  'sample-text': 'error',
  'raw-error-text': 'error',
  'console-error': 'error',
  'page-error': 'error',
  'failed-request': 'error',
  'load-failed': 'error',
  'locale-shift': 'error',
  'theme-shift': 'warn',
  'a11y-critical': 'error',
  'a11y-serious': 'warn',
  'state-missing': 'error',
  'error-as-empty': 'error',
  'error-no-retry': 'error',
  'boot-blank': 'error',
  'coverage-state-unverified': 'error',
  'loading-state-missing': 'warn',
  'form-accepts-invalid': 'error',
  'role-not-denied': 'error',
  'not-found-missing': 'error',
  'open-failed': 'warn',
  'table-clipped': 'error',
  'title-truncated': 'error',
  'token-wrapped': 'error',
  'input-squeezed': 'error',
  'font-not-loaded': 'error',
  'overlay-type': 'error',
  'chip-truncated': 'error',
  'actions-offscreen': 'error',
};

// ---------------------------------------------------------------- runner ---

/** Files each route's pages loaded from the dev server (route path → Set), for --recheck. */
const depsByRoute = new Map();
function track(page, cfg, routePath) {
  const set = depsByRoute.get(routePath) ?? new Set();
  depsByRoute.set(routePath, set);
  page.on('request', (req) => {
    const u = req.url();
    if (!u.startsWith(cfg.baseUrl)) return;
    const f = requestToFile(new URL(u).pathname);
    if (f) set.add(f);
  });
}

function watch(page, cfg, sink, { expectStatus = [], route } = {}) {
  if (route) track(page, cfg, route);
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    if (/Download the React DevTools|\[HMR\]|\[vite\]|^Failed to load resource/.test(text)) return;
    sink.push({ check: 'console-error', detail: text.slice(0, 300) });
  });
  page.on('pageerror', (err) =>
    sink.push({ check: 'page-error', detail: String(err.message).slice(0, 300) }),
  );
  page.on('response', (res) => {
    const u = res.url();
    if (res.status() < 400 || !u.startsWith(cfg.baseUrl)) return;
    if (expectStatus.includes(res.status())) return;
    sink.push({
      check: 'failed-request',
      detail: `${res.status()} ${res.request().method()} ${u.replace(cfg.baseUrl, '')}`.slice(0, 200),
    });
  });
}

async function settle(page) {
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
  await page.waitForTimeout(400);
}

async function main() {
  if (args.has('--selftest')) return selfTest();
  const cfg = loadConfig();
  const only = args.val('--only');
  let routeSet = args.list('--routes') ? new Set(args.list('--routes')) : null;
  const viewports = args.list('--viewports') ?? Object.keys(cfg.viewports);
  const themes = args.list('--themes') ?? cfg.themes;
  const locales = args.list('--locales') ?? cfg.locales;
  const runScenarios = !args.has('--no-scenarios');
  const runAxe = !args.has('--no-axe');
  const runOpen = !args.has('--no-open');
  // --recheck: only routes a change can reach (or that had errors); the rest is carried.
  let recheck = null;
  const matrixFull = !['--viewports', '--themes', '--locales'].some((a) => args.val(a)) && !['--no-scenarios', '--no-axe', '--no-open'].some((a) => args.has(a));
  if (args.has('--recheck') && !args.val('--shard') && (only || !matrixFull))
    console.log('▸ --recheck ignored: it only applies to a full-matrix run without --only');
  else if (args.has('--recheck') && !args.val('--shard')) {
    const baseline = loadBaseline();
    const plan = planRecheck(baseline, cfg);
    if (plan.full) console.log(`▸ Recheck → full audit: ${plan.reason}`);
    else {
      recheck = { baseline, plan };
      routeSet = plan.routes;
      console.log(`▸ Recheck: ${plan.routes.size} of ${new Set(cfg.routes.map((r) => r.path)).size} route paths re-audited, the rest carried from the ${baseline.kind} run of ${baseline.ranAt}`);
      for (const [p, why] of plan.reasons) console.log(`  ${p} — ${why.slice(0, 3).join('; ')}${why.length > 3 ? ' …' : ''}`);
    }
  }
  const subset = !!only || !!routeSet;
  const runStates = !only || args.has('--states') || !!routeSet;
  // Parallel workers (--workers N, qa.config "auditWorkers", default min(4, cpus/2)): N processes,
  // each with its own browser, against one dev server. Work is dealt out job by job (route ×
  // viewport, route × scenario, …), so even a single --only route spreads over the workers.
  const shard = args.val('--shard');
  const routes = cfg.routes.filter((r) => (routeSet ? routeSet.has(r.path) : !only || r.path.includes(only)));
  const full =
    !subset &&
    viewports.length === Object.keys(cfg.viewports).length &&
    themes.length === cfg.themes.length &&
    locales.length === cfg.locales.length &&
    runScenarios && runAxe && runOpen;
  const finish = { recheck, full };
  if (recheck && !routes.length) {
    console.log('▸ Recheck: nothing changed that any route loads, and no route had errors: every finding carried.');
    return report({ findings: [], loads: 0, started: Date.now(), viewports, themes, locales, finish });
  }
  if (!shard) {
    const { workers, why } = chooseWorkers(cfg, args.val('--workers'));
    console.log(`▸ Audit workers: ${workers} (${why})`);
    if (workers > 1 && routes.length) return runSharded(cfg, workers, { routeSet, finish });
  }
  const [shardIndex, shardCount] = shard ? shard.split('/').map(Number) : [0, 1];
  let job = 0;
  const mine = () => job++ % shardCount === shardIndex;
  if (!routes.length) {
    console.error(`No routes match ${only}`);
    process.exit(2);
  }

  const stop = shard ? () => {} : await ensureServer(cfg);
  const browser = await chromium.launch();
  const findings = [];
  const started = Date.now();
  let loads = 0;
  const add = (where, list) => {
    for (const f of list) findings.push({ ...where, severity: SEVERITY[f.check] ?? 'warn', ...f });
  };
  const tick = (label, list) => {
    loads++;
    process.stdout.write(`${list.some((f) => SEVERITY[f.check] === 'error') ? '✗' : '✓'} ${label}\n`);
  };

  try {
    // 1. Every route × viewport × theme × locale, default data.
    for (const route of routes) {
      for (const viewport of viewports) {
        if (!mine()) continue;
        const isMobile = !!cfg.viewports[viewport]?.mobile;
        for (const theme of themes) {
          for (const locale of locales) {
            const where = {
              route: route.path,
              role: route.role ?? 'guest',
              viewport,
              theme,
              locale,
              state: 'default',
            };
            const local = [];
            const ctx = await newContext(browser, cfg, { viewport, theme, locale, role: route.role });
            const page = await ctx.newPage();
            watch(page, cfg, local, { expectStatus: route.expectStatus ?? [], route: route.path });
            try {
              await page.goto(urlFor(cfg, route.path, 'default'), {
                waitUntil: 'domcontentloaded',
                timeout: 45_000,
              });
              await settle(page);
              const finalPath = new URL(page.url()).pathname;
              if (route.role && finalPath.startsWith('/login')) {
                local.push({
                  check: 'load-failed',
                  detail: 'Redirected to /login — mock session not accepted (check auth in qa.config.json)',
                });
              } else {
                local.push(...(await page.evaluate(inspectPage, { fit: !!route.fit, isMobile })));
                const first = theme === themes[0] && locale === locales[0];
                if (!route.fit && first) local.push(...(await checkGrowth(page)));
                if (
                  runAxe &&
                  locale === locales[0] &&
                  (viewport === viewports[0] || viewport === viewports.at(-1))
                ) {
                  const axe = await new AxeBuilder({ page })
                    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
                    .analyze();
                  for (const v of axe.violations) {
                    if (v.impact !== 'critical' && v.impact !== 'serious') continue;
                    local.push({
                      check: v.impact === 'critical' ? 'a11y-critical' : 'a11y-serious',
                      detail: `${v.id}: ${v.help}`,
                      where: v.nodes.slice(0, 3).map((n) => n.target.join(' ')),
                    });
                  }
                }
                // Switching language must not move the header, nav, tabs or title.
                if (locales.length > 1 && locale === locales[0] && theme === themes[0]) {
                  const before = await page.evaluate(stableRects);
                  for (const other of locales.slice(1)) {
                    const ok = await page.evaluate(
                      (l) => (window.__fw ? (window.__fw.setLocale(l), true) : false),
                      other,
                    );
                    if (!ok) break;
                    await page.waitForTimeout(250);
                    const after = await page.evaluate(stableRects);
                    const moved = before
                      .map((b, i) => [b, after[i]])
                      .filter(
                        ([b, a]) =>
                          a &&
                          b.header &&
                          (Math.abs(b.x - a.x) > 2 || Math.abs(b.w - a.w) > 2 || Math.abs(b.h - a.h) > 2),
                      );
                    if (moved.length) {
                      local.push({
                        check: 'locale-shift',
                        detail: `Switching ${locale} → ${other} moves/resizes ${moved.length} header/nav/tab element(s)`,
                        where: moved
                          .slice(0, 4)
                          .map(([b, a]) => `${b.id}: x ${b.x}→${a.x}, w ${b.w}→${a.w}, h ${b.h}→${a.h}`),
                      });
                    }
                    const afterIssues = await page.evaluate(inspectPage, { fit: !!route.fit, isMobile });
                    for (const f of afterIssues)
                      local.push({ ...f, detail: `[after switching to ${other}] ${f.detail}` });
                    await page.evaluate((l) => window.__fw?.setLocale(l), locale);
                    await page.waitForTimeout(150);
                  }
                }
                if (themes.length > 1 && theme === themes[0] && locale === locales[0]) {
                  const before = await page.evaluate(stableRects);
                  const ok = await page.evaluate(
                    (t) => (window.__fw ? (window.__fw.setTheme(t), true) : false),
                    themes[1],
                  );
                  if (ok) {
                    await page.waitForTimeout(250);
                    const after = await page.evaluate(stableRects);
                    const moved = before
                      .map((b, i) => [b, after[i]])
                      .filter(
                        ([b, a]) =>
                          a &&
                          (Math.abs(b.x - a.x) > 1 || Math.abs(b.y - a.y) > 1 || Math.abs(b.w - a.w) > 1),
                      );
                    if (moved.length)
                      local.push({
                        check: 'theme-shift',
                        detail: `Switching theme moves ${moved.length} element(s) (themes should only change colours)`,
                        where: moved
                          .slice(0, 3)
                          .map(([b, a]) => `${b.id}: x ${b.x}→${a.x}, y ${b.y}→${a.y}, w ${b.w}→${a.w}`),
                      });
                    await page.evaluate((t) => window.__fw?.setTheme(t), theme);
                  }
                }
                // Dialogs, menus and drawers opened by [data-qa-open] triggers.
                if (runOpen && locale === locales[0]) {
                  const triggers = await page.$$eval('[data-qa-open]', (els) =>
                    els
                      .filter((e) => e.getBoundingClientRect().width > 0)
                      .map((e) => e.getAttribute('data-qa-open')),
                  );
                  for (const name of [...new Set(triggers)]) {
                    const sub = [];
                    try {
                      await page.click(`[data-qa-open="${name}"]`, { timeout: 3000 });
                      await page.waitForTimeout(400);
                      const scope = (await page.$(`[data-qa="${name}"]`))
                        ? `[data-qa="${name}"]`
                        : '[role=dialog], [role=menu]';
                      sub.push(...(await page.evaluate(inspectPage, { fit: false, isMobile, scope })));
                      if (await page.$(scope))
                        sub.push(
                          ...(await page.evaluate(inspectPage, { fit: false, isMobile })).filter((f) =>
                            ['horizontal-scroll', 'stray-page-scroll'].includes(f.check),
                          ),
                        );
                      else
                        sub.push({
                          check: 'open-failed',
                          detail: `Clicked [data-qa-open="${name}"] but no [data-qa="${name}"], dialog or menu appeared`,
                        });
                      if (theme === themes[0]) sub.push(...(await checkForms(page, scope)));
                      await page.keyboard.press('Escape');
                      await page.waitForTimeout(250);
                    } catch (err) {
                      sub.push({
                        check: 'open-failed',
                        detail: `Could not open [data-qa-open="${name}"]: ${String(err.message).split('\n')[0]}`,
                      });
                    }
                    add({ ...where, state: `open:${name}` }, sub);
                  }
                }
                if (theme === themes[0] && locale === locales[0])
                  local.push(...(await checkForms(page, null)));
              }
            } catch (err) {
              local.push({ check: 'load-failed', detail: String(err.message).split('\n')[0].slice(0, 200) });
            }
            add(where, local);
            tick(`${route.path} · ${route.role ?? 'guest'} · ${viewport} · ${theme} · ${locale}`, local);
            await ctx.close();
          }
        }
      }
    }

    // 2. Mock scenarios: every data state must render the shared state component.
    if (runScenarios) {
      // A scenario viewport that isn't in this run (quick: --viewports mobile-s,desktop) is replaced
      // by the run's viewport of the same kind (phone/desktop), so scenarios still cover both.
      const scenarioViewports = [
        ...new Set(
          (cfg.scenarioViewports ?? ['mobile', 'desktop'])
            .map((v) =>
              viewports.includes(v)
                ? v
                : viewports.find((x) => !!cfg.viewports[x]?.mobile === !!cfg.viewports[v]?.mobile),
            )
            .filter(Boolean),
        ),
      ];
      for (const route of routes.filter((r) => r.scenarios !== false && r.role)) {
        for (const scenario of cfg.scenarios) {
          if (!mine()) continue;
          for (const viewport of scenarioViewports) {
            const where = {
              route: route.path,
              role: route.role,
              viewport,
              theme: themes[0],
              locale: locales[0],
              state: `scenario:${scenario}`,
            };
            const local = [];
            const ctx = await newContext(browser, cfg, {
              viewport,
              theme: themes[0],
              locale: locales[0],
              role: route.role,
            });
            const page = await ctx.newPage();
            // ?msw=empty: a single record that doesn't exist answers 404 (shown as "no longer exists").
            watch(page, cfg, local, { expectStatus: scenario === 'error' ? [500, 502, 503] : scenario === 'empty' ? [404] : [], route: route.path });
            try {
              await page.goto(urlFor(cfg, route.path, scenario), {
                waitUntil: 'domcontentloaded',
                timeout: 45_000,
              });
              if (scenario === 'slow') {
                await page.waitForTimeout(900);
                const loading = await page.$(
                  '[role=status], [aria-busy=true], [data-qa=loading], .animate-pulse',
                );
                if (!loading)
                  local.push({
                    check: 'loading-state-missing',
                    detail:
                      'While data is loading (slow scenario) there is no skeleton, spinner or [role=status]',
                  });
                await page.waitForTimeout(3200);
              }
              await settle(page);
              // Retries and slow mocks can delay the final state: wait for it before judging.
              if (scenario === 'empty')
                await page.waitForSelector('[data-qa=empty-state]', { timeout: 8000 }).catch(() => {});
              if (scenario === 'error')
                await page
                  .waitForSelector('[data-qa=error-state], [data-qa=route-error]', { timeout: 12000 })
                  .catch(() => {});
              if (scenario === 'empty' && !(await page.$('[data-qa=empty-state]')) && !route.emptyOk) {
                local.push({
                  check: 'state-missing',
                  detail: 'Empty data, but no shared EmptyState ([data-qa=empty-state]) is shown',
                });
              }
              if (scenario === 'error') {
                local.push(
                  ...(
                    await page.evaluate(inspectPage, {
                      fit: false,
                      isMobile: !!cfg.viewports[viewport]?.mobile,
                    })
                  ).filter((f) => f.check === 'raw-error-text'),
                );
                // Bug reports of errors are expected in this scenario; only the UI matters.
                for (let i = local.length - 1; i >= 0; i--)
                  if (
                    local[i].check === 'console-error' &&
                    /status of 5\d\d|Response from|ApiError/.test(local[i].detail)
                  )
                    local.splice(i, 1);
                if (!(await page.$('[data-qa=error-state], [data-qa=route-error]'))) {
                  local.push({
                    check: 'state-missing',
                    detail:
                      'API returns 500, but no shared ErrorState ([data-qa=error-state]) with a retry is shown',
                  });
                } else if (!(await page.$('[data-qa=error-state] button, [data-qa=route-error] button'))) {
                  local.push({
                    check: 'error-no-retry',
                    detail: 'ErrorState is shown without a Retry button: pass onRetry (query.refetch)',
                  });
                }
                // A failed load must never read as "nothing to do": the team RM-PM app showed
                // "No requests" / "All materials complete" while its API was down (~20 routes).
                const emptyShown = await page.$$eval(
                  '[data-qa=empty-state], [data-qa=no-results]',
                  (els) => els.filter((el) => el.getClientRects().length > 0).length,
                );
                if (emptyShown && !route.errorMayShowEmpty)
                  local.push({
                    check: 'error-as-empty',
                    detail: `API returns 500, but ${emptyShown} empty/no-results state(s) are shown: an error must show ErrorState, not "nothing here"`,
                  });
              }
              if (['long-text', 'many-rows'].includes(scenario)) {
                local.push(
                  ...(await page.evaluate(inspectPage, {
                    fit: !!route.fit,
                    isMobile: !!cfg.viewports[viewport]?.mobile,
                  })),
                );
                if (scenario === 'many-rows') local.push(...(await checkGrowth(page)));
              }
            } catch (err) {
              local.push({ check: 'load-failed', detail: String(err.message).split('\n')[0].slice(0, 200) });
            }
            add(where, local);
            tick(`${route.path} · ${route.role} · ${viewport} · scenario:${scenario}`, local);
            await ctx.close();
          }
        }
      }
    }

    // 3. Roles that must be denied, and the 404 page.
    for (const route of routes.filter((r) => r.deny?.length)) {
      for (const role of route.deny) {
        if (!mine()) continue;
        const where = {
          route: route.path,
          role,
          viewport: viewports.at(-1),
          theme: themes[0],
          locale: locales[0],
          state: 'denied',
        };
        const local = [];
        const ctx = await newContext(browser, cfg, {
          viewport: viewports.at(-1),
          theme: themes[0],
          locale: locales[0],
          role,
        });
        const page = await ctx.newPage();
        await page.goto(urlFor(cfg, route.path, 'default'), { waitUntil: 'domcontentloaded' });
        await settle(page);
        const denied = await page.$('[data-qa=access-denied]');
        const onLogin = new URL(page.url()).pathname.startsWith('/login');
        if (!denied && !onLogin)
          local.push({
            check: 'role-not-denied',
            detail: `Role "${role}" opened ${route.path} and saw its content instead of the access-denied state`,
          });
        add(where, local);
        tick(`${route.path} · denied for ${role}`, local);
        await ctx.close();
      }
    }
    if (cfg.notFoundPath && !subset && shardIndex === 0) {
      const role = Object.keys(cfg.auth?.sessions ?? {})[0] ?? null;
      const where = {
        route: cfg.notFoundPath,
        role: role ?? 'guest',
        viewport: viewports.at(-1),
        theme: themes[0],
        locale: locales[0],
        state: '404',
      };
      const local = [];
      const ctx = await newContext(browser, cfg, {
        viewport: viewports.at(-1),
        theme: themes[0],
        locale: locales[0],
        role,
      });
      const page = await ctx.newPage();
      await page.goto(urlFor(cfg, cfg.notFoundPath, 'default'), { waitUntil: 'domcontentloaded' });
      await settle(page);
      if (!(await page.$('[data-qa=not-found]')))
        local.push({
          check: 'not-found-missing',
          detail: `${cfg.notFoundPath} does not show the shared NotFound state ([data-qa=not-found])`,
        });
      add(where, local);
      tick(`${cfg.notFoundPath} · 404`, local);
      await ctx.close();
    }
    // 4. Boot with service workers blocked (embedded browsers, some policies): the mock worker
    // can't start. The page must still say something; run 3 booted to a black screen here.
    if (!subset && shardIndex === 0) {
      const where = {
        route: '/',
        role: 'guest',
        viewport: viewports.at(-1),
        theme: themes[0],
        locale: locales[0],
        state: 'boot:sw-blocked',
      };
      const local = [];
      const vp = cfg.viewports[viewports.at(-1)];
      const ctx = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        serviceWorkers: 'block',
      });
      const page = await ctx.newPage();
      await page.addInitScript(() => {
        // Playwright's 'block' stops registration; also hide the API so the app takes its no-SW path.
        try {
          Object.defineProperty(navigator, 'serviceWorker', { get: () => undefined });
        } catch {
          /* not configurable: 'block' still applies */
        }
      });
      await page.goto(urlFor(cfg, '/', 'default'), { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(3000);
      const text = await page.evaluate(() =>
        (document.getElementById('root') ?? document.body).innerText.trim(),
      );
      if (text.length < 10)
        local.push({
          check: 'boot-blank',
          detail:
            'With service workers blocked the app shows a blank screen: main.tsx must catch boot failures and render the boot-failure screen',
        });
      add(where, local);
      tick('/ · boot with service workers blocked', local);
      await ctx.close();
    }
    // 5. Coverage states. A frame covered as "route:/x?state=s" or "?open=d" counts as built only if
    // the page really shows it: an element with data-qa-state="s" (or data-qa="d" for a dialog,
    // menu or drawer). In run 3, 533 such entries were labels nothing checked.
    if (runStates) {
      for (const t of coverageTargets(cfg, routeSet ?? only)) {
        if (!mine()) continue;
        const { target, viewport, theme } = t;
        const u = new URL(target, cfg.baseUrl);
        const route = cfg.routes.find((r) => r.path === u.pathname);
        const where = {
          route: target,
          role: route?.role ?? 'guest',
          viewport,
          theme,
          locale: locales[0],
          state: 'coverage-state',
        };
        const local = [];
        const ctx = await newContext(browser, cfg, {
          viewport,
          theme,
          locale: locales[0],
          role: route?.role ?? null,
        });
        const page = await ctx.newPage();
        if (route) track(page, cfg, route.path);
        u.searchParams.set('msw', u.searchParams.get('msw') ?? 'default');
        try {
          await page.goto(u.toString(), { waitUntil: 'domcontentloaded', timeout: 45_000 });
          await settle(page);
          const wanted = [
            ...u.searchParams.getAll('state').map((x) => `[data-qa-state~="${x}"]`),
            ...u.searchParams.getAll('open').map((x) => `[data-qa="${x}"]`),
          ];
          for (const sel of wanted) {
            const shown = await page
              .waitForSelector(sel, { state: 'visible', timeout: 6000 })
              .then(() => true)
              .catch(() => false);
            // The overlay must be the kind Figma draws (sheet / centred dialog / drawer / full screen).
            // RM-PM run 5: six frames drawn as centred dialogs or drawers shipped as bottom sheets, and
            // the dark theme hid it from the pixel diff.
            if (shown && sel.startsWith('[data-qa=')) {
              const want = t.frames.map((slug) => figmaOverlay(slug)).find(Boolean);
              if (want) {
                const rect = await page.evaluate(overlayRect, sel);
                const vp = page.viewportSize();
                const got = rect && classifyOverlay(rect, vp.width, vp.height);
                if (got && got !== want.kind)
                  local.push({
                    check: 'overlay-type',
                    detail: `${sel} opens as a ${got} (${Math.round(rect.w)}×${Math.round(rect.h)} at ${Math.round(rect.x)},${Math.round(rect.y)}), but Figma frame ${want.slug} draws a ${want.kind} (${want.w}×${want.h} in ${want.W}×${want.H}): use the matching Dialog variant, or ask the designer`,
                  });
              }
            }
            if (!shown)
              local.push({
                check: 'coverage-state-unverified',
                detail: `${target} is listed in coverage.json (frame ${t.frames.slice(0, 2).join(', ')}${t.frames.length > 2 ? ' …' : ''}), but nothing matching ${sel} is shown at ${viewport}/${theme}: read ?state=/?open= in the page and mark the state`,
              });
          }
        } catch (err) {
          local.push({ check: 'load-failed', detail: String(err.message).split('\n')[0].slice(0, 200) });
        }
        add(where, local);
        tick(`${target} · coverage state · ${viewport} · ${theme}`, local);
        await ctx.close();
      }
    }
  } finally {
    await browser.close();
    stop();
  }

  if (shard) {
    fs.writeFileSync(shardFile(shardIndex), JSON.stringify({ findings, loads, deps: depsOut() }));
    return;
  }
  report({ findings, loads, started, viewports, themes, locales, finish });
}

const shardFile = (i) => path.join(OUT_DIR, `audit-shard-${i}.json`);
const depsOut = () => Object.fromEntries([...depsByRoute].map(([p, set]) => [p, [...set].sort()]));


// ------------------------------------------------------- overlay type ---

/** sheet | drawer | centred dialog | full screen, from a panel's box in its screen. */
function classifyOverlay({ x, y, w, h }, W, H) {
  const tol = Math.max(4, W * 0.01);
  const left = x <= tol;
  const right = x + w >= W - tol;
  const top = y <= tol;
  const bottom = y + h >= H - tol;
  if (left && right && top && bottom) return 'full screen';
  if (left && right && bottom) return 'bottom sheet';
  if (top && bottom && (left || right)) return `${left ? 'left' : 'right'} drawer`;
  return 'centred dialog';
}

/** Runs in the page: the visible panel of an opened overlay (not its full-screen backdrop wrapper). */
function overlayRect(sel) {
  const el = document.querySelector(sel);
  if (!el) return null;
  const W = window.innerWidth;
  const H = window.innerHeight;
  const box = (e) => e.getBoundingClientRect();
  const covers = (r) => r.width >= W - 2 && r.height >= H - 2;
  let panel = el;
  if (covers(box(el))) {
    const inner = [...el.querySelectorAll('[role=dialog], [role=menu], [data-qa-panel], div')]
      .filter((e) => {
        const r = box(e);
        return r.width > 40 && r.height > 40 && !covers(r);
      })
      .sort((a, b) => box(b).width * box(b).height - box(a).width * box(a).height)[0];
    if (inner) panel = inner;
  }
  const r = box(panel);
  return { x: r.x, y: r.y, w: r.width, h: r.height };
}

const overlayCache = new Map();
/** What Figma draws above its scrim in a frame: { kind, w, h, W, H, slug } or null when there is none. */
function figmaOverlay(slug) {
  if (overlayCache.has(slug)) return overlayCache.get(slug);
  let result = null;
  try {
    const inv = readInventory().get(slug);
    const file = inv?.spec && path.join(ROOT, 'design-ref', inv.spec);
    const spec = file && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).spec : null;
    const kids = spec?.children ?? [];
    const W = spec?.w;
    const H = spec?.h;
    const isScrim = (c) =>
      /scrim|overlay|backdrop|dim/i.test(c.name ?? '') ||
      (c.w >= W - 2 && c.h >= H - 2 && /^#[0-9a-f]{6}([0-7][0-9a-f]|[89a-e][0-9a-f])$/i.test(String(c.fill ?? '')));
    const i = kids.findIndex(isScrim);
    const panel = i >= 0 ? kids.slice(i + 1).find((c) => c.w > 40 && c.h > 40) : null;
    if (panel && W && H)
      result = { kind: classifyOverlay({ x: panel.x - (spec.x ?? 0), y: panel.y - (spec.y ?? 0), w: panel.w, h: panel.h }, W, H), w: panel.w, h: panel.h, W, H, slug };
  } catch {
    result = null;
  }
  overlayCache.set(slug, result);
  return result;
}

let inventoryMap = null;
function readInventory() {
  if (inventoryMap) return inventoryMap;
  const p = path.join(ROOT, 'design-ref/inventory.json');
  const frames = fs.existsSync(p) ? (JSON.parse(fs.readFileSync(p, 'utf8')).frames ?? []) : [];
  inventoryMap = new Map(frames.map((f) => [f.slug, f]));
  return inventoryMap;
}

/**
 * Coverage-state targets: every "route:/x?state=s" / "?open=d" entry in design-ref/coverage.json,
 * each at the viewport and theme of the Figma frame(s) it covers. Frame width comes from
 * design-ref/inventory.json (or the frame's spec); the viewport is the configured one closest in
 * width. Theme: "light"/"dark" in the frame's section or name, else the first theme.
 * Returns [{ target, viewport, theme, frames }], sorted, one per (target, viewport, theme).
 */
function coverageTargets(cfg, only, { coverage, inventory } = {}) {
  const read = (f, d) => {
    const p = path.join(ROOT, f);
    return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : d;
  };
  coverage ??= read('design-ref/coverage.json', {});
  inventory ??= read('design-ref/inventory.json', { frames: [] }).frames ?? [];
  const bySlug = new Map(inventory.map((f) => [f.slug, f]));
  const vps = Object.entries(cfg.viewports);
  const widest = [...vps].sort((a, b) => b[1].width - a[1].width)[0]?.[0];
  const viewportFor = (frame) => {
    let w = frame?.w;
    if (!w && frame?.spec) w = read(path.join('design-ref', frame.spec), null)?.spec?.w;
    if (!w) return widest;
    return [...vps].sort((a, b) => Math.abs(a[1].width - w) - Math.abs(b[1].width - w) || b[1].width - a[1].width)[0][0];
  };
  const themeFor = (frame) => {
    const label = `${frame?.section ?? ''} ${frame?.name ?? ''}`;
    for (const t of cfg.themes ?? []) if (new RegExp(`\\b${t}\\b`, 'i').test(label)) return t;
    return cfg.themes?.[0];
  };
  const out = new Map();
  for (const [slug, v] of Object.entries(coverage)) {
    if (typeof v !== 'string' || !v.startsWith('route:') || !/[?&](state|open)=/.test(v)) continue;
    const target = v.slice(6).trim();
    const p = new URL(target, cfg.baseUrl).pathname;
    if (only instanceof Set ? !only.has(p) : only && !p.includes(only)) continue;
    const frame = bySlug.get(slug);
    const viewport = viewportFor(frame);
    const theme = themeFor(frame);
    const key = `${target}|${viewport}|${theme}`;
    const t = out.get(key) ?? { target, viewport, theme, frames: [] };
    t.frames.push(slug);
    out.set(key, t);
  }
  return [...out.values()].sort(
    (a, b) => a.target.localeCompare(b.target) || a.viewport.localeCompare(b.viewport) || String(a.theme).localeCompare(String(b.theme)),
  );
}

/**
 * Runs this script N times with --shard i/N against one dev server, then merges the findings.
 * A shard that dies (out of memory, killed) is run once more on its own before it counts as
 * crashed: RM-PM run 5 lost a whole 2-hour gate run to one worker killed under memory pressure.
 */
async function runSharded(cfg, workers, { routeSet, finish }) {
  const n = Math.max(1, Math.min(workers, os.cpus().length));
  const stop = await ensureServer(cfg);
  const started = Date.now();
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const self = fileURLToPath(import.meta.url);
  const pass = process.argv
    .slice(2)
    .filter((a, i, all) => !['--workers', '--routes', '--recheck'].includes(a) && !['--workers', '--routes'].includes(all[i - 1]));
  if (routeSet) pass.push('--routes', [...routeSet].join(','));
  const runShard = (i) =>
    new Promise((resolve) => {
      const child = spawn(process.execPath, [self, ...pass, '--shard', `${i}/${n}`], {
        stdio: ['ignore', 'inherit', 'inherit'],
      });
      child.on('exit', resolve);
    });
  try {
    await Promise.all(Array.from({ length: n }, (_, i) => runShard(i)));
    for (let i = 0; i < n; i++) {
      if (fs.existsSync(shardFile(i))) continue;
      console.log(`▸ Audit shard ${i}/${n} died without results — running it again on its own`);
      await runShard(i);
    }
  } finally {
    stop();
  }
  const findings = [];
  let loads = 0;
  for (let i = 0; i < n; i++) {
    if (!fs.existsSync(shardFile(i))) {
      findings.push({
        route: `shard ${i}`,
        role: '-',
        viewport: '-',
        theme: '-',
        locale: '-',
        state: 'default',
        severity: 'error',
        check: 'load-failed',
        detail: `Audit shard ${i}/${n} crashed twice (no results)`,
      });
      continue;
    }
    const part = JSON.parse(fs.readFileSync(shardFile(i), 'utf8'));
    findings.push(...part.findings);
    loads += part.loads;
    for (const [p, files] of Object.entries(part.deps ?? {})) {
      const set = depsByRoute.get(p) ?? new Set();
      for (const f of files) set.add(f);
      depsByRoute.set(p, set);
    }
    fs.rmSync(shardFile(i));
  }
  const viewports = args.list('--viewports') ?? Object.keys(cfg.viewports);
  const themes = args.list('--themes') ?? cfg.themes;
  const locales = args.list('--locales') ?? cfg.locales;
  report({ findings, loads, started, viewports, themes, locales, finish });
}

/** Forms ([data-qa-form]) must refuse an empty submit and letters in number fields. */
async function checkForms(page, scope) {
  const out = [];
  const sel = `${scope ? `${scope} ` : ''}form[data-qa-form]`;
  const forms = await page.$$(sel);
  for (const form of forms) {
    const name = await form.getAttribute('data-qa-form');
    const submit =
      (await form.$('[type=submit]')) ??
      (await page.$(`[type=submit][form="${await form.getAttribute('id')}"]`));
    if (!submit) continue;
    const urlBefore = page.url();
    await submit.click({ timeout: 2000 }).catch(() => {});
    await page.waitForTimeout(400);
    const invalid = await form.$$('[aria-invalid=true], [role=alert]');
    if (page.url() !== urlBefore || (!invalid.length && (await form.isVisible().catch(() => false)))) {
      out.push({
        check: 'form-accepts-invalid',
        detail: `Form "${name}": submitting it empty showed no inline errors (aria-invalid / role=alert)`,
      });
      continue;
    }
    const numeric = await form.$$('input[type=number], input[inputmode=numeric], input[inputmode=decimal]');
    for (const input of numeric) {
      await input.fill('abc').catch(() => {});
    }
    if (numeric.length) {
      await submit.click({ timeout: 2000 }).catch(() => {});
      await page.waitForTimeout(400);
      for (const input of numeric) {
        const bad = await input.getAttribute('aria-invalid');
        const label =
          (await input.getAttribute('aria-label')) ?? (await input.getAttribute('name')) ?? 'number field';
        if (bad !== 'true' && (await input.inputValue().catch(() => '')) === 'abc') {
          out.push({
            check: 'form-accepts-invalid',
            detail: `Form "${name}": "${label}" accepts letters ("abc") without an error`,
          });
        }
        await input.fill('').catch(() => {});
      }
    }
  }
  return out;
}

function report({ findings, loads, started, viewports, themes, locales, finish = {} }) {
  // Recheck: carry the baseline's findings for every route not re-audited (and the global states).
  let carriedRoutes = 0;
  let deps = depsOut();
  if (finish.recheck) {
    const { baseline, plan } = finish.recheck;
    const rerun = plan.routes;
    const carried = baseline.findings.filter((f) => GLOBAL_STATES.has(f.state) || !rerun.has(pathOf(f.route)));
    findings = [...carried, ...findings];
    deps = { ...baseline.deps, ...deps };
    carriedRoutes = Object.keys(baseline.snapshot.routes).filter((p) => !rerun.has(p)).length;
  }
  if (finish.full || finish.recheck)
    saveBaseline({ findings, deps, kind: finish.recheck ? 'recheck' : 'full', carried: carriedRoutes });
  const groups = new Map();
  // Same findings → same report, whatever the worker count or the order the workers finished in.
  const order = (f) => [f.severity, f.route, f.check, f.state, f.role, f.viewport, f.theme, f.locale, f.detail].join('§');
  findings = [...findings].sort((a, b) => order(a).localeCompare(order(b)));
  for (const f of findings) {
    const detailKey = ['small-tap-target', 'text-overflow'].includes(f.check)
      ? ''
      : f.detail.replace(/\d+(\.\d+)?px/g, 'Npx').replace(/\d+ (API|element)/g, 'N $1');
    const whereKey = (f.where ?? []).map((w) => w.replace(/\s+".*$/, '')).join(' | ');
    const key = [
      f.severity,
      f.check,
      f.route,
      f.state.startsWith('scenario') || f.state.startsWith('open') ? f.state : '',
      detailKey,
      whereKey,
    ].join('§');
    const g = groups.get(key) ?? {
      severity: f.severity,
      check: f.check,
      route: f.route,
      state: f.state,
      detail: f.detail,
      where: f.where ?? [],
      seenIn: new Set(),
      count: 0,
    };
    g.seenIn.add(
      `${f.role}/${f.viewport}/${f.theme}/${f.locale}${f.state === 'default' ? '' : `/${f.state}`}`,
    );
    g.count++;
    groups.set(key, g);
  }
  const grouped = [...groups.values()]
    .map((g) => ({ ...g, seenIn: [...g.seenIn].sort() }))
    .sort((a, b) =>
      a.severity === b.severity
        ? a.route.localeCompare(b.route) ||
          a.check.localeCompare(b.check) ||
          a.state.localeCompare(b.state) ||
          a.detail.localeCompare(b.detail)
        : a.severity === 'error'
          ? -1
          : 1,
    );
  const errors = grouped.filter((g) => g.severity === 'error');
  const warns = grouped.filter((g) => g.severity !== 'error');
  const seconds = Math.round((Date.now() - started) / 1000);
  const result = {
    ranAt: new Date().toISOString(),
    seconds,
    pageLoads: loads,
    viewports,
    themes,
    locales,
    errors: errors.length,
    warnings: warns.length,
    ...(finish.recheck
      ? { recheck: { reaudited: [...finish.recheck.plan.routes].sort(), carriedRoutes, baselineRanAt: finish.recheck.baseline.ranAt } }
      : {}),
    findings: grouped,
  };
  writeOut('audit.json', JSON.stringify(result, null, 2));
  const line = (g) =>
    `- **${g.check}** · \`${g.route}\`${g.state !== 'default' ? ` · ${g.state}` : ''} · ${g.detail}\n  seen in (${g.seenIn.length}): ${g.seenIn.slice(0, 6).join(', ')}${g.seenIn.length > 6 ? ' …' : ''}` +
    (g.where.length ? `\n${g.where.map((w) => `  - \`${w}\``).join('\n')}` : '');
  const md = [
    `# UI audit — ${result.ranAt}`,
    '',
    `${loads} page checks (${viewports.join('/')} × ${themes.join('/')} × ${locales.join('/')}) in ${seconds}s — **${errors.length} errors, ${warns.length} warnings**`,
    '',
    ...(finish.recheck
      ? [
          `**Recheck:** ${finish.recheck.plan.routes.size} route(s) re-audited (changed files they load, errors last time, new/changed entries); findings for the other ${carriedRoutes} carried from the ${finish.recheck.baseline.kind} run of ${finish.recheck.baseline.ranAt}.`,
          '',
          ...[...finish.recheck.plan.reasons].sort().map(([p, why]) => `- \`${p}\` — ${why.slice(0, 4).join('; ')}${why.length > 4 ? ' …' : ''}`),
          '',
        ]
      : []),
    '## Errors',
    errors.length ? errors.map(line).join('\n') : 'None.',
    '',
    '## Warnings',
    warns.length ? warns.map(line).join('\n') : 'None.',
    '',
  ].join('\n');
  writeOut('audit.md', md);
  console.log(
    `\n${errors.length} errors, ${warns.length} warnings → ${path.relative(process.cwd(), path.join(OUT_DIR, 'audit.md'))}`,
  );
  process.exit(errors.length ? 1 : 0);
}

/** --recheck planning: what forces a full audit, what re-runs one route, what is carried. */
function recheckSelfTests() {
  const cfg = loadConfig();
  const files = hashFiles();
  const snap = snapshot();
  const paths = cfg.routes.map((r) => r.path);
  const [a, b] = paths;
  const base = (over = {}) => ({ files: { ...files }, snapshot: snap, deps: { [a]: ['src/x.ts'], [b]: ['src/y.ts'] }, findings: [], ...over });
  const plan = (bl) => planRecheck(bl, cfg);
  const p0 = plan(base());
  const p1 = plan(base({ files: { ...files, 'src/x.ts': 'old' } }));
  const p2 = plan(base({ findings: [{ severity: 'error', route: `${b}?state=s`, state: 'coverage-state', check: 'c' }] }));
  const p3 = plan(base({ files: { ...files, 'vite.config.ts': 'old' } }));
  const p4 = plan(base({ findings: [{ severity: 'error', route: '/', state: 'boot:sw-blocked', check: 'boot-blank' }] }));
  const p5 = plan(base({ files: { ...files, 'src/unused.ts': 'old' } }));
  return [
    ['recheck: nothing changed → nothing re-audited', !p0.full && p0.routes.size === 0],
    ['recheck: changed file → only the routes that loaded it', !p1.full && [...p1.routes].join() === a],
    ['recheck: route with an error last time runs again', !p2.full && p2.routes.has(b)],
    ['recheck: build config changed → full audit', p3.full === true],
    ['recheck: error in a global state → full audit', p4.full === true],
    ['recheck: changed file no page loads → carried', !p5.full && p5.routes.size === 0],
    ['recheck: no baseline → full audit', plan(null).full === true],
  ];
}

/** `--selftest`: plant one of each bug in a fixture page and make sure every check fires. */
async function selfTest() {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.setContent(`<!doctype html><html><body style="margin:0;font:14px sans-serif">
    <div style="height:860px">stray scroll: body is 16px taller than the screen</div>
    <div style="width:500px;background:#eee">too wide for a 390px screen</div>
    <div style="height:300px;overflow:auto"><div style="height:200px;overflow:auto"><div style="height:600px">inner</div></div><div style="height:600px"></div></div>
    <p style="width:60px;white-space:nowrap;overflow:hidden">a long label that is clipped</p>
    <div style="position:relative;height:50px"><button style="position:absolute;left:0;top:0;width:80px;height:44px">A</button><button style="position:absolute;left:10px;top:0;width:80px;height:44px">B</button></div>
    <button style="width:24px;height:24px">x</button>
    <img src="/does-not-exist.png" style="width:20px;height:20px" alt="">
    <span>⟦items.missingKey⟧</span>
    <input placeholder="olivia@untitledui.com">
    <p>Failed to fetch</p>
  </body></html>`);
  await page.waitForTimeout(300);
  const found = new Set(
    (await page.evaluate(inspectPage, { fit: false, isMobile: true })).map((f) => f.check),
  );
  const fitFound = new Set(
    (await page.evaluate(inspectPage, { fit: true, isMobile: true })).map((f) => f.check),
  );
  await page.setContent(`<!doctype html><html><body style="margin:0"><div id="list"></div><script>
    const add = () => { for (let i = 0; i < 20; i++) { const d = document.createElement('div'); d.style.height = '40px'; d.textContent = 'row'; list.appendChild(d); } };
    add(); add(); addEventListener('scroll', () => { if (innerHeight + scrollY >= document.documentElement.scrollHeight - 5) add(); });
  </script></body></html>`);
  const growth = new Set((await checkGrowth(page)).map((f) => f.check));
  await page.setContent(
    `<!doctype html><html><body><form data-qa-form="t" onsubmit="event.preventDefault()"><input inputmode="numeric" name="qty"><button type="submit">Save</button></form></body></html>`,
  );
  const forms = new Set((await checkForms(page, null)).map((f) => f.check));
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.setContent(`<!doctype html><html><body style="margin:0;font:14px sans-serif">
    <div style="display:flex;width:300px"><h1 style="min-width:0;width:60px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;margin:0">Materials Received</h1></div>
    <div style="width:60px"><span data-qa="status-chip" style="display:inline-flex;max-width:100%;min-width:0"><span style="min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">Rejected (GSO)</span></span></div>
    <div style="width:400px;overflow-x:auto"><table><tr><td style="white-space:nowrap">Item code</td><td style="white-space:nowrap">A long material name column</td><td style="white-space:nowrap">Qty sent</td><td>UOM</td><td style="white-space:nowrap">Status chip</td></tr></table></div>
    <div style="width:70px;font:14px monospace">REQ-2026-01420</div>
    <div style="display:flex;width:90px"><input value="1250.5" style="width:34px;min-width:0"><span style="width:60px">KG</span></div>
    <div style="height:2000px"></div><div data-qa="actions"><button>Approve</button></div>
  </body></html>`);
  const layout = new Set((await page.evaluate(inspectPage, { fit: false, isMobile: true })).map((f) => f.check));
  await page.setContent(`<!doctype html><html><body style="margin:0;font-family:'Kit Missing Font',sans-serif">Hello</body></html>`);
  const fonts = new Set((await page.evaluate(inspectPage, { fit: false, isMobile: false })).map((f) => f.check));
  await browser.close();
  const expected = [
    [found, 'horizontal-scroll'],
    [found, 'nested-scroll'],
    [found, 'text-overflow'],
    [found, 'overlap'],
    [found, 'small-tap-target'],
    [found, 'broken-image'],
    [found, 'raw-i18n-key'],
    [found, 'sample-text'],
    [found, 'raw-error-text'],
    [fitFound, 'page-scroll-on-fit-page'],
    [growth, 'page-keeps-growing'],
    [forms, 'form-accepts-invalid'],
    [layout, 'table-clipped'],
    [layout, 'title-truncated'],
    [layout, 'token-wrapped'],
    [layout, 'input-squeezed'],
    [fonts, 'font-not-loaded'],
    [layout, 'chip-truncated'],
    [layout, 'actions-offscreen'],
  ];
  let ok = true;
  for (const [set, check] of expected) {
    const hit = set.has(check);
    ok &&= hit;
    console.log(`${hit ? '✓' : '✗ MISSED'} ${check}`);
  }
  // Coverage states run at their frame's viewport class and theme, not always at the widest/first.
  const cfg = {
    baseUrl: 'http://localhost:1',
    themes: ['light', 'dark'],
    viewports: {
      'mobile-s': { width: 360, height: 640, mobile: true },
      mobile: { width: 390, height: 844, mobile: true },
      desktop: { width: 1440, height: 900 },
      wide: { width: 1920, height: 1080 },
    },
  };
  const targets = coverageTargets(cfg, null, {
    coverage: {
      'nav-open': 'route:/home?open=nav-drawer',
      'nav-open-dark': 'route:/home?open=nav-drawer',
      'filters-desktop': 'route:/items?open=filters',
      'items-plain': 'route:/items',
      'no-frame': 'route:/items?state=x',
    },
    inventory: [
      { slug: 'nav-open', section: 'Mobile', name: 'Nav open', w: 390 },
      { slug: 'nav-open-dark', section: 'Mobile · Dark', name: 'Nav open', w: 390 },
      { slug: 'filters-desktop', section: 'Desktop', name: 'Filters', w: 1440 },
    ],
  });
  const at = (t) => targets.filter((x) => x.target === t).map((x) => `${x.viewport}/${x.theme}`).join(',');
  const covChecks = [
    ['coverage state: phone frame → phone viewport, per theme', at('/home?open=nav-drawer') === 'mobile/dark,mobile/light'],
    ['coverage state: desktop frame → desktop viewport', at('/items?open=filters') === 'desktop/light'],
    ['coverage state: no frame size → widest viewport', at('/items?state=x') === 'wide/light'],
    ['coverage state: plain route entries are not states', !targets.some((x) => x.target === '/items')],
    ...recheckSelfTests(),
    ['overlay: bottom sheet', classifyOverlay({ x: 0, y: 420, w: 390, h: 424 }, 390, 844) === 'bottom sheet'],
    ['overlay: centred dialog', classifyOverlay({ x: 20, y: 327, w: 350, h: 160 }, 390, 844) === 'centred dialog'],
    ['overlay: right drawer', classifyOverlay({ x: 960, y: 0, w: 480, h: 1024 }, 1440, 1024) === 'right drawer'],
    ['overlay: full screen', classifyOverlay({ x: 0, y: 0, w: 390, h: 844 }, 390, 844) === 'full screen'],
    ['coverage state: --only filters by path', coverageTargets(cfg, '/home', { coverage: { a: 'route:/home?open=x', b: 'route:/items?open=y' }, inventory: [] }).length === 1],
  ];
  for (const [name, pass] of covChecks) {
    ok &&= pass;
    console.log(`${pass ? '✓' : '✗ FAILED'} ${name}`);
  }
  process.exit(ok ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(2);
});
