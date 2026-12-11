---
name: build-screen
description: Phase 3 of the Figma→React starter kit. Use for building or rebuilding any screen, dialog or flow from its Figma spec — one screen at a time, every state, measured against the spec, gated before moving on.
---

# Build one screen — spec in, gated screen out

Repeat for each row of `docs/SCREENS.md`, in the order of the flows (login → landing → main tasks).

## 1. Read before writing
- The screen's spec(s): `design-ref/frames/<slug>.json` for every frame of this screen (each size, each state, each dialog). Look at `design-ref/png/<slug>.png` for intent only; **numbers come from the JSON**.
- Its row in `SCREENS.md`, related answers in `DECISIONS.md`, its endpoints in the API docs, its flows in `flows.json`.
- What already exists in `src/shared/ui` — reuse first.

## 2. Build
- Feature folder `src/features/<feature>/{api,components,model}`; page in `src/pages/<Screen>Page.tsx` is a thin wrapper (permission + layout).
- Translate the spec tree directly: auto-layout `dir/gap/pad/main/cross` → `flex`/`grid` with token spacing; `sizing fill/hug/fixed` → `flex-1 min-w-0` / auto / fixed token width; text `font` → the type token; colours → semantic tokens. If a value has no token, add a token (never an arbitrary value).
- All text via `t()`, with keys added to every language file.
- All states: loading (Skeleton shaped like the content), empty, no results (when searchable), error + retry, access denied, long text (Truncate with title / wrap where the design wraps), many rows (table scrolls in its own box; pagination or virtualisation per DECISIONS).
- Forms: RHF + Zod schema in `model/`, every rule from DECISIONS, messages as i18n keys, server field errors mapped back to fields, submit disabled while pending, success toast + what happens next per flows. `data-qa-form`.
- Dialogs/drawers/menus: shared `Dialog`; trigger gets `data-qa-open="<name>"`, content `qa="<name>"`.
- Mobile/tablet per DECISIONS (tables → cards via `DataTable.mobileCard`, filters → sheet).
- Add MSW handlers for every endpoint used, with all scenarios.

## 3. Check against the spec — numbers, not eyes
1. `npm run qa:gate:quick -- --only <route>` → 0 errors.
2. `npm run qa:measure -- <route> "<selector>" … --viewport <figma width class>` for the header, key text styles, buttons, cards, table rows; compare each value with the spec JSON. Fix differences > 1px or any colour/font mismatch.
3. Map its frames in `design-ref/frames.json`, run `npm run qa:pixel -- --only <screen>`; open `qa-report/pixel/<frame>.diff.png` (red = different). Fix real differences (layout, sizes, missing elements, wrong copy); data differences are fine if the mock differs from Figma on purpose.
4. Check it in the browser yourself at 360, 768 and 1440 wide, light + dark, each language, each scenario (`?msw=empty` etc.).

## 4. Close the screen
- Update `qa/qa.config.json` (routes, roles, deny, fit), `SCREENS.md` (status ✅ + any deviations), `PROGRESS.md` (time, gate result).
- Commit: `feat(<feature>): <screen> screen` (no AI attribution lines).
