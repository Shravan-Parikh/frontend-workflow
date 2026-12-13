import { http, HttpResponse } from 'msw';
import type { Item } from '@/features/items/model/item';
import { db } from '../db';
import {
  api,
  authed,
  fail,
  gate,
  isResponse,
  mutationGate,
  paged,
  scenario,
  scenarioRows,
  searched,
} from '../lib';

/** Example area (delete with the items feature): paged list with server search, create, delete. */
export const handlers = [
  http.get(api('/items'), async ({ request }) => {
    const failed = await gate();
    if (failed) return failed;
    const s = authed(request);
    if (isResponse(s)) return s;
    const source: Item[] =
      scenario() === 'long-text' ? db.longItems : scenarioRows(db.items, { count: 1000 });
    return paged(request, searched(request, source, ['name', 'code']));
  }),

  http.post(api('/items'), async ({ request }) => {
    await mutationGate();
    const s = authed(request, ['admin']);
    if (isResponse(s)) return s;
    const body = (await request.json()) as Omit<Item, 'id' | 'status'>;
    if (db.items.some((i) => i.code.toLowerCase() === body.code.toLowerCase())) {
      return fail(422, 'validation', { fieldErrors: { code: 'This code is already used' } });
    }
    const item: Item = { ...body, id: `item-${Date.now()}`, status: 'active' };
    db.items.unshift(item);
    return HttpResponse.json(item, { status: 201 });
  }),

  http.delete(api('/items/:id'), async ({ request, params }) => {
    await mutationGate();
    const s = authed(request, ['admin']);
    if (isResponse(s)) return s;
    if (!db.items.some((i) => i.id === params.id)) return fail(404, 'not_found');
    db.items = db.items.filter((i) => i.id !== params.id);
    return new HttpResponse(null, { status: 204 });
  }),
];
