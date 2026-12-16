---
name: build-screen
description: Phase 3 of the Figma→React starter kit. Use for building or rebuilding any screen, dialog or flow from its Figma spec — one screen at a time, every state, measured against the spec, gated before moving on.
---

# Build one screen — spec in, gated screen out

Repeat for **each row of `docs/SCREENS.md` — every role, every area** — in the order of the flows (login → landing → main tasks). Don't stop after the first role or area looks good; `npm run qa:coverage` says what's left.

**Big apps (roughly > 25 screens or > 2 roles):** after the foundation and the first screen of each kind (a list, a form, a detail) are built and gated as the reference, split the rest by area and build areas in parallel with subagents, each following `kit/templates/BUILD-BRIEF.md` (copy it to `docs/BUILD-BRIEF.md` and fill it in): each builder owns its own feature folders, route file, nav file, mock file and **parts** (`src/shared/i18n/parts/<lang>/<area>.json`, `qa/parts/<area>.json`, `design-ref/frames-parts/<area>.json`, `design-ref/coverage-parts/<area>.json`), never shared files; `npm run parts` merges them. You run the gate on the whole app afterwards.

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
- Dialogs/drawers/menus: shared `Dialog`; trigger gets `data-qa-open="<name>"`, content `qa="<name>"`. Pick the `variant` from the frame (sheet / centred / drawer / full screen) and its width from the spec; the gate's `overlay-type` check compares.
- IDs, quantities, amounts and dates never break mid-token: render wrapping text that holds them with `<KeepTokens text=…>` (gate: `token-wrapped`). Inputs keep room for their value next to a unit (`input-squeezed`).
- Mobile/tablet per DECISIONS (tables → cards via `DataTable.mobileCard`, filters → sheet).
- Add MSW handlers for every endpoint used, with all scenarios.
- **Every action goes somewhere** (as the frames and `flows.json` show): every card/row opens its detail; create/edit → form → review → result; destructive actions → confirm dialog → toast; camera/scan/upload flows included. A needed screen with no frame → build it from the design system, list it in `docs/NOT-IN-FIGMA.md`. Never "coming soon".

### Behaviour defaults (unless the design or DECISIONS says otherwise — each was a QA bug once)
- Lists: `data-qa="list"` on the element whose children are the items, and every item is a link/button (gate: `item-not-tappable`).
- List controls (tabs, filters, search, view toggle) are part of the sticky page bar, `data-qa="toolbar"` (gate: `toolbar-scrolls-away`).
- Long lists auto-load the next page when the end comes into view (`data-qa="load-sentinel"`), with a button fallback.
- A FAB floats over the content (`position: fixed`, `data-qa="fab"`) and the list has bottom padding so the last row scrolls clear of it — no solid band.
- Toasts: where the design puts them (default bottom-centre), one at a time, never over the app bar or a docked footer's buttons (`data-qa="toast"`, gate: `toast-position`, `covered-control`). A design that shows a top toast (e.g. offline) wins; record it in DECISIONS.
- Touch layouts hide the scroll-root scrollbar; desktop gets a thin one.
- Breakpoints in rem (static: `breakpoint-px`).
- Submits: mutations via `useSubmitMutation` (one request per double tap); submit buttons `data-qa="submit"`; every submit ends in a visible result at every viewport (`data-qa="result-dialog"` / toast / navigation). Write the screen's main task as a **flow** in `qa/parts/<area>.json` and run `npm run qa:flows -- --only <name>`.
- Selection: the selected record lives in the URL (`?id=`); never fall back to another row (static `selection-fallback`). Actions target the record the flow opened, loaded by id.
- Multi-step flows keep their draft across a refresh (URL / sessionStorage); never substitute a default for typed input.
- Edit forms: "nothing changed" is decided by comparing values with what was loaded, and shown next to Save.
- Split views: list and detail panes each scroll in their own box; the detail's action bar (`data-qa="actions"`) stays on screen.
- Tablet landscape 1024×768: cards (or a table whose key columns fit) — no sideways-scrolling tables (`table-clipped`), no squeezed titles (`title-truncated`).
- Filters/search on the server over all pages, matching every identifier shown. Numbers/amounts/dates never wrap mid-token.
- Where an app exists today: before building a screen, open the same screen in it and list what it does (actions, fields, filters, totals, exports, validation). The rebuild does at least that — differences go to DECISIONS.

## 3. Check against the spec — numbers, not eyes
1. `npm run qa:gate:quick -- --only <route>` → 0 errors (report in `qa-report/only-<route>/SUMMARY.md`; phone, 1024×768 and desktop). With `--only` it also runs the route's coverage states (`?open=` / `?state=`) at their frame's viewport and every `?msw=` scenario: without it, the first full gate finds them (RM-PM run 4: 88 errors the builders' quick runs could not see).
2. `npm run qa:measure -- <route> "<selector>" … --viewport <figma width class>` for the header, key text styles, buttons, cards, table rows; compare each value with the spec JSON. Fix differences > 1px or any colour/font mismatch.
3. Map its frames in `design-ref/frames.json`, run `npm run qa:spec -- --only <screen>` (every Figma text: size, weight, line height, colour, position, copy) and `npm run qa:pixel -- --only <screen>` (also its other-theme twin); open `qa-report/pixel/<frame>.diff.png` (red = different). Fix real differences (layout, sizes, missing elements, wrong copy); data differences are fine if the mock differs from Figma on purpose.
4. Check it in the browser yourself at 360, 768, **1024×768** and 1440 wide, light + dark, each language, each scenario (`?msw=empty` etc.).

## 4. Close the screen
- Update `qa/qa.config.json` (routes, roles, deny, fit), `SCREENS.md` (status ✅ + any deviations), `PROGRESS.md` (time, gate result, screens done / total).
- Account for **every** frame of the screen: pixel-mapped in `frames.json`, or `route:` / `same-as:` in `coverage.json`. A `route:` with `?state=<s>` needs the page to read `state` from the URL and render `data-qa-state="<s>"` on that state's root (`?open=<d>`: open the dialog with `data-qa="<d>"`); the gate fails otherwise. `npm run qa:coverage -- --warn` shows the count left.
- Commit: `feat(<feature>): <screen> screen` (no AI attribution lines).
