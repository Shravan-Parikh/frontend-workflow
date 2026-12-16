#!/usr/bin/env node
/**
 * Flows — each role's main tasks run end to end, the way a worker does them on the floor.
 * Born from the DigiScrapyard side-by-side audit (12 Dec), whose worst bugs no page check could see:
 *   - a double tap on Dispatch / Approve / Save sent two requests (two transfers, two sales),
 *   - a phone dispatch succeeded but showed no result, with Dispatch still enabled,
 *   - Edit Material never saved (the form thought nothing had changed),
 *   - a refresh in the middle of a flow lost what was typed.
 *
 * Flows live in qa/parts/<area>.json → "flows" (merged into qa/qa.config.json by npm run parts):
 *   { "name": "dispatch manual", "role": "shopfloor", "path": "/shopfloor/dispatch",
 *     "viewports": ["mobile", "desktop"],            // default: first mobile + last desktop viewport
 *     "steps": [
 *       { "pick": "[data-qa-open=material]", "option": 1 },   // custom select: open, choose nth / text
 *       { "fill": "input[name=quantity]", "value": "2" },
 *       { "click": "text=Next" },
 *       { "reload": true, "keep": ["input[name=quantity]"] },  // draft must survive a refresh
 *       { "wait": "[data-qa=review]" }, { "press": "Enter" }, { "goto": "/path" },
 *       { "upload": "[data-qa=photo] input[type=file]" }               // photo/file step
 *     ],
 *     "submit": "[data-qa=submit]",   // double-tapped: exactly ONE mutating API request must go out
 *     "expect": "[data-qa=result-dialog]" }   // must appear after the submit
 *
 * Steps may include { "blocked": "<submit selector>", "why": "no photo" }: with a required field still empty,
 * tapping it must send nothing (required-not-enforced).
 * qa.config "flowIgnoreRequests": ["/heartbeat"] — background requests that are not submits.
 * Auth requests (/auth/) are never counted as submits: a login flow should use `expect`, not `submit`.
 * Checks: double-submit, submit-not-sent, submit-no-result, result-vanished, required-not-enforced, draft-lost,
 * flow-step-failed (all errors).
 *   node kit/gate/flows.mjs [--only <name|path>] [--allow-none]   ·   node kit/gate/flows.mjs --selftest
 * No flows at all is an error in the full gate; --allow-none (the quick gate) only reports it.
 */
import { chromium } from 'playwright';
import { ensureServer, loadConfig, newContext, parseArgs, urlFor, writeOut } from './lib.mjs';

const args = parseArgs();

// Not user submits: auth calls and background pings (qa.config `flowIgnoreRequests`, e.g. a heartbeat).
const isMutation = (req, apiPrefix, ignore = []) =>
  req.method() !== 'GET' &&
  req.method() !== 'HEAD' &&
  req.method() !== 'OPTIONS' &&
  new URL(req.url()).pathname.startsWith(apiPrefix) &&
  !/\/auth\//.test(req.url()) &&
  !ignore.some((p) => new URL(req.url()).pathname.includes(p));

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

/**
 * What a user would tap: the visible match (responsive pages render phone and desktop variants),
 * and inside an open dialog first — a page action bar behind a modal is not reachable.
 */
async function visible(page, sel, timeout = 8000) {
  const anywhere = page.locator(`${sel} >> visible=true`).first();
  await anywhere.waitFor({ state: 'visible', timeout }).catch(() => undefined);
  const inDialog = page.locator('[role=dialog] >> visible=true').last().locator(`${sel} >> visible=true`).first();
  return (await inDialog.count()) ? inDialog : anywhere;
}

async function runStep(page, cfg, step) {
  const t = { timeout: 8000 };
  if (step.goto) return page.goto(urlFor(cfg, step.goto, 'default'), { waitUntil: 'networkidle' });
  const vis = (sel) => visible(page, sel);
  if (step.wait) return (await vis(step.wait)).waitFor({ state: 'visible', ...t });
  if (step.fill) return (await vis(step.fill)).fill(String(step.value ?? ''), t);
  if (step.press) return page.keyboard.press(step.press);
  if (step.click) return (await vis(step.click)).click(t);
  // File inputs are hidden; set a small generated PNG (camera/photo steps).
  if (step.upload)
    return page.locator(step.upload).first().setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: PNG }, t);
  if (step.pick) {
    await (await vis(step.pick)).click(t);
    const options = page.locator('[role=option]:visible');
    await options.first().waitFor({ state: 'visible', ...t });
    const o = step.option ?? 0;
    return (typeof o === 'number' ? options.nth(o) : options.filter({ hasText: o }).first()).click(t);
  }
  throw new Error(`unknown step ${JSON.stringify(step)}`);
}

/** Runs one flow on one page. Returns findings [{check, detail}]. */
export async function runFlow(page, cfg, flow, { apiPrefix = '/api/' } = {}) {
  const out = [];
  const mutations = [];
  page.on('request', (req) => {
    if (isMutation(req, apiPrefix, cfg.flowIgnoreRequests)) mutations.push(`${req.method()} ${new URL(req.url()).pathname}`);
  });
  if (flow.path) await page.goto(urlFor(cfg, flow.path, 'default'), { waitUntil: 'networkidle' });
  for (const [i, step] of (flow.steps ?? []).entries()) {
    try {
      if (step.reload) {
        const keep = step.keep ?? [];
        const before = [];
        // Let the previous step finish (navigation, draft write) — a refresh mid-transition tests nothing.
        await page.waitForLoadState('networkidle');
        await page.waitForTimeout(300);
        for (const sel of keep) before.push(await page.locator(sel).first().inputValue().catch(() => null));
        await page.reload({ waitUntil: 'networkidle' });
        await page.waitForTimeout(300);
        for (const [k, sel] of keep.entries()) {
          const after = await page.locator(sel).first().inputValue({ timeout: 4000 }).catch(() => null);
          if (after !== before[k])
            out.push({
              check: 'draft-lost',
              detail: `After a refresh at step ${i + 1}, ${sel} is "${after ?? '(gone)'}" (was "${before[k]}"): keep the draft in the URL or sessionStorage`,
            });
        }
        continue;
      }
      if (step.blocked) {
        // A required field is still empty (photo, reason, quantity): tapping submit must send nothing.
        const n = mutations.length;
        const b = await visible(page, step.blocked);
        await b.click({ timeout: 4000, force: true }).catch(() => {});
        await page.waitForTimeout(800);
        const sent = mutations.slice(n);
        if (sent.length)
          out.push({
            check: 'required-not-enforced',
            detail: `Step ${i + 1}: ${step.blocked} sent ${sent.join(', ')} while ${step.why ?? 'a required field was empty'}: block the submit and show the message`,
          });
        continue;
      }
      await runStep(page, cfg, step);
    } catch (err) {
      out.push({
        check: 'flow-step-failed',
        detail: `Step ${i + 1} ${JSON.stringify(step)} failed: ${String(err.message).split('\n')[0].slice(0, 160)}`,
      });
      return out;
    }
  }
  if (!flow.submit) return out;
  const before = mutations.length;
  try {
    // A real double tap: two clicks ~40ms apart, before React can re-render a disabled button.
    const btn = await visible(page, flow.submit);
    await btn.waitFor({ state: 'visible', timeout: 8000 });
    const box = await btn.boundingBox();
    if (!box) throw new Error('submit has no box');
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.click(x, y);
    await page.waitForTimeout(40);
    await page.mouse.click(x, y);
  } catch (err) {
    out.push({ check: 'flow-step-failed', detail: `Submit ${flow.submit}: ${String(err.message).split('\n')[0]}` });
    return out;
  }
  let resultShown = true;
  if (flow.expect)
    resultShown = await page
      .locator(`${flow.expect} >> visible=true`)
      .first()
      .waitFor({ state: 'visible', timeout: 10_000 })
      .then(() => true)
      .catch(() => false);
  await page.waitForTimeout(1200);
  // The result must stay until the user dismisses it: a list refetch that unmounts it leaves them guessing.
  let resultVanished = false;
  if (flow.expect && resultShown) {
    // Wait for the refetch the submit triggers, then a little more (DigiScrapyard run 2: Accepted /
    // Rejected / Shred Saved vanished ~1 s after showing; RM-PM run 5: the pallet result at ≥1024).
    await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {});
    await page.waitForTimeout(1000);
    resultVanished = !(await page.locator(`${flow.expect} >> visible=true`).count());
  }
  const sent = mutations.slice(before);
  if (sent.length === 0)
    out.push({
      check: 'submit-not-sent',
      detail: `Submit ${flow.submit} sent no request (form thinks nothing changed, or validation blocked valid input; /auth/ calls and qa.config flowIgnoreRequests are not counted)`,
    });
  if (sent.length > 1)
    out.push({
      check: 'double-submit',
      detail: `A double tap on ${flow.submit} sent ${sent.length} requests: ${sent.join(', ')} — use useSubmitMutation`,
    });
  if (!resultShown)
    out.push({
      check: 'submit-no-result',
      detail: `After submitting, ${flow.expect} never appeared: the user can't tell it worked (and may tap again)`,
    });
  if (resultVanished)
    out.push({
      check: 'result-vanished',
      detail: `${flow.expect} appeared, then disappeared within 3 s without the user closing it (a refetch unmounted it): keep the result until dismissed`,
    });
  return out;
}

async function selfTest() {
  const browser = await chromium.launch();
  const cfg = { baseUrl: 'http://x' };
  const page = async (html) => {
    const p = await browser.newPage();
    await p.route('**/api/**', (r) => r.fulfill({ status: 200, body: '{}', contentType: 'application/json' }));
    await p.setContent(html);
    return p;
  };
  const results = {};
  // Sends one POST per click, no guard, no result → double-submit + submit-no-result.
  let p = await page(`<button id="s" onclick="fetch('http://x/api/v1/save',{method:'POST'})">Save</button>`);
  for (const f of await runFlow(p, cfg, { submit: '#s', expect: '#done' })) results[f.check] = true;
  // Sends nothing → submit-not-sent.
  p = await page(`<button id="s">Save</button>`);
  for (const f of await runFlow(p, cfg, { submit: '#s' })) results[f.check] = true;
  // Draft not kept across reload → draft-lost (setContent pages reload to about:blank: input gone).
  p = await page(`<input id="q">`);
  await p.goto('data:text/html,<input id="q">');
  for (const f of await runFlow(p, cfg, { steps: [{ fill: '#q', value: '5' }, { reload: true, keep: ['#q'] }] }))
    results[f.check] = true;
  // Submit that ignores a missing required field → required-not-enforced.
  p = await page(`<button id="s" onclick="fetch('http://x/api/v1/save',{method:'POST'})">Save</button>`);
  for (const f of await runFlow(p, cfg, { steps: [{ blocked: '#s', why: 'no photo' }] })) results[f.check] = true;
  // Result that unmounts itself after 1 s → result-vanished.
  p = await page(
    `<button id="s" onclick="if(!window.b){window.b=1;fetch('http://x/api/v1/save',{method:'POST'}).then(()=>{document.body.insertAdjacentHTML('beforeend','<div id=done>Done</div>');setTimeout(()=>document.getElementById('done').remove(),1000)})}">Save</button>`,
  );
  for (const f of await runFlow(p, cfg, { submit: '#s', expect: '#done' })) results[f.check] = true;
  // A guarded button with a result: clean.
  p = await page(
    `<button id="s" onclick="if(!window.b){window.b=1;fetch('http://x/api/v1/save',{method:'POST'}).then(()=>{document.body.insertAdjacentHTML('beforeend','<div id=done>Done</div>')})}">Save</button>`,
  );
  const clean = [
    ...(await runFlow(await page(`<button id="r" disabled onclick="fetch('http://x/api/v1/save',{method:'POST'})">Save</button>`), cfg, { steps: [{ blocked: '#r' }] })),
    ...(await runFlow(p, cfg, { submit: '#s', expect: '#done' })),
  ];
  await browser.close();
  let ok = true;
  for (const c of ['double-submit', 'submit-no-result', 'submit-not-sent', 'draft-lost', 'required-not-enforced', 'result-vanished']) {
    ok &&= !!results[c];
    console.log(`${results[c] ? '✓' : '✗ MISSED'} ${c}`);
  }
  console.log(`${clean.length ? `✗ FALSE ALARM ${clean.map((f) => f.check)}` : '✓'} guarded submit with a result is clean`);
  process.exit(ok && !clean.length ? 0 : 1);
}

async function main() {
  if (args.has('--selftest')) return selfTest();
  const cfg = loadConfig();
  const only = args.val('--only');
  const flows = (cfg.flows ?? []).filter((f) => !only || f.name.includes(only) || (f.path ?? '').includes(only));
  if (!flows.length) {
    const md = '# Flows\n\nNo flows in qa/qa.config.json (add "flows" to qa/parts/<area>.json).\n';
    writeOut('flows.md', md);
    console.log(only ? `No flows match ${only}` : 'flows: none defined');
    process.exit(only || args.has('--allow-none') ? 0 : 1);
  }
  const vps = Object.entries(cfg.viewports);
  const defaults = [vps.find(([, v]) => v.mobile)?.[0], vps.at(-1)?.[0]].filter(Boolean);
  const stop = await ensureServer(cfg);
  const browser = await chromium.launch();
  const rows = [];
  let errors = 0;
  try {
    for (const flow of flows) {
      for (const viewport of flow.viewports ?? defaults) {
        const ctx = await newContext(browser, cfg, { viewport, theme: cfg.themes?.[0], locale: cfg.locales?.[0], role: flow.role });
        const page = await ctx.newPage();
        let found;
        try {
          found = await runFlow(page, cfg, flow, { apiPrefix: cfg.apiPrefix ?? '/api/' });
        } catch (err) {
          found = [{ check: 'flow-step-failed', detail: String(err.message).split('\n')[0] }];
        }
        await ctx.close();
        errors += found.length;
        console.log(`${found.length ? '✗' : '✓'} ${flow.name} · ${flow.role ?? 'guest'} · ${viewport}`);
        for (const f of found) console.log(`    ${f.check}: ${f.detail}`);
        rows.push({ flow: flow.name, viewport, found });
      }
    }
  } finally {
    await browser.close();
    await stop();
  }
  const md = [
    `# Flows — ${errors ? `${errors} error(s) ❌` : 'all passed ✅'}`,
    '',
    '| Flow | Viewport | Result |',
    '|---|---|---|',
    ...rows.map((r) => `| ${r.flow} | ${r.viewport} | ${r.found.length ? r.found.map((f) => `**${f.check}**: ${f.detail}`).join('<br>') : 'ok'} |`),
  ].join('\n');
  writeOut('flows.md', md);
  process.exit(errors ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(2);
});
