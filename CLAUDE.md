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
| `kit/gate/` | The QA gate. `npm run qa:gate` (full) / `npm run qa:gate:quick` (while building). Reports in `qa-report/` (read `SUMMARY.md`). |
| `kit/figma/figma-pull.mjs` | `npm run figma:pull` — pulls frames/specs/PNGs/tokens from Figma via REST (needs `FIGMA_TOKEN` in `.env.local`). |
| `kit/templates/` | Question, report and handoff templates. |
| `kit/deploy/deploy-vm.sh` | Optional demo hosting on the Prowiz demo VM. |

## The phases

0. **Intake** (`fe-intake`) — read `project.config.json`; pull Figma (`npm run figma:pull`, or the Figma MCP if connected); build the **complete frame inventory** and `docs/SCREENS.md`; list every state each screen needs. Nothing is "out of scope" unless the developer says so.
1. **Questions** — `ask-designer`, then `ask-developer`. One written list each, grouped, numbered, each with your proposed default so a "yes" is enough. Stop and wait for answers. Record answers in the same files and in `docs/DECISIONS.md`.
2. **Foundation** (`fe-foundation`) — tokens from `tokens-observed.json` into `src/styles/theme.css`, fonts, icons/assets, app shell layout matching Figma, roles/permissions, i18n keys, MSW handlers from the API docs, routes + `qa/qa.config.json`, `design-ref/frames.json`. Run `npm run qa:gate:quick`.
3. **Build** (`build-screen`) — one screen at a time, from its spec JSON, with every state. After each screen: `npm run qa:gate:quick -- --only <route>` and fix until clean. Update `PROGRESS.md`.
4. **Gate** (`qa-gate`) — `npm run qa:gate` (full) must pass with 0 errors. Pixel diff every mapped frame. Fix, don't explain away.
5. **Handoff** (`handoff`) — `docs/HANDOFF.md`: how to run, demo users, what was built, what's mocked, known gaps, answers still pending. Ask the developer: localhost only, or host it? Developer feedback → fix → gate → then QA.
6. **QA loop** (`qa-triage`) — QA bugs arrive in `qa/bugs/`; fix each, and for each one the gate missed, **add a gate check** (or a static rule) so it can never come back.

## Non-negotiable rules

**Fidelity — measure, never guess**
- Every size, spacing, colour, radius, font, shadow comes from `design-ref/frames/*.json` (or the Figma MCP). If a value isn't there, ask; don't eyeball a PNG.
- Copy comes from Figma, word for word, into `src/shared/i18n/messages/en.json`. Figma sample text (Olivia Rhye, untitledui, lorem ipsum, john doe, @example.com) is never shipped — ask the designer for real copy or use neutral realistic data in mocks.
- Use `npm run qa:measure -- <route> "<selector>"` to compare built values with the spec, number by number, for every screen.
- Build every frame in the inventory. A frame you skip is a bug QA will file.

**Layout — the scroll contract** (enforced by the gate)
- The shell (`src/app/AppShell.tsx`) is exactly one screen tall; `<main data-scroll-root>` is the one scroll area. Pages never add page-level scroll.
- Never use `h-screen`, `w-screen`, `100vh`, `100vw`, `min-h-screen`. Inside the shell use `h-full`, `min-h-0`, `flex-1`.
- Wide content (tables, charts, timelines) scrolls inside its own `overflow-x-auto` box. The page never scrolls sideways at 360px.
- Fit-to-screen pages (login, kiosk, dashboards designed as one screen) get `data-fit`, and must not scroll at any viewport in `qa.config.json`.
- Every flex/grid child holding text gets `min-w-0`; long text uses `<Truncate>` (with title) or wraps on purpose. Fixed widths only where Figma has them.
- Dialogs: the shared `Dialog` (bottom sheet on mobile, body scrolls, header/footer stay).

**Tokens only** (enforced by `static-check`)
- Colours, type sizes, radii, shadows are semantic tokens in `src/styles/theme.css`. Stock Tailwind colours don't exist in this theme; raw hex/rgb and arbitrary `[..px]` values fail the gate. Add a token instead.
- Dark mode = the `[data-theme='dark']` token block, never `dark:` classes. Language switch must not move the header/nav (fixed-width controls).

**States** — every data screen has: loading (Skeleton), empty (EmptyState), no-search-results, error with retry (ErrorState), access denied, and long text / many rows that still look right. Use the shared components in `src/shared/ui/states.tsx`; the gate checks them via mock scenarios (`?msw=empty|error|slow|long-text|many-rows`).

**Data**
- All API calls go through `src/shared/lib/http.ts` with a Zod schema. Errors map to `errors.<code>` messages — raw error text never reaches the screen.
- Every endpoint gets an MSW handler (in `src/mocks/handlers.ts`) built from the API docs, covering all scenarios, so the app runs end to end with no backend. Mock data is realistic for the domain, deterministic, and never Figma sample text.
- Server state = TanStack Query; forms = React Hook Form + Zod (messages are i18n keys); URL state (filters, tabs, page) in search params.

**Code**
- TypeScript strict, no `any`, no `console.log`. Feature folders: `src/features/<feature>/{api,components,model}`; pages in `src/pages` are thin.
- Shared UI first: if two screens need it, it goes in `src/shared/ui` and into the `/__kit` gallery with its stress states.
- Hooks for the gate: `data-qa-open="<name>"` on triggers of dialogs/menus/drawers and `data-qa="<name>"` on what opens; `data-qa-form="<name>"` on forms. Roles that must not see a route go in its `deny` list in `qa/qa.config.json`.
- Keep `qa/qa.config.json` routes and `design-ref/frames.json` in step with the router.

**Process**
- Update `PROGRESS.md` after every step (phase, what's done, gate result, time). It is how the work is resumed and reviewed.
- Before saying anything is done: run the gate and quote its result. Never claim a check passed without running it.
- When unsure about design intent, add it to the designer questions; about behaviour/data/scope, to the developer questions. Don't silently pick.
- Never ask for or handle passwords or tokens in chat. Credentials go in `.env.local` (git-ignored) by the developer.
- Commits: small, per screen. No AI attribution lines in commits or PRs.
