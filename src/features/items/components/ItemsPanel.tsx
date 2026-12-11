import { Plus, Search, Trash2 } from 'lucide-react';
import { useState } from 'react';
import toast from 'react-hot-toast';
import { useSearchParams } from 'react-router-dom';
import { Can } from '@/features/auth';
import { useDebouncedValue } from '@/shared/hooks/useDebouncedValue';
import { useI18n } from '@/shared/i18n/i18n';
import { toApiError } from '@/shared/lib/http';
import { cn } from '@/shared/lib/cn';
import {
  Button,
  DataTable,
  Dialog,
  EmptyState,
  ErrorState,
  PageHeader,
  SkeletonRows,
  Truncate,
  type Column,
} from '@/shared/ui';
import { useDeleteItem, useItems } from '../api/items';
import type { Item } from '../model/item';
import { CreateItemDialog } from './CreateItemDialog';

function StatusBadge({ status }: { status: Item['status'] }) {
  const { t } = useI18n();
  const active = status === 'active';
  return (
    <span className="inline-flex items-center gap-1.5 text-body-sm whitespace-nowrap">
      <span aria-hidden className={cn('size-2 rounded-full', active ? 'bg-success' : 'bg-subtle')} />
      {active ? t('items.statusActive') : t('items.statusInactive')}
    </span>
  );
}

export function ItemsPanel() {
  const { t, formatNumber } = useI18n();
  const [params, setParams] = useSearchParams();
  const query = params.get('q') ?? '';
  const debounced = useDebouncedValue(query);
  const items = useItems({ q: debounced });
  const remove = useDeleteItem();
  const [creating, setCreating] = useState(false);
  const [toDelete, setToDelete] = useState<Item | null>(null);

  const setQuery = (q: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (q) next.set('q', q);
        else next.delete('q');
        return next;
      },
      { replace: true },
    );

  const columns: Column<Item>[] = [
    {
      key: 'name',
      header: t('items.colName'),
      cell: (r) => <Truncate className="font-medium">{r.name}</Truncate>,
    },
    {
      key: 'code',
      header: t('items.colCode'),
      cell: (r) => <Truncate className="text-muted">{r.code}</Truncate>,
      className: 'w-36',
    },
    {
      key: 'qty',
      header: t('items.colQuantity'),
      cell: (r) => formatNumber(r.quantity),
      className: 'w-28 text-right tabular-nums',
    },
    {
      key: 'weight',
      header: t('items.colWeight'),
      cell: (r) => `${formatNumber(r.minWeight)}–${formatNumber(r.maxWeight)}`,
      className: 'w-44 tabular-nums whitespace-nowrap',
    },
    {
      key: 'status',
      header: t('items.colStatus'),
      cell: (r) => <StatusBadge status={r.status} />,
      className: 'w-32',
    },
    {
      key: 'actions',
      header: t('common.actions'),
      className: 'w-20 text-right',
      cell: (r) => (
        <Can action="items.delete">
          <Button
            variant="ghost"
            size="icon"
            aria-label={`${t('common.delete')} ${r.name}`}
            onClick={() => setToDelete(r)}
          >
            <Trash2 size={16} aria-hidden />
          </Button>
        </Can>
      ),
    },
  ];

  const confirmDelete = () => {
    if (!toDelete) return;
    remove.mutate(toDelete.id, {
      onSuccess: () => {
        toast.success(t('items.deleted'));
        setToDelete(null);
      },
      onError: (e) => toast.error(t(`errors.${toApiError(e).code}`)),
    });
  };

  return (
    <section>
      <PageHeader
        title={t('items.title')}
        subtitle={items.data ? t('items.count', { count: formatNumber(items.data.total) }) : undefined}
        actions={
          <Can action="items.create">
            <Button data-qa-open="create-item" onClick={() => setCreating(true)}>
              <Plus size={16} aria-hidden />
              {t('items.add')}
            </Button>
          </Can>
        }
      />

      <div className="relative mb-4 max-w-md">
        <Search
          size={16}
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-subtle"
        />
        <input
          type="search"
          aria-label={t('common.search')}
          placeholder={t('items.searchPlaceholder')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="h-10 w-full rounded-md border border-border-strong bg-surface pr-3 pl-9 text-body text-fg placeholder:text-subtle"
        />
      </div>

      {items.isPending ? (
        <SkeletonRows />
      ) : items.isError ? (
        <ErrorState error={items.error} onRetry={() => items.refetch()} />
      ) : items.data.items.length === 0 ? (
        debounced ? (
          <EmptyState
            searched
            title={t('items.noMatchTitle', { query: debounced })}
            body={t('items.noMatchBody')}
          />
        ) : (
          <EmptyState title={t('items.emptyTitle')} body={t('items.emptyBody')} />
        )
      ) : (
        <DataTable
          caption={t('items.title')}
          rows={items.data.items}
          columns={columns}
          rowKey={(r) => r.id}
          mobileCard={(r) => (
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <Truncate className="font-medium">{r.name}</Truncate>
                <Truncate className="text-body-sm text-muted">{r.code}</Truncate>
                <p className="mt-1 text-body-sm text-muted tabular-nums">
                  {formatNumber(r.quantity)} · {formatNumber(r.minWeight)}–{formatNumber(r.maxWeight)} kg
                </p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-2">
                <StatusBadge status={r.status} />
                {columns.at(-1)?.cell(r)}
              </div>
            </div>
          )}
        />
      )}

      <CreateItemDialog open={creating} onOpenChange={setCreating} />
      <Dialog
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={t('items.confirmDeleteTitle', { name: toDelete?.name ?? '' })}
        description={t('items.confirmDeleteBody')}
        footer={
          <>
            <Button variant="secondary" onClick={() => setToDelete(null)}>
              {t('common.cancel')}
            </Button>
            <Button variant="danger" onClick={confirmDelete} disabled={remove.isPending}>
              {t('common.delete')}
            </Button>
          </>
        }
      >
        {null}
      </Dialog>
    </section>
  );
}
