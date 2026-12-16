import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router-dom';
import { Providers } from '@/app/Providers';
import { classifyBootError, renderBootFailure } from '@/app/bootFailure';
import { router } from '@/app/router';
import { loadRuntimeConfig } from '@/shared/config/runtime';
// The Figma font, loaded for real: naming it in --font-sans is not enough (RM-PM run 5 shipped the
// system font everywhere). Import exactly the weights the Figma text styles use.
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@/styles/theme.css';

const MOCK_START_TIMEOUT_MS = 10_000;

async function startMocksOrThrow() {
  if (!navigator.serviceWorker) throw new Error('Service worker unavailable in this browser');
  const { startMocks } = await import('@/mocks/browser');
  try {
    await Promise.race([
      startMocks(),
      new Promise((_, reject) =>
        setTimeout(() => reject(new Error('did not start in time')), MOCK_START_TIMEOUT_MS),
      ),
    ]);
  } catch (error) {
    throw new Error(
      `Service worker for mock data failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

async function boot() {
  const config = await loadRuntimeConfig();
  document.title = config.appName;
  if (import.meta.env.VITE_MOCK === 'true') await startMocksOrThrow();
  const root = document.getElementById('root');
  if (!root) throw new Error('#root missing in index.html');
  createRoot(root).render(
    <StrictMode>
      <Providers>
        <RouterProvider router={router} />
      </Providers>
    </StrictMode>,
  );
}

// A lazy route chunk that fails after a deploy: show the reload screen instead of a dead page.
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  renderBootFailure('chunk');
});

boot().catch((error: unknown) => {
  console.error('Boot failed', error);
  renderBootFailure(classifyBootError(error));
});
