import { createBrowserRouter, Navigate, type RouteObject } from 'react-router-dom';
import { RequireAuth } from '@/features/auth';
import { AppShell } from './AppShell';
import { RouteError } from './RouteError';
import { page } from './routes/lib';

/**
 * PER-AREA ROUTES: each area adds `src/app/routes/<area>.tsx` exporting `routes: RouteObject[]`
 * (children of the shell, built with `page()` from ./routes/lib). They are collected here with
 * import.meta.glob, so parallel builders add a file and never edit this one. (Its mock handlers go
 * in src/mocks/areas/<area>.ts the same way.)
 *
 * Every route is lazy-loaded, sets a title through handle.titleKey, and has an error boundary.
 * Keep qa/qa.config.json (or qa/parts/<area>.json) in step with the routes.
 */
const areaModules = import.meta.glob<{ routes?: RouteObject[] }>('./routes/*.tsx', { eager: true });
const areaRoutes = Object.keys(areaModules)
  .sort()
  .flatMap((k) => areaModules[k]?.routes ?? []);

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
      { index: true, element: <Navigate to="/items" replace />, errorElement: <RouteError /> },
      ...areaRoutes,
      ...(import.meta.env.VITE_MOCK === 'true'
        ? [page('__kit', 'app.kitGallery', null, () => import('@/pages/KitGalleryPage'), 'KitGalleryPage')]
        : []),
      page('*', 'states.notFoundTitle', null, () => import('@/pages/NotFoundPage'), 'NotFoundPage'),
    ],
  },
]);
