import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router-dom';
import { Providers } from '@/app/Providers';
import { router } from '@/app/router';
import { loadRuntimeConfig } from '@/shared/config/runtime';
import '@/styles/theme.css';

async function boot() {
  await loadRuntimeConfig();
  if (import.meta.env.VITE_MOCK === 'true') {
    const { startMocks } = await import('@/mocks/browser');
    await startMocks();
  }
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

void boot();
