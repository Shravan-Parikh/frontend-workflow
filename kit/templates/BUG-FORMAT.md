# Bug format

One file per bug in `qa/bugs/<id>.md` (or the same fields in your tracker / `qa/bugs.json`).

```
id: QA-012
title: Filter chips overlap the search box on tablet
screen/route: /orders
role: planner
viewport: 768×1024 (iPad portrait)   theme: light   language: hi   scenario: default
steps:
  1. …
expected: (Figma frame link or rule)
actual:
severity: blocker | major | minor | cosmetic
screenshot: qa/bugs/QA-012.png
```
