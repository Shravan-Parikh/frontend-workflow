---
name: qa-gate
description: Phase 4 of the Figma→React starter kit, and any time before saying work is done. Runs the full QA gate (typecheck, lint, tests, static rules, browser audit over every route × viewport × theme × language × scenario, pixel diff vs Figma, build), reads the report, fixes the causes and re-runs until it passes.
---

# QA gate — nothing goes to a human until it passes

1. `npm run qa:gate` (5–15 min on a full app, longer on big ones — set `auditWorkers` in `qa.config.json` to shard the audit; run in the background and wait). Read `qa-report/SUMMARY.md` first; details in `audit.md`, `static.md`, `pixel.md`.
2. Fix **causes**, not symptoms, shared component first: one finding usually appears on many routes/viewports (the report groups them and lists where it was seen). Fix in `src/shared/ui` or the shell when the same issue is on several screens.
3. Re-run only what you touched while fixing (`npm run qa:audit -- --only /route --viewports mobile-s,desktop`), then the full gate again at the end.
4. Allowed exceptions: none by default. If a finding is truly intended (e.g. a Figma-specified horizontal scroller), change the code so it reads as intended (own `overflow-x-auto` box, `data-adornment`, `qa-ignore: <rule> — <reason>` comment) and record it in `docs/DECISIONS.md`. Never weaken a check to pass.
5. Warnings: fix them too unless DECISIONS says otherwise; list remaining ones in the handoff.

## What it checks (so you can predict failures)
- **coverage**: every frame in `design-ref/inventory.json` is pixel-mapped (`frames.json`) or in `coverage.json` (`route:` / `same-as:` / `component` / `not-a-screen: why` / `descoped: <decision id>`); every unpulled Figma page is named in DECISIONS. Report: `qa-report/coverage.md`. Warn-only in the quick gate, error in the full gate.
- **static**: placeholder copy ("coming soon", "not implemented", TODO/TBD in en.json), `--breakpoint-*` in px, `h-screen/100vh`, stock/raw colours, arbitrary px, `dark:`, inline SVG, `console.log`, hard-coded JSX text, i18n key parity/unknown/unused, Figma sample text.
- **audit** (Playwright, DOM only): sideways scroll, stray/double/nested scroll, fit pages that scroll, pages that grow forever, overlapping or covered controls, text cut off/colliding, tap targets < 40px on touch sizes, broken images, black/blank media, `⟦missing.key⟧`, sample text, raw error text (`undefined`, `NaN`, `[object Object]`, `Failed to fetch`), console errors, failed requests, axe (WCAG 2.2 AA serious/critical), header/nav moving on language switch, layout moving on theme switch; list items that can't be tapped (`[data-qa=list]`), toolbar scrolling away (`[data-qa=toolbar]`), toasts not at the bottom / more than one (`[data-qa=toast]`), controls covered by a floating FAB even after scrolling; every `[data-qa-open]` dialog audited open; every `[data-qa-form]` submitted empty and with letters in number fields; every mock scenario shows the right state (`empty-state`, `error-state`, loading); `deny` roles see `access-denied`; 404 shows `not-found`.
- **audit, since the DigiScrapyard side-by-side audit**: tables needing sideways scroll (`table-clipped`, opt out per table with `data-qa-wide="why"`), squeezed page titles (`title-truncated`), action bars (`[data-qa=actions]`) off screen (`actions-offscreen`); viewport `tablet-landscape` 1024×768.
- **flows** (`kit/gate/flows.mjs`, `flows` in `qa/parts/*.json`): each role's main tasks run end to end on phone + desktop; the submit is double-tapped and must send exactly one mutating request (`double-submit`, `submit-not-sent`), a result must appear (`submit-no-result`), steps with `reload` must keep the draft (`draft-lost`). Report: `qa-report/flows.md`.
- **static, since the same audit**: `selection-fallback` (`?? rows[0]`), `raw-use-mutation`; stock-colour ignores colour names the project defines as tokens.
- **pixel**: each frame in `design-ref/frames.json` vs its Figma PNG (warn > 3%, error > 12%, or a page-height mismatch).

The checks themselves are tested: `npm run qa:selftest` and `node kit/gate/flows.mjs --selftest` must pass.

Record the final result (pass, counts, duration) in `PROGRESS.md` and in the handoff.
