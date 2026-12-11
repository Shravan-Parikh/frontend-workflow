import { delay, http, HttpResponse } from 'msw';
import type { Item } from '@/features/items/model/item';
import { db, DEMO_USERS } from './db';
import { getScenario } from './scenario';

/**
 * One handler per endpoint, every scenario handled. The same handlers serve dev, demo builds and tests.
 * Paths are relative to config.json's apiBaseUrl ("/api").
 */
const api = (path: string) => `/api${path}`;

const authed = (request: Request) => {
  const header = request.headers.get('authorization') ?? '';
  return DEMO_USERS.find((u) => header === `Bearer ${u.session.token}`)?.session ?? null;
};

async function scenarioGate() {
  const s = getScenario();
  if (s === 'slow') await delay(3000);
  else await delay(150);
  if (s === 'error') return HttpResponse.json({ code: 'server' }, { status: 500 });
  return null;
}

export const handlers = [
  http.post(api('/auth/login'), async ({ request }) => {
    await delay(200);
    const body = (await request.json().catch(() => ({}))) as { username?: string; password?: string };
    const user = DEMO_USERS.find((u) => u.username === body.username && u.password === body.password);
    if (!user) return HttpResponse.json({ code: 'unauthorized' }, { status: 401 });
    return HttpResponse.json(user.session);
  }),

  http.get(api('/items'), async ({ request }) => {
    const failed = await scenarioGate();
    if (failed) return failed;
    if (!authed(request)) return HttpResponse.json({ code: 'unauthorized' }, { status: 401 });
    const s = getScenario();
    const source: Item[] =
      s === 'empty' ? [] : s === 'long-text' ? db.longItems : s === 'many-rows' ? db.manyItems : db.items;
    const q = (new URL(request.url).searchParams.get('q') ?? '').toLowerCase();
    const items = q
      ? source.filter((i) => i.name.toLowerCase().includes(q) || i.code.toLowerCase().includes(q))
      : source;
    return HttpResponse.json({ items, total: items.length });
  }),

  http.post(api('/items'), async ({ request }) => {
    await delay(200);
    const s = authed(request);
    if (!s) return HttpResponse.json({ code: 'unauthorized' }, { status: 401 });
    if (s.user.role !== 'admin') return HttpResponse.json({ code: 'forbidden' }, { status: 403 });
    const body = (await request.json()) as Omit<Item, 'id' | 'status'>;
    if (db.items.some((i) => i.code.toLowerCase() === body.code.toLowerCase())) {
      return HttpResponse.json({ fieldErrors: { code: 'This code is already used' } }, { status: 422 });
    }
    const item: Item = { ...body, id: `item-${Date.now()}`, status: 'active' };
    db.items.unshift(item);
    return HttpResponse.json(item, { status: 201 });
  }),

  http.delete(api('/items/:id'), async ({ request, params }) => {
    await delay(200);
    const s = authed(request);
    if (!s) return HttpResponse.json({ code: 'unauthorized' }, { status: 401 });
    if (s.user.role !== 'admin') return HttpResponse.json({ code: 'forbidden' }, { status: 403 });
    db.items = db.items.filter((i) => i.id !== params.id);
    return new HttpResponse(null, { status: 204 });
  }),
];
