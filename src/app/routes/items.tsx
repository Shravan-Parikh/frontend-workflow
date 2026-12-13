import type { RouteObject } from 'react-router-dom';
import { page } from './lib';

/**
 * Example area (delete with the items feature). Each area owns one file here exporting
 * `routes: RouteObject[]` (children of the shell); router.tsx collects them all.
 */
export const routes: RouteObject[] = [
  page('items', 'items.title', 'items.view', () => import('@/pages/ItemsPage'), 'ItemsPage'),
];
