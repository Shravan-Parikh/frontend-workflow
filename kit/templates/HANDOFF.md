# Handoff — <App name>

## Run it
```
npm i
npm run dev        # http://localhost:5199 (mock API)
```
Demo users (mock mode, password `demo`): <role → username>
Scenarios: add `?msw=empty | error | slow | long-text | many-rows` to any URL (sticks for the tab; `?msw=default` to reset).
Hosted: <URL or "localhost only">

## Built
<n> screens — see docs/SCREENS.md. Deviations from Figma:
| Screen | Deviation | Why (ref) |
|---|---|---|

## QA gate
<date> — PASSED — <n> page checks (<viewports> × <themes> × <languages>), scenarios, roles, 404.
Pixel diff:
| Frame | Diff % |
|---|---|
Remaining warnings:

## Mocked vs real
| Area | Status |
|---|---|
Real backend: set `apiBaseUrl` in `public/config.json`; build with `npm run build` (no mocks).

## Open questions (defaults used)

## QA focus list (what the gate can't judge)
1.
