# Start here

## For the developer (5 minutes)
1. **Copy this folder** and rename it to your app (e.g. `hul-rm-pm-frontend`). Don't work inside the kit itself.
2. `npm install` (Node 24, see `.nvmrc`) and `npx playwright install chromium` once per machine.
3. **Open `setup.html`** in a browser (double-click it). Fill in the app name, Figma links, roles, modes. Hosting can stay empty.
4. **Figma access** (pick one in the form):
   - Token (recommended): Figma → Settings → Security → Personal access tokens → scope *File content: read*. Create `.env.local` in the folder with `FIGMA_TOKEN=<token>`. Never paste the token into Claude.
   - Or connect the Figma MCP in Claude Code.
   - Or export every frame as 2x PNG into `design-ref/png/`.
5. Click **Make the start prompt**, copy it, open Claude Code in the folder, paste.
6. Claude indexes the **whole** Figma file (a link to one frame is just a starting point — every role and screen on that page is built; other pages are listed for you to decide). Then it gives you **two question lists**: one to forward to the designer (`docs/QUESTIONS-designer.md`) and one for you (`docs/QUESTIONS-developer.md`). Answer them (or say "go with defaults" — defaults always mean *build everything, exact Figma values*; questions marked ⚠ need a real answer). Claude builds nothing before that.
7. Claude builds screen by screen, runs the QA gate, and hands over `docs/HANDOFF.md`. You review on localhost (or the demo VM), give feedback in chat, then send it to QA.
8. QA bugs → `qa/bugs/` (format in `kit/templates/BUG-FORMAT.md`) → tell Claude "triage QA bugs". Every bug the gate missed becomes a new gate check.

Progress is always in `PROGRESS.md`. To resume in a new Claude session: "Read CLAUDE.md and PROGRESS.md and continue."

## For Claude
Read `CLAUDE.md` (rules and phases). The phase skills are in `.claude/skills/`: `fe-intake` → `ask-designer` → `ask-developer` → `fe-foundation` → `build-screen` → `qa-gate` → `handoff` → `qa-triage`.

## Commands
| | |
|---|---|
| `npm run dev` | App on http://localhost:5199 with the mock API (`admin` / `user`, password `demo`) |
| `npm run figma:pull` | Index the whole Figma file and pull every frame on the linked page(s) — specs, PNGs, tokens, flows — into `design-ref/` (resumable; `-- --page "<name>"` adds a page) |
| `npm run qa:coverage` | Every Figma frame built / mapped / descoped-by-decision? (`qa-report/coverage.md`) |
| `npm run qa:gate:quick` | Fast gate while building (2 sizes, 1 theme, 1 language) |
| `npm run qa:gate` | Full gate: typecheck, lint, tests, static rules, browser audit, pixel diff, build → `qa-report/SUMMARY.md` |
| `npm run qa:audit -- --only /route` | Browser audit of one route |
| `npm run qa:measure -- /route "h1"` | Computed sizes/fonts/colours, to compare with the Figma spec |
| `npm run qa:pixel` | Screenshots vs Figma PNGs (`design-ref/frames.json`) |
| `npm run qa:design-diff` | What changed in tokens/copy/styling since the last review tag |
| `npm run build:demo` | Static build with the mock API inside (for demos) |
| `kit/deploy/deploy-vm.sh <id>` | Deploy the demo build to the Prowiz demo VM |
