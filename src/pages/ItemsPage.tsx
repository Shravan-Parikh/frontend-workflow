import { RequirePermission } from '@/features/auth';
import { ItemsPanel } from '@/features/items';

export function ItemsPage() {
  return (
    <RequirePermission action="items.view">
      <ItemsPanel />
    </RequirePermission>
  );
}
