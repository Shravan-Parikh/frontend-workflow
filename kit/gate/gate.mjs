#!/usr/bin/env node
/**
 * The QA gate — one command, all checks, one summary. Nothing goes to the developer or QA until it passes.
 *   npm run qa:gate            full gate (all viewports, themes, languages, scenarios)
 *   npm run qa:gate -- --quick  while building: 2 viewports, first theme and language, no scenarios
 *   npm run qa:gate -- --only /items   one route (passed to the audit)
 * Writes qa-report/SUMMARY.md (read this first) next to each check's own report.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { OUT_DIR, ROOT, loadConfig, parseArgs, writeOut } from './lib.mjs';

const args = parseArgs();
const quick = args.has('--quick');
const cfg = loadConfig();
const auditArgs = [];
if (quick) {
  const vps = Object.keys(cfg.viewports);
  const pick = [
    vps.find((v) => cfg.viewports[v].mobile) ?? vps[0],
    vps.includes('desktop') ? 'desktop' : vps.at(-1),
  ];
  auditArgs.push(
    '--viewports',
    [...new Set(pick)].join(','),
    '--themes',
    cfg.themes[0],
    '--locales',
    cfg.locales[0],
    '--no-scenarios',
  );
}
if (args.val('--only')) auditArgs.push('--only', args.val('--only'));

fs.rmSync(OUT_DIR, { recursive: true, force: true });
const steps = [
  ['Typecheck', 'npx', ['tsc', '-b', '--noEmit']],
  ['Lint', 'npx', ['eslint', '.', '--max-warnings', '0']],
  ['Unit tests', 'npx', ['vitest', 'run']],
  ['Parts merge', 'node', ['kit/merge-parts.mjs']],
  ['Static check', 'node', ['kit/gate/static-check.mjs']],
  ['Figma coverage', 'node', ['kit/gate/coverage.mjs', ...(quick || args.val('--only') ? ['--warn'] : [])]],
  ['Audit self-test', 'node', ['kit/gate/audit.mjs', '--selftest']],
  ['UI audit', 'node', ['kit/gate/audit.mjs', ...auditArgs]],
  ...(quick
    ? []
    : [
        ['Pixel diff', 'node', ['kit/gate/pixel-diff.mjs']],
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
  `# QA gate ${pass ? 'PASSED ✅' : 'FAILED ❌'}${quick ? ' (quick)' : ''} — ${new Date().toISOString()}`,
  '',
  '| Step | Result | Time |',
  '|---|---|---|',
  ...results.map((r) => `| ${r.name} | ${r.ok ? 'pass' : '**FAIL**'} | ${r.seconds}s |`),
  '',
  ...results.filter((r) => !r.ok).flatMap((r) => [`## ${r.name} — output`, '', '```', r.tail, '```', '']),
  read('audit.md') && `---\n${read('audit.md')}`,
  read('coverage.md') && `---\n${read('coverage.md')}`,
  read('static.md') && `---\n${read('static.md')}`,
  read('pixel.md') && `---\n${read('pixel.md')}`,
]
  .filter(Boolean)
  .join('\n');
writeOut('SUMMARY.md', summary);
console.log(
  `\n${pass ? 'QA gate PASSED' : 'QA gate FAILED'} → ${path.relative(process.cwd(), path.join(OUT_DIR, 'SUMMARY.md'))}`,
);
process.exit(pass ? 0 : 1);
