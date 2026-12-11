import { useMutation } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { z } from 'zod';
import { request } from '@/shared/lib/http';
import { session, SessionSchema, type Session } from '@/shared/lib/session';

export const LoginSchema = z.object({ username: z.string().trim().min(1), password: z.string().min(1) });
export type LoginInput = z.infer<typeof LoginSchema>;

export const login = (input: LoginInput, signal?: AbortSignal) =>
  request('/auth/login', SessionSchema, { method: 'POST', json: input, signal });

export function useLogin() {
  return useMutation({
    mutationFn: (input: LoginInput) => login(input),
    onSuccess: (s) => session.set(s),
  });
}

export const signOut = () => session.set(null);

export function useSession(): Session | null {
  return useSyncExternalStore(session.subscribe, session.get, session.get);
}
