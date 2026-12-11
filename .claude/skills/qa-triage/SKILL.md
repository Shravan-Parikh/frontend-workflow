---
name: qa-triage
description: Phase 6 of the Figma→React starter kit. Use when QA (or the developer) reports bugs on a kit-built app — to fix each one, and to turn every bug the gate missed into a new gate check or static rule so the same class of bug can't come back, here or in any app built from the kit.
---

# QA triage — fix the bug, then fix the gate

Bugs come in as `qa/bugs/*.md` / `qa/bugs.json` (format `kit/templates/BUG-FORMAT.md`), pasted text, or a QA report document.

For each bug:
1. **Reproduce** in the browser at the reported viewport/theme/language/role/scenario. If it doesn't reproduce, write what you tried and ask.
2. **Classify**: `fidelity` (differs from Figma), `layout` (scroll/overflow/overlap), `state` (missing/wrong state), `copy`, `behaviour/flow`, `data/API`, `a11y`, `perf`, `not a bug` (by design — cite DECISIONS), `design gap` (Figma doesn't say → designer question).
3. **Fix the cause**, preferring the shared component/shell/token so the whole class is fixed.
4. **Would the gate have caught it?**
   - Yes but it wasn't run / was ignored → process issue, note in PROGRESS.
   - No → **add a check**: a rule in `kit/gate/static-check.mjs`, a check in `kit/gate/audit.mjs` (add it to `SEVERITY`, and plant the bug in `selfTest()` so `npm run qa:selftest` proves it fires), a scenario in the mocks, a route/role/viewport in `qa/qa.config.json`, or a frame in `design-ref/frames.json`. If no automatic check is possible, add a line to the handoff QA focus list.
5. `npm run qa:gate` → pass. Commit `fix(<area>): <bug id> <summary>`.

Then write `qa/TRIAGE-<date>.md`: table of bug id → class → fix → gate change (or "manual"), and the count of bugs the gate missed. Every new gate check should also be proposed upstream to the starter kit (list them under "Kit improvements" so the team can copy them into the kit repo).
