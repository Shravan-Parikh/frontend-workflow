import type { RequestHandler } from 'msw';

/**
 * PER-AREA HANDLERS: each `src/mocks/areas/<area>.ts` exports `handlers: RequestHandler[]` and they
 * are collected here with import.meta.glob, so parallel builders add their own file and never edit
 * this one (routes work the same way: src/app/routes/<area>.tsx). Shared helpers: ./lib.ts.
 * Data files next to them (`<area>.data.ts`) export no handlers and are skipped.
 *
 * One handler per endpoint, every scenario handled. The same handlers serve dev (service worker),
 * the Node demo server (kit/deploy/demo-server.mjs) and tests.
 */
const modules = import.meta.glob<{ handlers?: RequestHandler[] }>('./areas/*.ts', { eager: true });

export const handlers: RequestHandler[] = Object.keys(modules)
  .sort()
  .flatMap((k) => modules[k]?.handlers ?? []);
