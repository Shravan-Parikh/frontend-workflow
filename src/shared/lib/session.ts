import { z } from 'zod';

/**
 * The signed-in user. Kept in memory and mirrored to sessionStorage so a refresh keeps you signed in.
 * This suits mock and demo builds. For a real backend, keep the access token in memory only and let
 * an httpOnly refresh cookie restore the session (frontend-best-practices, section 14).
 */
export const SessionSchema = z.object({
  token: z.string(),
  user: z.object({ id: z.string(), name: z.string(), role: z.string() }),
});
export type Session = z.infer<typeof SessionSchema>;

export const SESSION_KEY = 'fw.session';
const listeners = new Set<() => void>();

function readStored(): Session | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = SessionSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

let current: Session | null = readStored();

export const session = {
  get: (): Session | null => current,
  set(next: Session | null) {
    current = next;
    if (next) sessionStorage.setItem(SESSION_KEY, JSON.stringify(next));
    else sessionStorage.removeItem(SESSION_KEY);
    listeners.forEach((l) => l());
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};
