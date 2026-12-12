/**
 * Shown when the app cannot start (config, mock worker, a chunk that fails to load, a render crash
 * before the router's error boundary exists). Plain DOM, no React or i18n, so it works when those
 * are what failed. The app must never boot to a blank or black screen.
 */
export type BootFailureReason = 'mocks' | 'chunk' | 'unknown';

const COPY: Record<BootFailureReason, { title: string; body: string }> = {
  mocks: {
    title: 'Demo data could not start',
    body:
      'This build runs on sample data, which needs service workers. They are blocked here ' +
      '(private window, embedded browser or browser policy). Open the link in a normal browser tab, ' +
      'or use the hosted demo build.',
  },
  chunk: {
    title: 'A new version is available',
    body: 'Part of the app could not be loaded, usually because it was just updated. Reload to continue.',
  },
  unknown: {
    title: 'The app could not start',
    body: 'Something went wrong while loading. Reload to try again. If it keeps happening, contact support.',
  },
};

export function classifyBootError(error: unknown): BootFailureReason {
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  if (/serviceworker|service worker|mockServiceWorker|msw/i.test(text)) return 'mocks';
  if (/dynamically imported module|Importing a module script failed|ChunkLoadError|Loading chunk/i.test(text))
    return 'chunk';
  return 'unknown';
}

export function renderBootFailure(reason: BootFailureReason): void {
  const root = document.getElementById('root') ?? document.body;
  const copy = COPY[reason];
  const wrap = document.createElement('div');
  wrap.setAttribute('role', 'alert');
  wrap.setAttribute('data-boot-failure', reason);
  wrap.className =
    'flex h-full min-h-0 flex-col items-center justify-center gap-3 bg-page p-6 text-center text-fg';
  const title = document.createElement('h1');
  title.className = 'text-title font-semibold';
  title.textContent = copy.title;
  const body = document.createElement('p');
  body.className = 'max-w-md text-body text-muted';
  body.textContent = copy.body;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'h-10 rounded-md bg-primary px-4 text-body font-medium text-on-primary';
  button.textContent = 'Reload';
  button.addEventListener('click', () => window.location.reload());
  wrap.append(title, body, button);
  root.replaceChildren(wrap);
}
