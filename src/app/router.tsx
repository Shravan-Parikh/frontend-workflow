import { createBrowserRouter, Navigate } from 'react-router-dom';
import { RequireAuth } from '@/features/auth';
import { AppShell } from './AppShell';
import { RouteError } from './RouteError';

/**
 * Every route is lazy-loaded, sets a title through handle.titleKey, and has an error boundary.
 * Keep kit/gate routes in qa/qa.config.json in step with this file.
 */
export const router = createBrowserRouter([
  {
    path: '/login',
    errorElement: <RouteError />,
    handle: { titleKey: 'auth.title' },
    lazy: async () => ({ Component: (await import('@/pages/LoginPage')).LoginPage }),
  },
  {
    path: '/',
    errorElement: <RouteError />,
    element: (
      <RequireAuth>
        <AppShell />
      </RequireAuth>
    ),
    children: [
      { index: true, element: <Navigate to="/items" replace /> },
      {
        path: 'items',
        handle: { titleKey: 'items.title' },
        errorElement: <RouteError />,
        lazy: async () => ({ Component: (await import('@/pages/ItemsPage')).ItemsPage }),
      },
      ...(import.meta.env.VITE_MOCK === 'true'
        ? [
            {
              path: '__kit',
              lazy: async () => ({ Component: (await import('@/pages/KitGalleryPage')).KitGalleryPage }),
            },
          ]
        : []),
      { path: '*', lazy: async () => ({ Component: (await import('@/pages/NotFoundPage')).NotFoundPage }) },
    ],
  },
]);
