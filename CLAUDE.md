# Prowiz Figma → React starter kit

You are building a production frontend from a Figma design (or an HTML prototype) in **one pass**, so the developer and QA find as little as possible. Target: from setup to a QA-ready build in under 48 working hours, assuming the designer and developer reply quickly.

The whole process is below. Do the phases **in order**. **Do not write app code before both question rounds (Phase 1) are answered.** Each phase has a skill in `.claude/skills/` with the detail: load it when you start that phase.

## Where things are

| Path | What |
|---|---|
| `project.config.json` | Written from `setup.html`: app name, Figma links, prototype, API docs, roles, modes, hosting. Source of truth for scope inputs. |
| `PROGRESS.md` | **Your log.** Phase, status, timestamps, open questions, decisions. Update it at the end of every step. Read it first when resuming. |
| `design-ref/` | Everything taken from Figma: `inventory.json`, `frames/*.json` (measured specs), `png/` (2x exports), `tokens-observed.json`, `flows.json`, `assets/`, `frames.json` (frame → route map for pixel diff). |
| `docs/` | `QUESTIONS-designer.md`, `QUESTIONS-developer.md` (+ answers), `SCREENS.md` (screen → route → states → roles), `DECISIONS.md`, `HANDOFF.md`. |
| `src/` | The app. Template already has the shell, auth, i18n, theme, shared UI, mocks and one example feature (`items`) to copy and then delete. |
| `qa/qa.config.json` | Routes, roles, viewports, themes, languages, scenarios for the gate. Keep in step with the router. |
| `kit/gate/` | The QA gate (incl. `coverage.mjs`: every Figma frame accounted for). `npm run qa:gate` (full, first time) / `npm run qa:gate:recheck` (every gate run after that: re-audits only what changed or failed) / `npm run qa:gate:quick` (while building). Reports in `qa-report/` (read `SUMMARY.md`). |
| `kit/figma/figma-pull.mjs` | `npm run figma:pull` — indexes the whole Figma file and pulls every frame on the linked page(s): specs/PNGs/tokens/flows via REST (needs `FIGMA_TOKEN` in `.env.local`). Resumable. `--scope link|page|file`, `--page "<name>"`, `npm run figma:index`. |
| `kit/merge-parts.mjs` | Big apps built in parallel: merges per-area i18n / QA routes / frame map / coverage parts (`npm run parts`). |
| `kit/templates/` | Question, report and handoff templates. |
| `kit/deploy/deploy-vm.sh` | Optional demo hosting on the Prowiz demo VM. |
| `kit/deploy/demo-server.mjs` | `npm run demo:serve` — production build + the same mock handlers in Node, no service worker. Use it for any shared demo link (embedded browsers block service workers). |
| `kit/compare/` | `npm run qa:compare` — crawl + API-stress the same routes on an existing app and the rebuild; `qa-report/compare/COMPARE.md`. `kit/compare/serve-static.mjs` serves an existing app's built `dist/` (SPA fallback) from a scratch copy. Run it at intake when there is one; the side-by-side audit (`side-by-side` skill) before handoff. |
| `kit/gate/flows.mjs` | Scripted end-to-end flows per role (`flows` in `qa/parts/*.json`): a double tap must send one request, the result must appear, a draft must survive a refresh. A gate step. |
| `kit/recipes/devices.md` | Camera, upload, live stream, polling, heartbeat, scanner: real implementation behind a mock. |

## The phases

0. **Intake** (`fe-intake`) — read `project.config.json`; pull Figma (`npm run figma:pull`, or the Figma MCP if connected); build the **complete frame inventory** and `docs/SCREENS.md` for **every role and every area**; list every state each screen needs. Nothing is "out of scope" unless the developer says so.
1. **Questions** — `ask-designer`, then `ask-developer`. One written list each, grouped, numbered, each with your proposed default so a "yes" is enough. Defaults are always the **complete** option (build everything, exact Figma values). Stop and wait for answers. Record answers in the same files and in `docs/DECISIONS.md`.
2. **Foundation** (`fe-foundation`) — tokens from `tokens-observed.json` into `src/styles/theme.css`, fonts, icons/assets, app shell layout matching Figma, roles/permissions, i18n keys, MSW handlers from the API docs, routes + `qa/qa.config.json`, `design-ref/frames.json`. Run `npm run qa:gate:quick`.
3. **Build** (`build-screen`) — **every** screen in `SCREENS.md`, all roles, one screen at a time (or one area per builder in parallel for big apps — `kit/templates/BUILD-BRIEF.md`), from its spec JSON, with every state and every flow end to end. After each screen: `npm run qa:gate:quick -- --only <route>` (includes its coverage states and mock scenarios) and fix until clean. Update `PROGRESS.md`. Phase 3 is not done while `npm run qa:coverage` shows a missing frame.
4. **Gate** (`qa-gate`) — `npm run qa:gate` (full) once, then `npm run qa:gate:recheck` after each round of fixes; it must pass with 0 errors, **including Figma coverage** (every frame built, or descoped by a recorded developer decision). Pixel diff every mapped frame. Fix, don't explain away.
4b. **Side by side** (`side-by-side`) — when an app exists today (`api.source`, a demo build, a URL): run it next to the rebuild and audit both **role by role, flow by flow** on phone, tablet portrait, **tablet landscape** and desktop (`kit/templates/AUDIT-BRIEF.md`). Every "existing better" row is brought in, every "bug in rebuild" fixed (`kit/templates/FIX-BRIEF.md`), and every bug class the gate missed becomes a gate check. The rebuild is never handed over while the current app does something better.
5. **Handoff** (`handoff`) — `docs/HANDOFF.md`: how to run, demo users, what was built, what's mocked, known gaps, answers still pending. Ask the developer: localhost only, or host it? Developer feedback → fix → gate → then QA.
6. **QA loop** (`qa-triage`) — QA bugs arrive in `qa/bugs/`; fix each, and for each one the gate missed, **add a gate check** (or a static rule) so it can never come back. The same applies to side-by-side audit findings.

## Non-negotiable rules

**Scope — the whole design is the job** (enforced by the `coverage` gate step)
- A Figma link with a `node-id` is a pointer into the design, **not** the scope. `figma:pull` indexes the whole file (`design-ref/file-index.json`) and pulls every frame on the linked page(s). Every role, every area, every frame on those pages is in scope.
- Other pages of the file (older versions, WIP, design system) are listed for the developer to rule on; each one's fate goes in `docs/DECISIONS.md`.
- Scope only gets **narrower** by an explicit developer answer naming what to drop. "Go with defaults" never narrows scope, never removes a role, never leaves a "coming soon".
- Every frame in `design-ref/inventory.json` ends up in `design-ref/frames.json` (pixel) or `design-ref/coverage.json` (`route:` / `same-as:` / `component` / `not-a-screen: why` / `descoped: <decision id>`). `npm run qa:coverage` checks it.
- A screen isn't done until every action on it goes somewhere real: create → form → review → result, confirm dialogs, toasts, detail pages. No placeholder screens or "coming soon" (static check). A screen the flow needs but Figma lacks: build it from the design system and list it in `docs/NOT-IN-FIGMA.md` for the designer.

**Fidelity — measure, never guess**
- Every size, spacing, colour, radius, font, shadow comes from `design-ref/frames/*.json` (or the Figma MCP). If a value isn't there, ask; don't eyeball a PNG. `node kit/figma/spec-tree.mjs <spec> <depth>` prints a frame's layout tree; `node kit/figma/spec-fills.mjs <spec>` its colours.
- Ship the exact Figma colours. If one fails contrast, it becomes a designer question — never change it silently.
- Copy comes from Figma, word for word, into `src/shared/i18n/messages/en.json`. Figma sample text (Olivia Rhye, untitledui, lorem ipsum, john doe, @example.com) is never shipped — ask the designer for real copy or use neutral realistic data in mocks.
- Use `npm run qa:measure -- <route> "<selector>"` to compare built values with the spec, number by number, for every screen. The full gate's **spec check** (`npm run qa:spec`) does it for every Figma text on every pixel-mapped frame: size, weight, line height and colour must match (error), position within 8 px and copy word for word (warnings — read them).
- The pixel diff is a backstop, not the proof: dark designs hide wrong cards, panels and overlays from it. Thresholds are tight (warn > 1 %, error > 2.5 %) and every mapped frame is also compared in the other theme against its light/dark twin. Mask live data (`mask`) or give the frame a scenario with Figma's own records.
- Fonts are loaded for real (`@fontsource/<family>` imported in `main.tsx`, the weights Figma uses). Naming a font in `--font-sans` is not loading it: computed styles still report the name (gate: `font-not-loaded`).
- Shared components (sheet, dialogs, filter panel, cards, buttons) are measured once against their Figma design-system frames (`component` entries) before screens use them: a wrong shared title size repeats on every screen (RM-PM run 5).
- `same-as:` only for a frame that really looks the same (light/dark twin, exact copy). A frame with a different name is a different state: build it (`route:…?state=`), or write `same-as:<slug> — <why it looks the same>` (gate error otherwise).
- Build every frame in the inventory. A frame you skip is a bug QA will file.

**Layout — the scroll contract** (enforced by the gate)
- The shell (`src/app/AppShell.tsx`) is exactly one screen tall; `<main data-scroll-root>` is the one scroll area. Pages never add page-level scroll.
- Never use `h-screen`, `w-screen`, `100vh`, `100vw`, `min-h-screen`. Inside the shell use `h-full`, `min-h-0`, `flex-1`.
- Wide content (tables, charts, timelines) scrolls inside its own `overflow-x-auto` box. The page never scrolls sideways at 360px.
- Fit-to-screen pages (login, kiosk, dashboards designed as one screen) get `data-fit`, and must not scroll at any viewport in `qa.config.json`.
- Every flex/grid child holding text gets `min-w-0`; long text uses `<Truncate>` (with title) or wraps on purpose. Fixed widths only where Figma has them.
- Dialogs: the shared `Dialog` (body scrolls, header/footer stay). The overlay type is what the Figma frame draws at that size: bottom sheet, centred dialog, side drawer or full screen (`variant`). The gate compares each `?open=` state with its frame (`overlay-type`). A kit default that differs from Figma (sheet on phones, a date-range row, stacked buttons) is a designer question, never applied silently.
- Page chrome: the shared `Page` (app bar / top bar / docked footer slots) — never a page-level header of your own.
- Every dialog, menu, drawer and popover opens from the URL (`?open=<name>`) and every demo state shows with `?state=<name>` (`useQaOpen` / `qaState` in `src/shared/qa`), so the gate can check each one at the viewport its frame was drawn for.

**Tokens only** (enforced by `static-check`)
- Colours, type sizes, radii, shadows are semantic tokens in `src/styles/theme.css`. Stock Tailwind colours don't exist in this theme; raw hex/rgb and arbitrary `[..px]` values fail the gate. Add a token instead.
- A token name lives in one namespace only: `--text-page` (size) next to `--color-page` (colour) makes `text-page` ambiguous (RM-PM run 4: every desktop title was invisible). Static check `token-namespace-clash`.
- Project tokens may reuse stock names (`--color-neutral`); the static check reads `theme.css` and allows them.
- Dark mode = the `[data-theme='dark']` token block, never `dark:` classes. Language switch must not move the header/nav (fixed-width controls).

**States** — every data screen has: loading (Skeleton), empty (EmptyState), no-search-results, error with retry (ErrorState), access denied, and long text / many rows that still look right. Use the shared components in `src/shared/ui/states.tsx`; the gate checks them via mock scenarios (`?msw=empty|error|slow|long-text|many-rows`). A failed load **never** shows EmptyState ("nothing to do" while the server is down) and ErrorState always gets `onRetry` — both are gate errors. The app never boots blank: `src/main.tsx` catches boot failures (mocks, config, chunks) and shows `bootFailure.ts`; the gate boots once with service workers blocked.

**Data**
- All API calls go through `src/shared/lib/http.ts` with a Zod schema. Errors map to `errors.<code>` messages — raw error text never reaches the screen.
- **Real API first**: if a backend or an existing frontend exists (`api.source`), its endpoints and fields are the contract: read them at intake into `docs/api/endpoints.md`, never design a parallel one. No doc and no source → a blocking developer question.
- **API doc**: no doc in `project.config.json` → `api.docs` is a blocking developer question. If the developer says build without it, design one REST contract, write it to `docs/api/<area>.md`, keep each feature's endpoints + Zod schemas in one `api/*.ts`, and say plainly in HANDOFF that the data layer is a placeholder to swap.
- Mock lifecycles keep every record somewhere: a partly received, escalated or rejected record shows in a list with its true status (RM-PM run 5: an escalated return vanished from every warehouse list; a GSO rejection read "Resolved"). Write the status → list/label table in the feature's `model/` and test it.
- Times and dates show in the project's time zone (`src/shared/lib/dates.ts`, `timeZone`), as Figma writes them ("10:42 AM", not "05:42 am").
- Every endpoint gets an MSW handler (in `src/mocks/handlers.ts`) built from the API docs, covering all scenarios, so the app runs end to end with no backend. Mock data is realistic for the domain, deterministic, and never Figma sample text.
- Server state = TanStack Query; forms = React Hook Form + Zod (messages are i18n keys); URL state (filters, tabs, page) in search params.

**Actions and flows** (from the DigiScrapyard side-by-side audit — each was a release blocker; enforced by lint, static check, audit and `flows`)
- **One request per submit.** Every mutation uses `useSubmitMutation` (`src/shared/api/mutation.ts`); raw `useMutation` is a lint error. Disabling a button on `isPending` is not enough — the second tap lands before the re-render.
- **Act on the record the user opened.** Never `?? rows[0]` (static `selection-fallback`). A split view with no `?id` replaces the URL with the first row's id; actions use the URL id, loaded by id; if it's gone, say "already processed".
- **Every submit ends in a visible result** (result dialog, toast, or navigation) at every viewport — branches for phone steps must not return before the result renders (flows: `submit-no-result`).
- **Edit forms save what changed.** Compare against the loaded values; never rely on `formState.isDirty` read only at submit (flows: `submit-not-sent`).
- **Drafts survive a refresh** in multi-step flows (URL or sessionStorage), and a default (e.g. the sent quantity) never replaces what the user typed (flows: `draft-lost`).
- **Filters and search run on the server across all pages** and match every identifier shown in the row. Never filter only the loaded page.
- **Tablet landscape (1024×768) is a first-class size** for floor apps: lists show cards or tables whose key columns fit (audit `table-clipped`), titles stay readable (`title-truncated`), split views scroll each pane on its own and keep action bars (`data-qa="actions"`) on screen (`actions-offscreen`).
- **Numbers never wrap mid-token** (quantities, amounts, dates: nowrap + tabular figures). Tap targets get a 44px hit area even when Figma draws them smaller.
- A missing record (404) shows "This record no longer exists" as an empty state with Back (shared `ErrorState`), not an error to retry.
- Each role's main tasks are written as **flows** in `qa/parts/<area>.json` (`submit` = `data-qa="submit"`, result = `data-qa="result-dialog"`), so the gate runs them end to end on phone and desktop with a double tap.

**Code**
- TypeScript strict, no `any`, no `console.log`. Feature folders: `src/features/<feature>/{api,components,model}`; pages in `src/pages` are thin.
- Shared UI first: if two screens need it, it goes in `src/shared/ui` and into the `/__kit` gallery with its stress states.
- Hooks for the gate: `data-qa-open="<name>"` on triggers of dialogs/menus/drawers and `data-qa="<name>"` on what opens; `data-qa-form="<name>"` on forms. A state covered as `route:/x?state=<s>` must render `data-qa-state="<s>"` (and `?open=<d>` the `data-qa="<d>"` it opens): the gate opens each one. Parallel builders run the gate with `QA_OUT_DIR=qa-report/<area>` so reports don't overwrite each other. Roles that must not see a route go in its `deny` list in `qa/qa.config.json`.
- Keep `qa/qa.config.json` routes and `design-ref/frames.json` in step with the router.
- Every route inside the shell has an `errorElement` (static check): a page crash keeps the nav. The tab title comes from `project.config.json` → `app.name` (`npm run parts` writes it).

**Process**
- i18n with parts: `src/shared/i18n/messages/<lang>.json` is generated by `npm run parts` from `parts/<lang>/*.json`; never edit it directly (the merge refuses and names the keys).
- Memory: on a 16 GB machine run the full gate and browser auditors one after the other, never together; the audit picks its worker count from free memory.
- Update `PROGRESS.md` after every step (phase, what's done, gate result, time). It is how the work is resumed and reviewed.
- Before saying anything is done: run the gate and quote its result. Never claim a check passed without running it.
- When unsure about design intent, add it to the designer questions; about behaviour/data/scope, to the developer questions. Don't silently pick.
- Never ask for or handle passwords or tokens in chat. Credentials go in `.env.local` (git-ignored) by the developer. Never `cat`/print `.env.local` (check with `grep -c FIGMA_TOKEN .env.local`); the app and demo build never need it.
- Long runs stop (usage limits, crashes): keep `PROGRESS.md` exact enough that "read CLAUDE.md and PROGRESS.md and continue" resumes without redoing work; `figma:pull` resumes by itself.
- Commits: small, per screen. No AI attribution lines in commits or PRs.
