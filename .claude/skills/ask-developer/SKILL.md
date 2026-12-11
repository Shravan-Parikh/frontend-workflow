---
name: ask-developer
description: Phase 1b of the Figma→React starter kit. Use after the designer questions are written, to write the developer's question list (scope, roles, data rules, API status, validation, hosting) into docs/QUESTIONS-developer.md, wait for answers, and record decisions before building starts.
---

# Questions for the developer — scope, behaviour, data

Write `docs/QUESTIONS-developer.md` from `kit/templates/QUESTIONS-developer.md`. Numbered V1, V2 …, grouped, each with your proposed default. Only things the developer/product owner decides:

1. **Scope**: confirm the screen list in `docs/SCREENS.md` (anything to skip or add?). Which frames are old versions or alternatives?
2. **Roles and permissions**: list each role (from `project.config.json` → `roles`) × each screen/action as a table with your proposed allow/deny. Login method (username+password, OTP, SSO), session length, what happens on 401.
3. **API**: for each screen, the endpoint you plan to use (from the API docs). Which endpoints exist today vs later? Base URL per environment. Pagination style (page/size vs cursor), sorting/filtering server-side or client-side, date/time zone, number and currency formats. Error response shape (for field errors). Any field in the design missing from the API, or vice versa.
4. **Data rules / validation** per form field: required, min/max, formats, units, allowed characters, uniqueness, dependent fields (e.g. min ≤ max). Default: what the design implies.
5. **Behaviour**: refresh/polling intervals, real-time needs, file upload limits/types, exports (CSV/PDF), offline needs, confirmation before destructive actions, what's audited.
6. **Modes**: languages to ship (and who provides translations — default: Claude drafts Hindi, a native speaker reviews), dark mode required at launch?
7. **Devices**: target devices/browsers (tablet in a factory? kiosk?), minimum width (default 360px).
8. **Hosting** (from `project.config.json` → `hosting`, may be empty): localhost only for review, or the Prowiz demo VM (`kit/deploy/deploy-vm.sh`), or their own environment? Can be decided at handoff.

Present both files to the developer together, briefly: number of questions each, the 3–5 that block the most work. Then **stop and wait**. Do not write app code until the developer says the answers are in (or says "go with defaults").

On answers: record them under each question and in `docs/DECISIONS.md`; update `src/features/auth/model/permissions.ts` plan, `PROGRESS.md`, and move to `fe-foundation`.
