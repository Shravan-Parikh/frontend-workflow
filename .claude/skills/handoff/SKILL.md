---
name: handoff
description: Phase 5 of the Figma→React starter kit. Use when the full QA gate passes, to write docs/HANDOFF.md, decide hosting with the developer (localhost or demo VM), take developer feedback, and prepare the build for QA.
---

# Handoff — developer first, then QA

## 1. Write `docs/HANDOFF.md` (template `kit/templates/HANDOFF.md`)
- How to run (`npm i && npm run dev` → http://localhost:5199), demo users per role (mock mode: username/`demo`), how to switch scenarios (`?msw=empty|error|slow|long-text|many-rows`), language and theme switches.
- Screens built (link to `SCREENS.md`), with any deviation from Figma and why (DECISIONS refs).
- Gate result: date, pass, number of page checks, pixel diff table, remaining warnings.
- What's mocked vs real API; env/config needed for the real backend (`public/config.json` → `apiBaseUrl`). If there was no API doc, say in the first lines that the contract (`docs/api/`) is a placeholder and connecting a backend means swapping each feature's `api/*.ts`.
- Coverage: the `qa-report/coverage.md` line (frames in scope, built, descoped with decision ids), screens per role, and `docs/NOT-IN-FIGMA.md`.
- Never include or print `.env.local`; the build doesn't need it.
- Open questions still unanswered (with the default used).
- A **QA focus list**: the 5–10 things a human should look at that the gate can't judge (visual polish vs Figma, copy tone, flows end to end, real-device feel, real API data).

## 2. Hosting
Ask the developer (if `project.config.json` → `hosting` is empty): review on their localhost, or host on the Prowiz demo VM? For the VM: `kit/deploy/deploy-vm.sh <slug>` (they run it; it needs their SSH key). It prints the URL `https://<slug>.13-205-197-229.sslip.io` and the Caddy block if the site is new. Never handle keys or passwords yourself.

## 3. Developer review loop
The developer tries it and writes feedback in chat or `qa/dev-feedback.md`. For each item: fix → add a gate check if it's a class of bug → `npm run qa:gate:recheck` → reply with what changed. Keep `PROGRESS.md` updated with the round number.

## 4. Ready for QA
When the developer approves: tag `git tag review-1` (the design-diff baseline), write the QA note: link/URL, demo users, scope, `docs/HANDOFF.md`, and where bugs go (`qa/bugs/` using `kit/templates/BUG-FORMAT.md`, or their usual tracker with the same fields). Then load `qa-triage` when bugs arrive.
