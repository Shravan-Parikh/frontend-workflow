import { Plus, Trash2 } from 'lucide-react';
import { useCallback, useState } from 'react';
import toast from 'react-hot-toast';
import { useSearchParams } from 'react-router-dom';
import { Can } from '@/features/auth';
import { useI18n } from '@/shared/i18n/i18n';
import { toApiError } from '@/shared/lib/http';
import { cn } from '@/shared/lib/cn';
import { useQaOpen } from '@/shared/qa';
import {
  Button,
  ConfirmDialog,
  DataTable,
  EmptyState,
  ErrorState,
  LoadSentinel,
  Page,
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
  const items = useItems({ q: query });
  const remove = useDeleteItem();
  // ?open=create-item opens the dialog on load (QA gate, designers' links).
  const [creating, setCreating] = useQaOpen('create-item');
  const [toDelete, setToDelete] = useState<Item | null>(null);

  // URL state: the search survives a refresh and is sent to the server (all pages, not the loaded ones).
  const setQuery = useCallback(
    (q: string) =>
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (q) next.set('q', q);
          else next.delete('q');
          return next;
        },
        { replace: true },
      ),
    [setParams],
  );

  const deleteButton = (r: Item) => (
    <Can action="items.delete">
      <Button
        variant="ghost"
        size="icon"
        aria-label={`${t('common.delete')} ${r.name}`}
        data-qa-open="confirm-delete"
        onClick={() => setToDelete(r)}
      >
        <Trash2 size={16} aria-hidden />
      </Button>
    </Can>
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
      className: 'w-28 text-right tabular-nums whitespace-nowrap',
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
      cell: deleteButton,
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

  const { fetchNextPage } = items;
  const loadMore = useCallback(() => void fetchNextPage(), [fetchNextPage]);

  return (
    <Page
      title={t('items.title')}
      subtitle={items.data ? t('items.count', { count: formatNumber(items.total) }) : undefined}
      search={{ value: query, onChange: setQuery, placeholder: t('items.searchPlaceholder') }}
      actions={
        <Can action="items.create">
          <Button data-qa-open="create-item" className="md:w-36" onClick={() => setCreating(true)} aria-label={t('items.add')}>
            <Plus size={16} aria-hidden />
            <span className="max-md:sr-only">{t('items.add')}</span>
          </Button>
        </Can>
      }
    >
      {items.isPending ? (
        <SkeletonRows />
      ) : items.isError ? (
        <ErrorState error={items.error} onRetry={() => items.refetch()} />
      ) : items.rows.length === 0 ? (
        query ? (
          <EmptyState searched title={t('items.noMatchTitle', { query })} body={t('items.noMatchBody')} />
        ) : (
          <EmptyState title={t('items.emptyTitle')} body={t('items.emptyBody')} />
        )
      ) : (
        <div className="flex flex-col gap-3">
          <DataTable
            caption={t('items.title')}
            rows={items.rows}
            columns={columns}
            rowKey={(r) => r.id}
            mobileCard={(r) => (
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <Truncate className="font-medium">{r.name}</Truncate>
                  <Truncate className="text-body-sm text-muted">{r.code}</Truncate>
                  <p className="mt-1 text-body-sm whitespace-nowrap text-muted tabular-nums">
                    {t('items.cardSummary', {
                      quantity: formatNumber(r.quantity),
                      min: formatNumber(r.minWeight),
                      max: formatNumber(r.maxWeight),
                    })}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-2">
                  <StatusBadge status={r.status} />
                  {deleteButton(r)}
                </div>
              </div>
            )}
          />
          <LoadSentinel
            hasMore={Boolean(items.hasNextPage)}
            loading={items.isFetchingNextPage}
            onLoad={loadMore}
            remaining={items.remaining}
          />
        </div>
      )}

      <CreateItemDialog open={creating} onOpenChange={setCreating} />
      <ConfirmDialog
        qa="confirm-delete"
        open={toDelete !== null}
        onOpenChange={(o) => !o && setToDelete(null)}
        title={t('items.confirmDeleteTitle', { name: toDelete?.name ?? '' })}
        description={t('items.confirmDeleteBody')}
        confirmLabel={t('common.delete')}
        danger
        pending={remove.isPending}
        onConfirm={confirmDelete}
      />
    </Page>
  );
}
