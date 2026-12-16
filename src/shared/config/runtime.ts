import { z } from 'zod';

/** Runtime config, read once from /config.json next to index.html (build once, deploy many). */
const RuntimeConfigSchema = z.object({
  apiBaseUrl: z.string().default('/api'),
  appName: z.string().default('App'),
});
export type RuntimeConfig = z.infer<typeof RuntimeConfigSchema>;

let config: RuntimeConfig = RuntimeConfigSchema.parse({});

export async function loadRuntimeConfig(): Promise<RuntimeConfig> {
  try {
    const res = await fetch('/config.json', { cache: 'no-store' });
    if (res.ok) config = RuntimeConfigSchema.parse(await res.json());
  } catch (error) {
    console.warn('config.json could not be loaded; using defaults', error);
  }
  return config;
}

export const getConfig = (): RuntimeConfig => config;

/** Mock data is a build mode (dev and demo builds), not a runtime value. */
export const isMockEnabled = import.meta.env.VITE_MOCK === 'true';
/**
 * ?state= / ?open= / ?msw= work in mock builds and in the Node demo server's build (VITE_QA_HOOKS,
 * set by kit/deploy/demo-server.mjs), never in production. Auditors of both run-5 rebuilds could not
 * open a single state on the demo because they were mock-only.
 */
export const qaHooksEnabled = isMockEnabled || import.meta.env.VITE_QA_HOOKS === 'true';
