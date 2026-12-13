import { delay, HttpResponse } from 'msw';
import { DEMO_USERS } from './db';
import { getScenario, type Scenario } from './scenario';

/**
 * Shared helpers for every area's MSW handlers (src/mocks/areas/*.ts, collected by handlers.ts).
 * Paths are relative to config.json's apiBaseUrl: `api('/items')` → `/api/items`.
 * Match the real backend's envelope and error shape here once, not per area.
 */
export const api = (path: string) => `/api${path}`;

export const fail = (status: number, code: string, extra: Record<string, unknown> = {}) =>
  HttpResponse.json({ code, ...extra }, { status });

/** The caller's session, or a 401 / 403 Response. `roles` = who may call this endpoint. */
export function authed(request: Request, roles?: readonly string[]) {
  const header = request.headers.get('authorization') ?? '';
  const session = DEMO_USERS.find((u) => header === `Bearer ${u.session.token}`)?.session;
  if (!session) return fail(401, 'unauthorized');
  if (roles && !roles.includes(session.user.role)) return fail(403, 'forbidden');
  return session;
}

export const isResponse = (v: unknown): v is Response => v instanceof Response;

/**
 * Scenario gate for reads: `?msw=slow` waits 3 s, `?msw=error` answers 500.
 * Mutations use `mutationGate()`: the error scenario only breaks reads, so flows stay testable.
 */
export async function gate(): Promise<Response | null> {
  const s = getScenario();
  await delay(s === 'slow' ? 3000 : 150);
  if (s === 'error') return fail(500, 'server');
  return null;
}
export async function mutationGate(): Promise<void> {
  await delay(getScenario() === 'slow' ? 1500 : 200);
}

export const scenario = (): Scenario => getScenario();

/**
 * Rows for the current scenario: empty → [], long-text → every text field stretched,
 * many-rows → repeated to `count` rows with unique ids. Pass `long` / `many` to override.
 */
export function scenarioRows<T extends Record<string, unknown>>(
  rows: T[],
  opts: { long?: (rows: T[]) => T[]; many?: (rows: T[]) => T[]; count?: number; idKey?: keyof T } = {},
): T[] {
  const s = getScenario();
  if (s === 'empty') return [];
  if (s === 'long-text') return (opts.long ?? stretch)(rows);
  if (s === 'many-rows') return (opts.many ?? ((r) => repeat(r, opts.count ?? 1000, opts.idKey)))(rows);
  return rows;
}

const LONG = ' with an unusually long description that keeps going to stress narrow layouts';
const TEXT_KEY = /name|title|description|comment|reason|note|label|remarks/i;
export function stretch<T extends Record<string, unknown>>(rows: T[]): T[] {
  return rows.map((r) => {
    const out: Record<string, unknown> = { ...r };
    for (const [k, v] of Object.entries(r)) if (typeof v === 'string' && TEXT_KEY.test(k)) out[k] = v + LONG;
    return out as T;
  });
}

/**
 * Keys that look like identifiers (React keys, route params, codes shown as ids): `id`, `*Id`,
 * `*_id`, `*Code`, `*_code`, `code`, `*No`, `*_no`, `*Num`, `*_num`, `uuid`, `key`, `slug`, `ref`.
 */
const ID_KEY = /^(id|uuid|key|slug|ref|code|.*(_id|Id|_code|Code|_num|Num|_no|No|_ref|Ref))$/;

/**
 * Repeat rows to `count` (many-rows). EVERY id-like field of a copy gets a suffix (strings `-<n>`,
 * numbers `+ n * 1e6`), not just `idKey`: a list keyed by another field (code, transferNo …) would
 * otherwise render duplicate React keys and open the wrong record.
 */
export function repeat<T extends Record<string, unknown>>(rows: T[], count: number, idKey?: keyof T): T[] {
  if (!rows.length) return rows;
  return Array.from({ length: count }, (_, i) => {
    const base = rows[i % rows.length] as T;
    if (i < rows.length) return base;
    const copy = Math.floor(i / rows.length);
    const out: Record<string, unknown> = { ...base };
    for (const k of Object.keys(out)) {
      if (k !== idKey && !ID_KEY.test(k)) continue;
      const v = out[k];
      if (typeof v === 'string') out[k] = `${v}-${copy}`;
      else if (typeof v === 'number') out[k] = v + copy * 1_000_000;
    }
    return out as T;
  });
}

/** Offset paging: `?offset=&limit=` → `{ items, total, offset, limit }`. */
export function paged<T>(request: Request, rows: T[], defaultLimit = 50) {
  const url = new URL(request.url);
  const offset = Math.max(0, Number(url.searchParams.get('offset') ?? 0) || 0);
  const limit = Math.max(1, Number(url.searchParams.get('limit') ?? defaultLimit) || defaultLimit);
  return HttpResponse.json({ items: rows.slice(offset, offset + limit), total: rows.length, offset, limit });
}

/** Case-insensitive server search (`?q=`) over the given fields: every identifier shown in the row. */
export function searched<T extends Record<string, unknown>>(
  request: Request,
  rows: T[],
  fields: (keyof T)[],
): T[] {
  const q = (new URL(request.url).searchParams.get('q') ?? '').trim().toLowerCase();
  if (!q) return rows;
  return rows.filter((r) =>
    fields.some((f) =>
      String(r[f] ?? '')
        .toLowerCase()
        .includes(q),
    ),
  );
}
