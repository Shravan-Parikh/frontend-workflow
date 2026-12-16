#!/usr/bin/env node
/**
 * The QA gate — one command, all checks, one summary. Nothing goes to the developer or QA until it passes.
 *   npm run qa:gate            full gate (all viewports, themes, languages, scenarios)
 *   npm run qa:gate -- --quick  while building: 2 viewports, first theme and language, no scenarios
 *   npm run qa:gate -- --only /items   one route (passed to the audit and flows)
 *   npm run qa:gate:quick -- --only /items      builder default: that route, plus its coverage
 *                                               states (?state= / ?open=, each at its frame's viewport)
 *                                               and every ?msw scenario. Same as adding --states.
 *   npm run qa:gate:quick -- --only /items --no-states   page checks only (fastest, misses states)
 *   npm run qa:gate -- --recheck   after a full run: the UI audit re-runs only routes that load a
 *                 changed file, had errors, or are new; the rest is carried (kit/gate/recheck.mjs).
 *                 Every other step still runs in full. Use it for every gate run after the first.
 *   --workers N   parallel audit workers (default: what free memory allows, capped by qa.config
 *                 "auditWorkers" or min(4, cpus/2))
 * Writes qa-report/SUMMARY.md (read this first) next to each check's own report. Only the gate's own
 * report files are replaced; anything else in qa-report/ (logs, compare/, other builders) is kept.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { OUT_DIR, ROOT, cleanOwnOutputs, loadConfig, parseArgs, writeOut } from './lib.mjs';

const args = parseArgs();
const quick = args.has('--quick');
const cfg = loadConfig();
const only = args.val('--only');
// With --only, a builder's quick run also checks that route's coverage states and mock scenarios:
// run 4's builders ran page checks only and the first full run found 88 errors they never saw.
const states = args.has('--states') || (!!only && !args.has('--no-states'));
const recheck = args.has('--recheck') && !quick && !only;
const auditArgs = [];
if (quick) {
  const vps = Object.keys(cfg.viewports);
  // Phone, 1024 tablet landscape and desktop: RM-PM run 5's token-wrapped errors existed only at
  // 1024×768 and first showed in a 1 h 45 min full run.
  const pick = [
    vps.find((v) => cfg.viewports[v].mobile) ?? vps[0],
    ...(vps.includes('tablet-landscape') ? ['tablet-landscape'] : []),
    vps.includes('desktop') ? 'desktop' : vps.at(-1),
  ];
  auditArgs.push(
    '--viewports',
    [...new Set(pick)].join(','),
    '--themes',
    cfg.themes[0],
    '--locales',
    cfg.locales[0],
    ...(states ? [] : ['--no-scenarios']),
  );
}
if (only) auditArgs.push('--only', only);
if (states) auditArgs.push('--states');
if (args.val('--workers')) auditArgs.push('--workers', args.val('--workers'));
if (recheck) auditArgs.push('--recheck');

cleanOwnOutputs(OUT_DIR); // qa-report/baseline/ (the recheck baseline) is not a gate output: kept
const steps = [
  ['Typecheck', 'npx', ['tsc', '-b', '--noEmit']],
  ['Lint', 'npx', ['eslint', '.', '--max-warnings', '0']],
  ['Unit tests', 'npx', ['vitest', 'run']],
  ['Parts merge', 'node', ['kit/merge-parts.mjs']],
  ['Static self-test', 'node', ['kit/gate/static-check.mjs', '--selftest']],
  ['Static check', 'node', ['kit/gate/static-check.mjs']],
  ['Figma coverage', 'node', ['kit/gate/coverage.mjs', ...(quick || only ? ['--warn'] : [])]],
  ['Audit self-test', 'node', ['kit/gate/audit.mjs', '--selftest']],
  ['UI audit', 'node', ['kit/gate/audit.mjs', ...auditArgs]],
  ['Flows self-test', 'node', ['kit/gate/flows.mjs', '--selftest']],
  // Flows are written as screens get built: a quick run before the first flow exists still passes.
  ['Flows', 'node', ['kit/gate/flows.mjs', ...(only ? ['--only', only] : []), ...(quick ? ['--allow-none'] : [])]],
  ...(quick
    ? []
    : [
        ['Pixel diff', 'node', ['kit/gate/pixel-diff.mjs']],
        // Values, not pixels: font size/weight/line height/colour of every Figma text on mapped frames.
        ['Spec check', 'node', ['kit/gate/spec-check.mjs']],
        ['Build', 'npx', ['vite', 'build']],
      ]),
];
const results = [];
for (const [name, cmd, a] of steps) {
  const t = Date.now();
  process.stdout.write(`\n━━ ${name} ━━\n`);
  const r = spawnSync(cmd, a, {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8',
    env: { ...process.env, QA_OUT_DIR: OUT_DIR, FORCE_COLOR: '0' },
  });
  const output = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  const tail = output.trim().split('\n').slice(-25).join('\n');
  console.log(tail);
  results.push({ name, ok: r.status === 0, seconds: Math.round((Date.now() - t) / 1000), tail });
}
const pass = results.every((r) => r.ok);
const read = (f) =>
  fs.existsSync(path.join(OUT_DIR, f)) ? fs.readFileSync(path.join(OUT_DIR, f), 'utf8') : '';
const summary = [
  `# QA gate ${pass ? 'PASSED ✅' : 'FAILED ❌'}${quick ? ' (quick)' : ''}${recheck ? ' (recheck)' : ''}${only ? ` · only ${only}${states ? ' + states' : ''}` : ''} — ${new Date().toISOString()}`,
  '',
  '| Step | Result | Time |',
  '|---|---|---|',
  ...results.map((r) => `| ${r.name} | ${r.ok ? 'pass' : '**FAIL**'} | ${r.seconds}s |`),
  '',
  ...results.filter((r) => !r.ok).flatMap((r) => [`## ${r.name} — output`, '', '```', r.tail, '```', '']),
  read('audit.md') && `---\n${read('audit.md')}`,
  read('coverage.md') && `---\n${read('coverage.md')}`,
  read('static.md') && `---\n${read('static.md')}`,
  read('flows.md') && `---\n${read('flows.md')}`,
  read('pixel.md') && `---\n${read('pixel.md')}`,
  read('spec.md') && `---\n${read('spec.md')}`,
]
  .filter(Boolean)
  .join('\n');
writeOut('SUMMARY.md', summary);
console.log(
  `\n${pass ? 'QA gate PASSED' : 'QA gate FAILED'} → ${path.relative(process.cwd(), path.join(OUT_DIR, 'SUMMARY.md'))}`,
);
process.exit(pass ? 0 : 1);
