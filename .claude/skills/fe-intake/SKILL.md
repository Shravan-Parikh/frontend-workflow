---
name: fe-intake
description: Phase 0 of the Figma→React starter kit. Use at the very start of a new app built from this kit, or when new Figma frames/links are added. Reads project.config.json, pulls Figma (REST script or Figma MCP) or an HTML prototype into design-ref/, builds the complete frame inventory and docs/SCREENS.md, and prepares the question rounds.
---

# Intake — know every frame before writing any code

Goal: a complete, checked list of every screen, state, dialog and flow the design contains, stored in the repo, so nothing is built from memory or skipped.

## 0. Start the log
Create `PROGRESS.md` from `kit/templates/PROGRESS.md` if it does not exist. Record the start time (`date -u`). Read `project.config.json`.

## 1. Get the design into `design-ref/`
Pick the first that works and note which in `PROGRESS.md`:

**A. Figma REST (preferred — complete and cheap):** if `.env.local` has `FIGMA_TOKEN` (check with `grep -c FIGMA_TOKEN .env.local`, never print it), run `npm run figma:pull`. If not, ask the developer to create a token (Figma → Settings → Security → Personal access tokens, scope *File content: read*) and add `FIGMA_TOKEN=...` to `.env.local` themselves. Never ask them to paste it in chat.

**B. Figma MCP:** if Figma MCP tools are available (e.g. `get_metadata`, `get_design_context`, `get_screenshot`, `get_variable_defs`), use `get_metadata` on each link to list frames, then for each frame save `get_design_context` output to `design-ref/frames/<slug>.json` (or `.md`) and `get_variable_defs` to `design-ref/tokens-observed.json`. Save screenshots to `design-ref/png/`. Write `design-ref/inventory.json` in the same shape the REST script uses (see `kit/templates/inventory.example.json`).

**C. HTML prototype** (`project.config.json` → `design.prototypeUrl` or a folder): open it in the browser, list every page/route and every interactive state (tabs, modals, drawers, menus, toasts). For each, capture: a screenshot at the prototype's design width into `design-ref/png/`, and a computed-style dump of the key elements (font, size, colour, padding, gap, radius, shadow) into `design-ref/frames/<slug>.json`. Prototype CSS variables → `tokens-observed.json`.

**D. Nothing works:** ask the developer for PNG exports of every frame at 2x into `design-ref/png/` and the Figma links' read access. Do not start building from a few screenshots.

The Figma prototype link (`/proto/`) and the design file are both useful: the prototype shows flows (`design-ref/flows.json`), the design file has the specs.

## 2. Build the inventory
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
- **API**: read the API docs in `project.config.json` → `api`. Map each screen's data to endpoints. List screens with no endpoint and endpoints with no screen, and fields the design shows that the API doesn't return (and vice versa).

Coverage check before moving on: every frame in `inventory.json` appears in `SCREENS.md` (as a screen, a state, a dialog, or "not a screen: <why>", e.g. components page, cover, old version). Print the count: `frames: N, mapped: N`.

## 3. Hand over to the question rounds
Update `PROGRESS.md` (phase 0 done, counts, time). Then load `ask-designer`.
