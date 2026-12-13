import { delay, http, HttpResponse } from 'msw';
import { DEMO_USERS } from '../db';
import { api, fail } from '../lib';

export const handlers = [
  http.post(api('/auth/login'), async ({ request }) => {
    await delay(200);
    const body = (await request.json().catch(() => ({}))) as { username?: string; password?: string };
    const user = DEMO_USERS.find((u) => u.username === body.username && u.password === body.password);
    if (!user) return fail(401, 'unauthorized');
    return HttpResponse.json(user.session);
  }),
];
