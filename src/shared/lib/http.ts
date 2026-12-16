import type { z } from 'zod';
import { getConfig, qaHooksEnabled } from '@/shared/config/runtime';
import { session } from '@/shared/lib/session';

/** Every failure becomes one ApiError. `code` maps to a translated, user-safe message (errors.<code>). */
export type ApiErrorCode =
  | 'network'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'validation'
  | 'server'
  | 'bad_response'
  | 'unknown';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    readonly fieldErrors: Record<string, string> = {},
  ) {
    super(code);
    this.name = 'ApiError';
  }
}

const codeFor = (status: number): ApiErrorCode => {
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not_found';
  if (status === 409) return 'conflict';
  if (status === 400 || status === 422) return 'validation';
  if (status >= 500) return 'server';
  return 'unknown';
};

type RequestOptions = Omit<RequestInit, 'body'> & { json?: unknown };

// Demo server (no service worker): the mock scenario travels as a header, so ?msw=error works per tab.
const SCENARIO_KEY = 'fw.msw';
if (qaHooksEnabled && typeof window !== 'undefined') {
  const fromUrl = new URLSearchParams(window.location.search).get('msw');
  if (fromUrl) sessionStorage.setItem(SCENARIO_KEY, fromUrl);
}
const scenarioHeader = (): Record<string, string> => {
  if (!qaHooksEnabled || typeof sessionStorage === 'undefined') return {};
  const v = sessionStorage.getItem(SCENARIO_KEY);
  return v && v !== 'default' ? { 'x-demo-scenario': v } : {};
};

export async function request<T>(
  path: string,
  schema: z.ZodType<T>,
  options: RequestOptions = {},
): Promise<T> {
  const { json, headers, ...rest } = options;
  const token = session.get()?.token;
  let res: Response;
  try {
    res = await fetch(getConfig().apiBaseUrl + path, {
      ...rest,
      headers: {
        Accept: 'application/json',
        ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...scenarioHeader(),
        ...headers,
      },
      body: json !== undefined ? JSON.stringify(json) : undefined,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError(0, 'network');
  }

  if (res.status === 401 && token) session.set(null);

  if (!res.ok) {
    let fieldErrors: Record<string, string> = {};
    try {
      const body: unknown = await res.json();
      if (body && typeof body === 'object' && 'fieldErrors' in body) {
        fieldErrors = { ...(body as { fieldErrors: Record<string, string> }).fieldErrors };
      }
      // FastAPI `{detail}`: kept for mapping to a message (e.g. which login field was wrong), never shown.
      if (body && typeof body === 'object' && 'detail' in body && typeof body.detail === 'string') {
        fieldErrors.detail = body.detail;
      }
    } catch {
      // Error bodies are optional.
    }
    throw new ApiError(res.status, codeFor(res.status), fieldErrors);
  }

  const body: unknown = res.status === 204 ? undefined : await res.json().catch(() => undefined);
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    console.error(`Response from ${path} did not match its schema`, parsed.error.issues);
    throw new ApiError(res.status, 'bad_response');
  }
  return parsed.data;
}

export const toApiError = (error: unknown): ApiError =>
  error instanceof ApiError ? error : new ApiError(0, 'unknown');
