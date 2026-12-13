---
name: fe-intake
description: Phase 0 of the Figma→React starter kit. Use at the very start of a new app built from this kit, or when new Figma frames/links are added. Reads project.config.json, pulls Figma (REST script or Figma MCP) or an HTML prototype into design-ref/, builds the complete frame inventory and docs/SCREENS.md, and prepares the question rounds.
---

# Intake — know every frame before writing any code

Goal: a complete, checked list of every screen, state, dialog and flow the design contains — **for every role and every area of the file**, not just the frame a link points at — stored in the repo, so nothing is built from memory or skipped.

> Lesson (RM-PM run 1): the link pointed at one frame (the Shopfloor MRS list), intake treated that screen family as the whole job, "go with defaults" locked it in, and QA got 1 of ~170 screens. A link is where to look first, never the boundary of the job.

## 0. Start the log
Create `PROGRESS.md` from `kit/templates/PROGRESS.md` if it does not exist. Record the start time (`date -u`). Read `project.config.json`.

## 1. Get the design into `design-ref/`
Pick the first that works and note which in `PROGRESS.md`:

**A. Figma REST (preferred — complete and cheap):** if `.env.local` has `FIGMA_TOKEN` (check with `grep -c FIGMA_TOKEN .env.local`, never print it), run `npm run figma:pull` **in the background** (a large file is 1,000+ frames and can take an hour; it saves as it goes and resumes if rerun). It writes `design-ref/file-index.json` (every page → section → frame of the whole file) and pulls every frame on the page(s) holding the linked nodes. Don't wait idle: read `file-index.json` (ready within minutes) and start the inventory from frame names while specs and PNGs arrive. If the developer later brings another page into scope: `npm run figma:pull -- --page "<name>"`. If not, ask the developer to create a token (Figma → Settings → Security → Personal access tokens, scope *File content: read*) and add `FIGMA_TOKEN=...` to `.env.local` themselves. Never ask them to paste it in chat.

**B. Figma MCP:** if Figma MCP tools are available (e.g. `get_metadata`, `get_design_context`, `get_screenshot`, `get_variable_defs`), use `get_metadata` on each link to list frames, then for each frame save `get_design_context` output to `design-ref/frames/<slug>.json` (or `.md`) and `get_variable_defs` to `design-ref/tokens-observed.json`. Save screenshots to `design-ref/png/`. Write `design-ref/inventory.json` in the same shape the REST script uses (see `kit/templates/inventory.example.json`).

**C. HTML prototype** (`project.config.json` → `design.prototypeUrl` or a folder): open it in the browser, list every page/route and every interactive state (tabs, modals, drawers, menus, toasts). For each, capture: a screenshot at the prototype's design width into `design-ref/png/`, and a computed-style dump of the key elements (font, size, colour, padding, gap, radius, shadow) into `design-ref/frames/<slug>.json`. Prototype CSS variables → `tokens-observed.json`.

**D. Nothing works:** ask the developer for PNG exports of every frame at 2x into `design-ref/png/` and the Figma links' read access. Do not start building from a few screenshots.

The Figma prototype link (`/proto/`) and the design file are both useful: the prototype shows flows (`design-ref/flows.json`), the design file has the specs.

## 2. Decide what's in the design (all of it)
From `design-ref/file-index.json`:
- **Pages.** The page(s) holding the links are pulled. For every other page, say what it looks like (older version of the same screens? a separate feature like "MRN"? design system? WIP?) and put it in the developer questions with a default: *older version → skip; separate feature not on the current page → pull and build; design system → use for tokens/components*. Each page's fate ends up in `docs/DECISIONS.md` (the coverage gate checks it).
- **Roles and areas.** Sections and frame-name prefixes usually encode them (e.g. `SF-` Shopfloor, `WH-` Warehouse, `AD-` Admin, `D-` desktop). List every role/area you find, even if `project.config.json` → `roles` names fewer. **The roles in the design are in scope by default**; the developer may remove one, explicitly.
- **Families.** Group frames into screens: same screen at another size (mobile / desktop `D-`), another theme (light copies, often `-2`), another state (loading/empty/error/search/menu-open/dialog). Write down the naming conventions you found in `SCREENS.md`.

## 3. Build the inventory
From `design-ref/inventory.json`, write `docs/SCREENS.md` (template: `kit/templates/SCREENS.md`). One row per **screen**, grouping frames that are the same screen at different sizes or states:

| # | Screen | Route | Roles | Frames (mobile / tablet / desktop) | States shown in Figma | States NOT in Figma (we must still build) | Dialogs / drawers | Notes |

For every screen, list the states the design shows and the ones it's missing: loading, empty, no-search-results, error, access denied, long text, many rows, disabled/read-only, validation errors, success toast, offline/timeout. Missing ones become designer questions (or use the kit's shared states by default).

Also list:
- **Navigation**: sidebar/topbar/bottom nav items per role, from the frames and `flows.json`.
- **Components** seen more than once (buttons, inputs, tables, cards, badges, tabs, filters, pagination, date pickers, charts) → candidates for `src/shared/ui`.
- **Breakpoints**: which widths the frames exist at. If only desktop exists, mobile/tablet behaviour is a designer question.
- **Modes**: dark mode frames? other languages? RTL? From `project.config.json` → `modes`.
- **Assets**: logos, illustrations, images, custom icons (`design-ref/assets/`); everything else from lucide-react — map each Figma icon name to a lucide name, and list the ones with no match.
- **Fonts**: from `tokens-observed.json` → `fontFamily`.
- **Sample text** found in Figma (`tokens-observed.json` → `sampleTextFound`).
- **API**: read `project.config.json` → `api.docs` **and** `api.source` (an existing backend or frontend). If there is a source, read its routes/controllers or its `api/`/`services/` layer and write `docs/api/endpoints.md`: method, path, request and response fields (with nullability and enums), errors, auth. That list, not a contract you design, is what the Zod schemas and MSW handlers are built from (run 3 of RM-PM invented its API while a ~150-endpoint backend existed; most of its data layer would need rewriting). Also note what the existing app does that Figma doesn't show: polling, devices (camera, stream, scanner), heartbeat, business rules in its code — each becomes a developer question.
- **`api.source` branch**: check out (or `git -C <source> branch --show-current`) the branch `project.config.json` names before reading it, and warn in PROGRESS if it differs (DigiScrapyard run 1 read a different branch). Note the source's HEAD commit in `docs/api/endpoints.md`; if it moves during the run, re-read the changed files.

- **Existing app** (an `api.source` that is a frontend, or a hosted current version): if it runs locally, fill `qa/compare.config.json` from `kit/compare/compare.config.example.json` and run `npm run qa:compare -- --only crawl` on it. Its crashes, blank pages and scroll bugs are the baseline the rebuild must beat; its screens that Figma lacks go into SCREENS.md as developer questions.
- **API docs**: read the API docs in `project.config.json` → `api`. Map each screen's data to endpoints. List screens with no endpoint and endpoints with no screen, and fields the design shows that the API doesn't return (and vice versa).

Coverage check before moving on: every frame in `inventory.json` appears in `SCREENS.md` (as a screen, a state, a dialog, or "not a screen: <why>", e.g. components page, cover, old version). Print the count: `frames: N, mapped: N`, and per role/area: `screens: N`. Start `design-ref/coverage.json` now for frames that are `component` / `not-a-screen: …` / `same-as: …` — the build fills in the rest, and `npm run qa:coverage` shows what's left.

**Sanity check:** if the screen list covers only one role, one area, or a small fraction of the frames on the pulled page(s), stop — that's the run-1 failure. Re-read `file-index.json`.

## 4. Hand over to the question rounds
Update `PROGRESS.md` (phase 0 done, counts per role/area, time). Then load `ask-designer`.

## When an app exists today
Run it at intake (see the `side-by-side` skill, step 1) and write `docs/EXISTING-APP.md`: per role, every screen with its actions, fields, filters, search fields, exports, totals, validation rules and what happens after each submit. This is a build input next to Figma: the rebuild must do at least that (differences go to the developer questions). The DigiScrapyard run only compared at the end and found 28 places where the current app was better.
