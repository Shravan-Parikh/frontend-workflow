# Build brief — one area of <App>, built in parallel with the others

Copy to `docs/BUILD-BRIEF.md`, fill in the <…> parts, and give each builder (subagent) this file plus its area: role(s), Figma sections / frame prefixes, routes, permissions it may use.

## Read first
1. `CLAUDE.md` — project rules (scope, fidelity, scroll contract, tokens only, states, data, code).
2. `docs/DECISIONS.md` and any QA findings file — never repeat a rejected pattern.
3. `docs/SHARED-UI.md` — shared components with their props. Use them; never make a local copy. Need a change? Say so in your report.
4. The reference screens (built and gated by the lead): <list screen feature folders, e.g. src/features/<list-feature>/ (list), …/<form-feature>/ (form)>. Copy their structure.

## The design
- Specs `design-ref/frames/<slug>.json`, screenshots `design-ref/png/<slug>.png` (look with the Read tool; numbers come from the JSON). `node kit/figma/spec-tree.mjs <spec> 6` prints the layout tree; `node kit/figma/spec-fills.mjs <spec>` the colours. Text in the spec is the copy, word for word.
- Naming: <e.g. light copies end in -2; desktop frames start with D-; "…N · Menu — X active" = that role's drawer; "…S · Search" = search state>.
- Your frames: every frame in your sections in `design-ref/inventory.json`. Each is a screen, a state, a dialog, or a menu-open variant. **Build all of them.** Never start a Figma pull; never read or print `.env.local`.
- A screen the flow needs but Figma lacks → build it from the design system and list it in `docs/not-in-figma/<area>.md`.

## Done means, for every screen
- Pixel-faithful to the spec in every theme and size Figma has; exact copy; exact colours via tokens (add a token in both theme blocks if missing).
- Lists: sticky toolbar, tappable items (`data-qa="list"`), search/filter/view in the URL, infinite scroll, floating FAB where drawn, and all states (loading, empty, no results, error + retry, access denied, long text, many rows).
- Every action goes somewhere (forms → review → result, confirms, toasts, scan/upload). Nothing says "coming soon".
- Forms: RHF + Zod, i18n messages, `data-qa-form`; dialogs/menus: `data-qa-open` / `data-qa`.
- Data through `src/shared/lib/http.ts` with Zod; TanStack Query; mutations invalidate lists. API: <the doc, or: design a REST contract under /api/<area>/…, write it to docs/api/<area>.md>.

## Actions and flows (CLAUDE.md — each was a release blocker in DigiScrapyard)
- Mutations via `useSubmitMutation`; submit buttons `data-qa="submit"`; every submit ends in a visible result at every viewport (`data-qa="result-dialog"`).
- Selected record in the URL, actions by id, never `?? rows[0]`. Drafts survive a refresh. Edit forms compare with loaded values.
- Split panes scroll on their own; action bars `data-qa="actions"` stay on screen. Tablet landscape 1024×768: cards or fitted tables.
- Filters/search server-side over all pages and all shown identifiers. Numbers never wrap.
- Where an app exists today: open the same screens in it first and match or beat what they do.
- Write each main task of your area as a **flow** in `qa/parts/<area>.json` → `"flows": [...]` (see `kit/gate/flows.mjs`) and run `npm run qa:flows -- --only <area>`.

## Files you own (nothing else)
- `src/features/<your features>/**`, `src/pages/<area>/**`
- `src/app/routes/<area>.tsx`, `src/app/nav/<role>.ts` (if yours)
- `src/mocks/areas/<area>.ts` (+ `.data.ts`): a handler per endpoint, every scenario (`empty`, `error`, `slow`, `long-text`, `many-rows`), realistic deterministic domain data, never Figma sample text
- `src/shared/i18n/parts/<lang>/<area>.json` (your own namespace)
- `qa/parts/<area>.json` → `{ "routes": [ { "path", "role", "deny": [other roles] } ] }`, one per screen route
- `design-ref/frames-parts/<area>.json` → pixel map entries for frames reproducible by URL (+ scenario / open)
- `design-ref/coverage-parts/<area>.json` → `{ "<slug>": "route:/path" | "same-as:<slug>" | "not-a-screen: why" }` for **every other frame of your area**
- `docs/api/<area>.md`, `docs/not-in-figma/<area>.md`, `docs/screens/<area>.md`

Never edit generated files (`en.json`, `qa.config.json` routes, `frames.json`, `coverage.json`) or shared files. Do not commit.

## Check before you report
1. `npm run parts` — no ✗.
2. `npx tsc -b --noEmit` — your files clean.
3. `npx eslint <your paths> --max-warnings 0`; `npm run qa:static` — nothing in your files.
4. `npm run qa:coverage -- --warn` — no missing frame in your sections.
5. `QA_OUT_DIR=qa-report/<area> npm run qa:gate:quick -- --only /<area>` — coverage states and mock scenarios included; your own report folder, so parallel builders don't overwrite each other's audits.
6. Unit tests for model logic.
The lead runs the gate on everything at the end.

## Report (short)
Routes built and the frames each covers, frames you couldn't map and why, screens added that aren't in Figma, shared-UI gaps, anything unsure.
