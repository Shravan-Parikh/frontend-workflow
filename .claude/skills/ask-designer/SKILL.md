---
name: ask-designer
description: Phase 1a of the Figma→React starter kit. Use after intake to write the single list of questions for the designer (gaps, conflicts, missing states, responsive behaviour, sample text, assets) into docs/QUESTIONS-designer.md, and to record the answers.
---

# Questions for the designer — one list, answerable in one sitting

Write `docs/QUESTIONS-designer.md` from `kit/templates/QUESTIONS-designer.md`. Every question:
- is numbered (D1, D2 …) and grouped by screen, then "global";
- names the exact frame(s) (frame name + Figma node link `https://www.figma.com/design/<fileKey>/?node-id=<id with - instead of :>`);
- states **your proposed default** so "OK" is a full answer;
- is something only the designer can answer. Behaviour, data, scope and roles go to the developer list instead.

Always cover, where they apply:
1. **Missing states** per screen: loading, empty, no results, error, access denied, long text, very long numbers, many rows, disabled. Default: the kit's shared states styled with the design's tokens.
2. **Responsive**: frames that exist only at one width. How should tables, filters, side panels, multi-column forms, charts behave on mobile/tablet? Default: tables → cards under 768px, filters → bottom sheet, sidebar → drawer under 1024px.
3. **Conflicts**: the same component looking different between frames (sizes, colours, radius, spacing); text styles that are one-offs; colours that are almost the same (e.g. #1E1E1E vs #1F1F1F). Default: unify to the most used value in `tokens-observed.json`.
4. **Sample / placeholder text** and dummy data in frames (`sampleTextFound`), and copy that is missing (error messages, empty-state text, toasts, confirmation dialogs).
5. **Interactions not shown**: hover/pressed/focus states, what opens what (`flows.json` gaps), dropdown contents, date picker style, toasts position, what happens after save/delete.
6. **Modes**: dark mode and other languages (from `project.config.json`) — are there frames? If not, default: dark tokens derived from the palette; Hindi uses the same layout with Noto Sans Devanagari fallback and must fit (no truncation of labels in nav/buttons).
7. **Assets**: logos/illustrations not exportable, icons with no lucide match, fonts not on Google Fonts (licence/files).
8. **Scroll**: which areas scroll (whole page vs panel vs table), sticky headers/footers, fit-to-screen pages.

9. **Contrast**: Figma colours that fail WCAG AA. Default: ship the exact Figma colour and list it here; never change a colour without the designer's answer.
10. **Missing screens** the flows need but Figma lacks (detail pages, success states). Default: built from the design system and listed in `docs/NOT-IN-FIGMA.md`.

Keep it tight: no question whose answer is visible in the specs. Typically 10–30 questions.

When you finish, tell the developer the file is ready and that it can be sent to the designer as is. Then **immediately** load `ask-developer` (both lists can be answered in parallel). Don't start building.

When answers arrive (pasted in chat or written in the file): write each under its question as `**Answer:** …`, copy decisions into `docs/DECISIONS.md` (one line each, with D-number), and update `PROGRESS.md`. Unanswered questions after the developer says "go": use your stated default and mark it `(default used)` in DECISIONS.md.
