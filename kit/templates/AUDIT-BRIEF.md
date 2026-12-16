# Audit brief — rebuild vs the current app, one role (template)

> Copy to `docs/audit/BRIEF.md` and fill in the <…> parts. One auditor (subagent) per role, in parallel. Written after the DigiScrapyard run, where this audit found 38 rebuild bugs (5 release blockers) that the full gate had passed or never looked at.

Goal: find out, screen by screen and flow by flow, whether the rebuild (ours) is **at least as good as** the current app (<existing app name>) that users have today, and where it is worse. Audit only: **do not edit app code** (src/, kit/, qa/, design-ref/). You write only your report and your own scratch files, in `qa-report/audit/<role>/scripts/` — never the project root or another auditor's folder.

## The two apps (both local, both run on in-browser / in-Node mocks, no backend)
| | URL | Log in |
|---|---|---|
| **Existing** (<what build / commit>) | http://localhost:<port> | <demo logins per role> |
| **Rebuild** (production build + kit mocks: `npx vite build --outDir qa-report/audit/dist`, served by a copy of `kit/deploy/demo-server.mjs` with DIST pointed there) | http://localhost:<port> | <demo logins per role>. Its API is real HTTP, so use Playwright `page.route('**/api/**', …)` to force errors (500), empty lists, slowness and long text. |

Both apps keep data in memory: a full page reload resets the existing app; the rebuild's demo server resets on restart. Mock data differs between them on purpose — judge behaviour, not the sample rows. **Both apps implement the same Figma redesign** (V9 mobile / V8 desktop), so differences in layout, spacing, copy and behaviour are real findings: say which one matches Figma (`design-ref/frames/*.json`, `design-ref/png/*.png`, frame lists in `docs/screens/<area>.md`). The existing app's API is an in-browser axios adapter (no network), so its error/empty/slow behaviour can't be forced from Playwright: read its page source and mockApi for how it handles them, and say so in the report.

Existing app source (read only, for understanding behaviour — never edit, build or run anything there): <how to read it, e.g. `git show <commit>:<path>`>. Rebuild source: `src/features/<area>/`. Who uses it and on what devices: <context>.

## How to test
Drive both apps with Playwright scripts (node, `import { chromium } from 'playwright'` — run scripts from the project root so the package resolves, but keep the script files in your scratch folder). Viewports: phone 390×844, tablet portrait 768×1024, tablet landscape 1024×768, desktop 1440×900. Dark theme, and light where both apps have it. Save paired screenshots to `qa-report/audit/<role>/<step>-{existing,rebuild}-<viewport>.png` and look at them with the Read tool. The camera isn't available headless: use each app's manual / typed code path (rebuild mock QR string: `<plu>|<qty>`, e.g. take a PLU from the rebuild's item list; existing: read its QR scan page / mockApi for what it accepts).

For every screen and flow of your role, check and compare:
1. **Feature parity** — every action, field, filter, sort, search, export, view, detail in the existing app: does the rebuild have it? Anything the rebuild has that the existing lacks?
2. **Flows end to end** — complete each task in both (e.g. dispatch → it appears in the next role's list; reject → acknowledge). Steps, taps needed, what happens after success, back navigation, refresh mid-flow, deep link.
3. **Validation and errors** — empty/invalid input, over-limits, server error (rebuild via page.route), slow, empty lists, no results for a filter, long text, many rows.
4. **Factory-floor usability** — tap target sizes (≥44px), readability, one-handed reach of primary buttons, sticky actions, scroll behaviour, keyboard covering inputs, landscape tablet layout, loading feedback, accidental double submit.
5. **Visual quality and consistency** — alignment, overflow, clipping, consistency across screens; the rebuild follows the new Figma redesign, so a different look is expected — judge quality, not sameness.
6. **Correctness** — numbers, units, dates/times (IST), statuses, totals, what the next role sees.
7. **Speed** — time to first usable screen and per navigation (rough ms from Playwright).

## Report — `docs/audit/<role>.md`
- Verdict up top (2–3 lines): rebuild better / on par / behind, and the 3 biggest gaps.
- Table: `# | Screen/flow | Existing | Rebuild | Verdict (Rebuild better · Parity · Existing better · Bug in rebuild · Bug in existing) | Severity (high/med/low) | Fix (what to change, which rebuild file)`.
- A "Rebuild better" list and an "Existing better / missing in rebuild" list.
- Screenshot paths for every finding that needs one.
Keep it factual: what you did, what you saw. Your final reply to the lead: the verdict + counts per verdict + top 5 gaps, under 250 words.

Never restart, kill or rebuild the two servers, and never touch the gate's dev-server port (the QA gate is running there) or any other process. If a server is down, say so in your reply and stop.
