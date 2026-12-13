import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { MoreVertical, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useI18n } from '@/shared/i18n/i18n';
import { cn } from '@/shared/lib/cn';
import { qaOpenRequested } from '@/shared/qa';

/** Kebab / export / row-action menus. 44px items, destructive items in danger. `?open=<qa>` opens one. */
export type MenuItem = {
  key: string;
  label: string;
  icon?: LucideIcon;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
};

function Items({ items }: { items: readonly MenuItem[] }) {
  return items.map((it) => (
    <DropdownMenu.Item
      key={it.key}
      disabled={it.disabled}
      onSelect={it.onSelect}
      className={cn(
        'flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-3 text-body outline-none data-[disabled]:opacity-50 data-[highlighted]:bg-sunken',
        it.danger ? 'text-danger' : 'text-fg',
      )}
    >
      {it.icon ? <it.icon size={18} aria-hidden className="shrink-0" /> : null}
      <span className="min-w-0 flex-1 break-words">{it.label}</span>
    </DropdownMenu.Item>
  ));
}

const PANEL =
  'z-50 flex min-w-48 max-w-(--radix-dropdown-menu-content-available-width) flex-col gap-0.5 rounded-lg border border-border bg-surface p-1.5 shadow-raised';

/**
 * A menu opened by any trigger (a Button). In a list give every row's menu the same `qa` and pass
 * `autoOpen={index === 0}` so `?open=<qa>` opens only one.
 */
export function ActionMenu({
  trigger,
  items,
  qa,
  align = 'end',
  autoOpen = true,
}: {
  trigger: ReactNode;
  items: readonly MenuItem[];
  qa?: string;
  align?: 'start' | 'end';
  autoOpen?: boolean;
}) {
  return (
    <DropdownMenu.Root defaultOpen={autoOpen && qaOpenRequested(qa)} modal={false}>
      <DropdownMenu.Trigger asChild data-qa-open={qa}>
        {trigger}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          data-qa={qa}
          align={align}
          sideOffset={6}
          collisionPadding={12}
          className={PANEL}
        >
          <Items items={items} />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** ⋮ button + menu (row actions). `label` names what it acts on, e.g. "More actions for RM-1042". */
export function KebabMenu({
  items,
  qa,
  label,
  autoOpen = true,
}: {
  items: readonly MenuItem[];
  qa?: string;
  label?: string;
  autoOpen?: boolean;
}) {
  const { t } = useI18n();
  return (
    <ActionMenu
      qa={qa}
      autoOpen={autoOpen}
      items={items}
      trigger={
        <button
          type="button"
          aria-label={label ?? t('common.more')}
          onClick={(e) => e.stopPropagation()}
          className="relative flex size-9 shrink-0 items-center justify-center rounded-md text-muted before:absolute before:-inset-1 before:content-[''] hover:bg-sunken hover:text-fg"
        >
          <MoreVertical size={18} aria-hidden />
        </button>
      }
    />
  );
}
