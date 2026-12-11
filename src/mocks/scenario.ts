/**
 * Mock scenarios, so every state of every screen can be opened on purpose:
 *   ?msw=default | empty | error | slow | long-text | many-rows
 * The choice sticks for the browser tab (sessionStorage) until another ?msw= is given.
 * The QA gate opens pages with these to check empty, error and loading states.
 */
export const SCENARIOS = ['default', 'empty', 'error', 'slow', 'long-text', 'many-rows'] as const;
export type Scenario = (typeof SCENARIOS)[number];
const KEY = 'fw.msw';

export function initScenario(): Scenario {
  const fromUrl = new URLSearchParams(window.location.search).get('msw');
  if (fromUrl && (SCENARIOS as readonly string[]).includes(fromUrl)) sessionStorage.setItem(KEY, fromUrl);
  return getScenario();
}

export function getScenario(): Scenario {
  const v = sessionStorage.getItem(KEY);
  return v && (SCENARIOS as readonly string[]).includes(v) ? (v as Scenario) : 'default';
}
