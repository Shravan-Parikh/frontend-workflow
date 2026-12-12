# design-ref — the design, stored in the repo

Filled by `npm run figma:pull` (or the Figma MCP / prototype capture in `fe-intake`). Claude builds from these files, not from memory.

| File | |
|---|---|
| `inventory.json` | Every frame: id, page, name, size, viewport class, PNG, spec |
| `frames/<slug>.json` | Measured spec tree: layout (dir/gap/padding/alignment), sizes, colours, type, radius, shadows, text, components, prototype links |
| `png/<slug>.png` | 2x exports (git-ignored by default) |
| `tokens-observed.json` | Every colour / font / spacing / radius / shadow used, with counts, plus Figma sample text found |
| `flows.json` | Prototype links: element → destination frame |
| `assets/` | Image fills and nodes marked for export |
| `frames.json` | Frame → route/role/viewport/state map for `npm run qa:pixel` |
| `file-index.json` | Every page → section → frame of the whole Figma file (names, sizes) |
| `coverage.json` | Frames not pixel-mapped: `route:` / `same-as:` / `component` / `not-a-screen: why` / `descoped: <decision id>` (`npm run qa:coverage`) |
