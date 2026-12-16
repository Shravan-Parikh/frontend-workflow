---
name: fe-foundation
description: Phase 2 of the Figma→React starter kit. Use after both question rounds are answered, before building screens. Turns design-ref into tokens, fonts, assets, the app shell layout, roles, i18n, MSW mocks, routes and the QA config, then runs the quick gate.
---

# Foundation — everything screens share, done once and checked

Work through these in order; commit after each. All values from `design-ref/` and `docs/DECISIONS.md`.

## 1. Rename and clean
- `package.json` name, `index.html` title, `public/config.json` appName from `project.config.json`.
- Keep `src/features/items` only as a pattern reference until your first feature exists, then delete it with its i18n keys, mocks, route, nav entry and `qa.config.json` routes.

## 2. Tokens → `src/styles/theme.css`
From `design-ref/tokens-observed.json` (most-used first) and DECISIONS:
- Primitives (`--p-*`): the exact hex values used. Then map semantic tokens: page/surface/sunken backgrounds, border/border-strong, text fg/muted/subtle, primary/primary-hover/on-primary, danger/success/warning (+ `-solid` for filled buttons), focus. Add semantic tokens for anything else the design uses repeatedly (e.g. `--chart-1..n`, `--badge-*`, `--sidebar-bg`) — never a raw value in a component.
- Type scale: one `--text-*` per distinct Figma text style (size + line-height + weight via utility). Name by role (caption, body-sm, body, title, heading, display, + any extra like `kpi`).
- Radius, shadows, spacing tokens (`sidebar`, `topbar` widths/heights) from the specs.
- Dark block: from the designer's answer or derived (keep contrast ≥ 4.5:1 for text; the gate's axe check verifies).
- Fonts: `@fontsource/<family>` (install exact weights used) imported in `main.tsx`; set `--font-sans`. Devanagari fallback if Hindi is on. The template ships Inter 400–700: swap it if Figma uses another family. Naming a font in `--font-sans` without loading it is caught by the audit (`font-not-loaded`): computed styles still say the font's name, so `qa:measure` alone can't see it.

## 3. Assets and icons
- Copy needed files from `design-ref/assets/` to `src/assets/` (SVGs optimised, names in kebab-case). Logos as `<img>` with width/height.
- Map Figma icons to `lucide-react` (keep the map in `docs/DECISIONS.md`). Custom icons → SVG files imported as URLs/components, not inline JSX.

## 4. Shell
Rebuild `src/app/AppShell.tsx` to match the Figma shell exactly — for **every role's** nav (from the "menu open"/drawer/sidebar frames of each role: groups, icons, badges, expand chevrons), sidebar/topbar/bottom nav, widths, paddings, active states, user menu, logout confirm, offline/error pages if drawn — **keeping the scroll contract**: root `h-dvh overflow-hidden`, `<main data-scroll-root>` the only scroll area. Mobile/tablet behaviour per DECISIONS. Nav items in `src/app/nav.ts` with permission actions.

## 5. Auth and roles
- `src/features/auth/model/permissions.ts`: ROLES and PERMISSIONS for **every role in the design** (agreed matrix); a demo user per role; extend the test.
- Every login-related frame: login, profile/employee picker, forgot/reset, first-login, session expired — whatever Figma has.
- Login page per Figma (`data-fit` if it is one screen). Adapt `LoginSchema`/session shape to the real API; keep `fw.session` storage unless the developer said otherwise.

## 6. i18n
All copy from the specs into `en.json` (keys by feature: `orders.title`, …). `hi.json` (or other languages) gets the same keys — draft translations, mark the file header in DECISIONS as "needs native review". Numbers/dates via `formatNumber` / `Intl`.

## 7. API + mocks
- One `src/features/<feature>/api/*.ts` per resource, Zod schemas matching the API docs exactly (field names, nullability, enums). Map API → view models in `model/`.
- `src/mocks/handlers.ts` + `db.ts`: a handler per endpoint, realistic deterministic domain data (Indian names/plants/SKUs as fits — never Figma sample text), all scenarios: default, empty, error, slow, long-text, many-rows; 401/403 by role; 422 field errors for forms.
- Demo users per role in `src/mocks/db.ts`; mirror them in `qa/qa.config.json` → `auth.sessions`.

## 8. Routes, QA config, frame map
- `src/app/router.tsx`: one lazy route per screen in `docs/SCREENS.md`, `handle.titleKey`, `RequirePermission` per route.
- `qa/qa.config.json`: every route × each role that can open it; `deny` lists for roles that must not; `fit: true` for one-screen pages; viewports from the agreed devices.
- `design-ref/frames.json`: for every Figma frame that is a screen or a state, `{ frame, png, route, role, viewport, scale, theme, locale, scenario, open }` (see `kit/gate/pixel-diff.mjs`).

## 8b. Shared list/page building blocks
Before the first screen, build the pieces most screens share as shared UI (in `/__kit` with stress states), following the build-screen behaviour defaults: page bar with sticky toolbar, list with tappable items, load sentinel (infinite scroll), floating FAB, toast (`notify`, bottom, one at a time), confirm dialog, empty/error/skeleton states, URL state helper.

## 9. Check
`npm run typecheck && npm run lint && npm test && npm run qa:gate:quick`. Fix everything. Add any new shared component to `/__kit` with stress states. Update `PROGRESS.md`; move to `build-screen`.
