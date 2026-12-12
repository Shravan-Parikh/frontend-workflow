---
name: ask-developer
description: Phase 1b of the Figma→React starter kit. Use after the designer questions are written, to write the developer's question list (scope, roles, data rules, API status, validation, hosting) into docs/QUESTIONS-developer.md, wait for answers, and record decisions before building starts.
---

# Questions for the developer — scope, behaviour, data

Write `docs/QUESTIONS-developer.md` from `kit/templates/QUESTIONS-developer.md`. Numbered V1, V2 …, grouped, each with your proposed default. Only things the developer/product owner decides:

1. **Scope**: the default is **everything** — every screen in `docs/SCREENS.md`, every role/area found in the design, every flow end to end. Ask the developer to name anything to *drop*; never propose a smaller default (no "MVP: only the screen the link points at"). Also: each Figma page not pulled (from `file-index.json`) with your guess — old version / separate feature / design system — and which frames are old alternatives.
2. **Roles and permissions**: list each role (from `project.config.json` → `roles`) × each screen/action as a table with your proposed allow/deny. Login method (username+password, OTP, SSO), session length, what happens on 401.
3. **API** (blocking if both `api.docs` and `api.source` are empty — ask for the doc (OpenAPI, Postman, a written list) **or a path to an existing backend/frontend that already calls it**. "Go with defaults" does not settle this when a backend exists: mark it ⚠. Default only if there truly is no API yet: "I design a clean REST contract per area in `docs/api/`, mock it, and HANDOFF states the data layer is a placeholder"): for each screen, the endpoint you plan to use (from the API docs). Which endpoints exist today vs later? Base URL per environment. Pagination style (page/size vs cursor), sorting/filtering server-side or client-side, date/time zone, number and currency formats. Error response shape (for field errors). Any field in the design missing from the API, or vice versa.
4. **Data rules / validation** per form field: required, min/max, formats, units, allowed characters, uniqueness, dependent fields (e.g. min ≤ max). Default: what the design implies.
5. **Behaviour**: refresh/polling intervals per screen (default: lists refetch on focus, live screens every 10 s), real-time needs (WebSocket/SSE/WebRTC stream?), network-quality or heartbeat indicator, what happens when the connection drops mid-flow, file upload limits/types, exports (CSV/PDF), offline needs, confirmation before destructive actions, what's audited.
6. **Modes**: languages to ship (and who provides translations — default: Claude drafts Hindi, a native speaker reviews), dark mode required at launch?
7. **Devices**: target devices/browsers (tablet in a factory? kiosk?), minimum width (default 360px). Hardware the app talks to: camera capture (live `getUserMedia` with file-upload fallback — default), barcode/QR scanner (camera or keyboard-wedge), live video stream (protocol and URL), printers, PLC/IoT status. Each one gets a real implementation behind a mock, never a simulated-only screen; see `kit/recipes/devices.md`.
   Also **hosted demo**: service-worker mocks don't run in embedded browsers or some locked-down machines. Default: the demo build serves the same mock handlers from a small Node server (`npm run demo:serve`), so a shared link always works.
8. **Hosting** (from `project.config.json` → `hosting`, may be empty): localhost only for review, or the Prowiz demo VM (`kit/deploy/deploy-vm.sh`), or their own environment? Can be decided at handoff.

Mark questions where the default is **not** the complete/faithful option (it reduces scope, changes a Figma value, or invents a contract) with **⚠ needs a real answer** — "go with defaults" does not settle those; ask again for them specifically.

Present both files to the developer together, briefly: number of questions each, the 3–5 that block the most work, and the scope in one line ("N screens across roles A, B, C… — all of them unless you say otherwise"). Then **stop and wait**. Do not write app code until the developer says the answers are in (or says "go with defaults").

On answers: record them under each question and in `docs/DECISIONS.md`; update `src/features/auth/model/permissions.ts` plan, `PROGRESS.md`, and move to `fe-foundation`.
