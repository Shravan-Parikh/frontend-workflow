# Prowiz Figma → React starter kit

A folder you copy for every new frontend. It holds the app template **and** everything Claude Code needs to build it from Figma in one pass: the process, the rules, the skills, the question templates and an automated QA gate.

**Start: [START-HERE.md](START-HERE.md)** → open `setup.html`, paste the prompt into Claude Code.

## Why
Past apps needed many QA rounds for the same reasons: frames missed, values guessed, Figma sample text shipped, dark mode / Hindi / error states not built, pages that scroll twice or sideways, overlapping controls, prototype vs API conflicts. The kit removes each cause:

| Cause | Kit answer |
|---|---|
| Frames missed | `figma-pull` inventory + `SCREENS.md` coverage check (every frame mapped) |
| Values guessed | Measured specs per frame in `design-ref/frames/*.json`; `qa:measure` and `qa:pixel` compare the build with them |
| Questions found late | Two written question rounds (designer, developer) before any code |
| Scroll / overflow bugs | App shell scroll contract + static rules + browser audit at 6 sizes |
| Dark mode, languages | Token-only theme; gate runs every route in every theme and language, checks layout shift on switching |
| States missing | Shared state components + mock scenarios (`?msw=empty/error/slow/long-text/many-rows`) the gate opens |
| Sample text, raw errors | Static + DOM checks |
| QA misses repeat | Every missed bug becomes a gate check (`qa-triage`) |

## Stack
Vite · React 19 · TypeScript strict · React Router 7 · TanStack Query 5 · React Hook Form + Zod · Tailwind v4 (tokens only) · Radix Dialog · lucide-react · MSW · Vitest · Playwright + axe.

## What's in the folder
| | |
|---|---|
| `setup.html` | Form → start prompt + `project.config.json` |
| `CLAUDE.md` | Phases and non-negotiable rules for Claude |
| `.claude/skills/` | `fe-intake`, `ask-designer`, `ask-developer`, `fe-foundation`, `build-screen`, `qa-gate`, `handoff`, `qa-triage` |
| `src/` | Template app: scroll-contract shell, auth + roles, i18n (en/hi), light/dark theme, shared UI + states, MSW mocks, example `items` feature, `/__kit` stress gallery |
| `kit/figma/` | Figma REST pull |
| `kit/gate/` | QA gate: static check, browser audit (with self-test), pixel diff, measure, design diff |
| `kit/templates/` | PROGRESS, SCREENS, question lists, DECISIONS, HANDOFF, bug format |
| `kit/deploy/` | Demo VM deploy |
| `qa/qa.config.json` | What the gate covers |
| `design-ref/` | Figma output (filled per app) |

## Improving the kit
When an app's QA finds a bug class the gate missed, add the check here (with a planted case in `audit.mjs --selftest`) so every future app gets it.
