#!/usr/bin/env node
/**
 * Design diff — what changed in the UI since a git ref, in designer/QA terms: token values, copy
 * (per language), and class changes per component. Used for the handoff note ("what changed since
 * the last build you reviewed") and to spot unintended visual changes in a fix.
 * Usage: node kit/gate/design-diff.mjs [--since <ref>]   (default: the last tag starting with "review-", else HEAD~1)
 */
import { execSync } from 'node:child_process';
import { ROOT, parseArgs, writeOut } from './lib.mjs';

const args = parseArgs();
const sh = (c) => {
  try {
    return execSync(c, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
};
const since =
  args.val('--since') ?? (sh("git tag --list 'review-*' --sort=-creatordate | head -1") || 'HEAD~1');
if (!sh(`git rev-parse --verify ${since}`)) {
  console.log(`design-diff: ${since} not found (no git history yet) — skipped`);
  process.exit(0);
}
const diff = sh(`git diff ${since} -U0 -- src/styles src/shared/i18n/messages 'src/**/*.tsx'`);
const tokens = [],
  copy = [],
  classes = new Map();
let file = '';
for (const line of diff.split('\n')) {
  if (line.startsWith('+++ b/')) file = line.slice(6);
  else if (/^[+-](?![+-])/.test(line)) {
    const sign = line[0] === '+' ? 'now' : 'was';
    const body = line.slice(1).trim();
    if (file.endsWith('theme.css') && /--[\w-]+:/.test(body)) tokens.push(`${sign}: ${body}`);
    else if (file.includes('i18n/messages') && /":/.test(body))
      copy.push(`${file.split('/').pop()} ${sign}: ${body}`);
    else if (file.endsWith('.tsx')) {
      const cls = body.match(/className=["{`']([^"`'}]+)/)?.[1];
      if (cls) classes.set(file, [...(classes.get(file) ?? []), `${sign}: ${cls}`]);
    }
  }
}
const md = [
  `# Design changes since \`${since}\``,
  '',
  '## Tokens (styles/theme.css)',
  tokens.length ? tokens.map((t) => `- ${t}`).join('\n') : 'None.',
  '',
  '## Copy',
  copy.length ? copy.map((t) => `- ${t}`).join('\n') : 'None.',
  '',
  '## Styling by file',
  classes.size
    ? [...classes]
        .map(
          ([f, l]) =>
            `- \`${f}\`\n${l
              .slice(0, 12)
              .map((x) => `  - ${x}`)
              .join('\n')}`,
        )
        .join('\n')
    : 'None.',
  '',
].join('\n');
writeOut('design-diff.md', md);
console.log(md);
