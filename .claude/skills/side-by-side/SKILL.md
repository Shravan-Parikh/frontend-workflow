---
name: side-by-side
description: Phase 4b of the Figma→React starter kit. Use when an app exists today (api.source, a demo build or a URL) and the rebuild passes the gate — or when the developer asks to compare the rebuild with the current app. Runs both apps next to each other, audits every role and flow on phone, tablet portrait, tablet landscape and desktop, fixes the rebuild until it is at least as good, and turns every missed bug class into a gate check.
---

# Side by side — the rebuild must beat the app users have today

The gate checks the rebuild against Figma and against itself. It can't see what the current app does better, or bugs that only show when a worker actually finishes a task (DigiScrapyard run 1: the full gate was close to passing while a double tap created two transfers, Edit Material never saved, and a refreshed list made Scrapyard accept the wrong bag).

## 1. Run both apps (local only, ports the run owns)
- **Existing app:** prefer a build that already exists (e.g. the demo build the team deploys): copy it to a scratch folder and run `node kit/compare/serve-static.mjs <copy> <port>`. Otherwise copy its source to scratch (`git archive`) and build there. **Never build, run or write inside a read-only `api.source` folder.** Find its demo logins in its mock/seed code.
- **Rebuild:** `npx vite build --outDir qa-report/audit/dist` and serve it with a copy of `kit/deploy/demo-server.mjs` whose `DIST` points there (so it doesn't collide with the gate's `dist/`), on the run's demo port.
- Smoke test both with one Playwright login + screenshot before starting auditors.

## 2. Audit, one role per auditor (parallel subagents)
Fill `kit/templates/AUDIT-BRIEF.md` into `docs/audit/BRIEF.md`. Each auditor drives both apps through every screen and flow of its role at 390×844, 768×1024, **1024×768** and 1440×900, dark + light; forces errors/empty/slow/long text on the rebuild with `page.route`; reads the existing app's source where its mock can't be forced; writes `docs/audit/<role>.md` (verdict per row: Rebuild better · Parity · Existing better · Bug in rebuild · Bug in existing, with severity, fix and file). Auditors only read and screenshot — no app edits. They share the rebuild's in-memory data: tell them to create their own test records. Each auditor gets its own scratch folder (`qa-report/audit/<role>/scripts/`), never the project root. Serve the rebuild with `npm run demo:serve` (its `?msw=` / `?state=` / `?open=` work there). Don't run auditors while a full gate runs on a 16 GB machine.
Also run one **fidelity auditor**: DOM-vs-spec on 6–8 key screens, the overlay type of every dialog, light twins of screens with overlays, and whether any `same-as:` hides a different state.

## 3. Summarise
`docs/audit/SUMMARY.md`: verdict per role, counts, what's better in the rebuild, P0 (blocks release) / P1 / P2 fixes with files, designer/developer questions (answer with the complete default when unattended, record in DECISIONS). Spot-check the P0 claims in the code before reporting them.

## 4. Turn bug classes into checks, then fix
1. For every finding the gate missed, decide the class and add the check first — audit (`kit/gate/audit.mjs`, with a self-test fixture), static rule (`kit/gate/static-check.mjs`), lint, or a **flow** (`kit/gate/flows.mjs`). Record the rule in `docs/DECISIONS.md` (A1…) and in CLAUDE.md if it is general.
2. Fix shared causes yourself (`src/shared`), then fixers per area in parallel with `kit/templates/FIX-BRIEF.md` → `docs/audit/FIX-BRIEF.md`: every *Bug in rebuild*, every *Existing better* feature, cheap *Parity* improvements, gate errors in their routes.
3. Write each role's main tasks as flows (`qa/parts/<area>.json` → `flows`), `npm run qa:gate:recheck` to 0 errors.
4. **Re-audit the rows that were behind** on a fresh build (one agent, one browser): fixers' "done" is a claim, not a result (RM-PM run 5: 2 of 50 rows reported fixed were still behind). Update `SUMMARY.md` with the after state.

## 5. Report
Before/after counts per role, what was brought over from the existing app, new gate checks, anything still behind with the reason. Add what the kit was missing to `docs/KIT-FEEDBACK.md`.
