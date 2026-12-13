import type { ComponentType } from 'react';
import type { RouteObject } from 'react-router-dom';
import { RequirePermission, type Action } from '@/features/auth';
import { RouteError } from '../RouteError';

type Loader = () => Promise<Record<string, unknown>>;

/**
 * One route inside the shell: lazy page, document title (handle.titleKey), its own errorElement
 * (a page crash keeps the nav), and the role guard (AccessDenied for other roles, never a redirect).
 *
 *   page('orders/:id', 'orders.detailTitle', 'orders.view', () => import('@/pages/orders/OrderPage'), 'OrderPage')
 */
export function page(
  path: string,
  titleKey: string,
  action: Action | null,
  load: Loader,
  exportName: string,
): RouteObject {
  return {
    path,
    handle: { titleKey },
    errorElement: <RouteError />,
    lazy: async () => {
      const mod = await load();
      const Page = mod[exportName] as ComponentType | undefined;
      if (!Page) throw new Error(`${exportName} is not exported by its module`);
      return {
        Component: action
          ? () => (
              <RequirePermission action={action}>
                <Page />
              </RequirePermission>
            )
          : Page,
      };
    },
  };
}
