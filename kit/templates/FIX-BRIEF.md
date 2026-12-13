# Fix brief — one area, after the side-by-side audit (template)

> Copy to `docs/audit/FIX-BRIEF.md`; one fixer (subagent) per area, in parallel. Before starting them, turn each bug class the gate missed into a check (audit, static, flows) — the fixers then fix against the gate, and the class can't come back.

One fixer per area (often five or six) work **at the same time in the same folder**, one area each. Same ownership rules as `docs/BUILD-BRIEF.md` (read it: files you own, never edit generated or other areas' files, no commits, the dev port (vite.config.ts) only via the gate, `QA_OUT_DIR=qa-report/<area>`). Also read `CLAUDE.md` (*Actions and flows*) and `docs/DECISIONS.md` — record each rule the audit produced there first (A1, A2, …) so every fixer applies it across their whole area.

## Inputs
1. Your audit: `docs/audit/<audit file>.md` (rows with verdict *Bug in rebuild*, *Existing better*, and *Parity* rows where the existing app or Figma does something better). `docs/audit/SUMMARY.md` has the cross-role picture.
2. Full-gate run 1 errors for your routes: `docs/audit/gate-run1-audit.md` (section *Errors*; also read *Warnings* for your routes) and `docs/audit/gate-run1-pixel.md` (rows with status `error`).
3. Already fixed in shared code by the lead (don't redo): every mutation now uses `useSubmitMutation` (double taps send one request — keep any `disabled={isPending}` too); shared `Timeline` has Figma's filled-ring dots and dotted rail; shared `ErrorState` renders a 404 as "This record no longer exists" + Back (pass `backTo` with your list route); `?msw=empty` makes single-record GETs return 404.

## What to do
- Fix **every** *Bug in rebuild* row and every gate error/pixel error in your routes.
- Bring in every *Existing better* feature (the current app's behaviour that users have today), unless it contradicts Figma visually — then build it in the Figma style and note it in `docs/not-in-figma/<area>.md`.
- For *Parity* rows, apply the improvement the auditor suggests when it's cheap and clearly better.
- Apply the new rules across your whole area, not only where the audit saw them: D4 (cards below 1280), A2 (act on the opened record only), A3 (drafts survive refresh, no silent defaults), A4 (split panes scroll independently, actions always visible), A5 (44px hit areas), A9 (server-side filters/search over all fields shown), A10 (numbers never wrap mid-token).
- Search params the backend may not support: keep the mock and the API doc (`docs/api/endpoints.md` — you may append notes under a heading for your area) in step and flag it in your report.
- Gate `state-missing` on form/hub routes where an empty list is a normal state (e.g. a form's option list): either show a proper EmptyState for the screen (preferred when the screen is useless without data, e.g. "No materials set up for this plant") or set `"emptyOk": true` on that route in your `qa/parts/<area>.json` with a `"$why"` note. A form whose options fail to load (`?msw=error`) must show ErrorState with retry.
- Re-verify each fixed audit row yourself with Playwright against the dev server (`http://localhost:<dev port>`, started by the gate; if it's not running, run your quick gate first — never start another server or touch the demo or existing-app ports).

## Check before you report
1. `npm run parts`; `npx tsc -b --noEmit`; `npx eslint src/features/<area> --max-warnings 0`; `npm run qa:static`; `npx vitest run src/features/<area>`.
2. `QA_OUT_DIR=qa-report/<area> npm run qa:gate:quick -- --only /<route prefix>` → 0 errors.
3. Run the **full-gate scenarios** on your routes: `QA_OUT_DIR=qa-report/<area> node kit/gate/audit.mjs --only /<route prefix>` (full mode: every viewport incl. tablet + wide, both themes, every `?msw=` scenario) → 0 errors.
4. `QA_OUT_DIR=qa-report/<area> npm run qa:pixel -- --only "<V9 / Area>"` and `"<V8 / Area>"` → no frame over 12%; fix real layout differences over 3%.
5. Unit tests for the logic you touched (draft restore, selection, validation).

## Report (under 300 words)
Per audit row: fixed / brought in / not done (why). Gate + pixel numbers. Shared-UI changes you need from the lead (don't edit `src/shared` yourself). Anything for the designer/developer.
