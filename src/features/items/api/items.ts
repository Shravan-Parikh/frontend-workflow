import { useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { useSubmitMutation } from '@/shared/api/mutation';
import { useInfiniteList } from '@/shared/hooks/useInfiniteList';
import { request } from '@/shared/lib/http';
import { ItemListSchema, ItemSchema, type ItemFormValues, toCreateItem } from '../model/item';

export type ItemFilters = { q: string };

export const itemKeys = {
  all: ['items'] as const,
  list: (filters: ItemFilters) => [...itemKeys.all, 'list', filters] as const,
};

const listItems = (filters: ItemFilters & { offset: number; limit: number }, signal?: AbortSignal) => {
  const qs = new URLSearchParams({
    q: filters.q,
    offset: String(filters.offset),
    limit: String(filters.limit),
  });
  return request(`/items?${qs.toString()}`, ItemListSchema, { signal });
};

/** Paged list with server search; pair with <LoadSentinel>. */
export function useItems(filters: ItemFilters) {
  return useInfiniteList({
    queryKey: itemKeys.list(filters),
    fetchPage: async ({ offset, limit, signal }) => {
      const page = await listItems({ ...filters, offset, limit }, signal);
      return { rows: page.items, total: page.total, offset: page.offset };
    },
  });
}

export function useCreateItem() {
  const qc = useQueryClient();
  return useSubmitMutation({
    mutationFn: (values: ItemFormValues) =>
      request('/items', ItemSchema, { method: 'POST', json: toCreateItem(values) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: itemKeys.all }),
  });
}

export function useDeleteItem() {
  const qc = useQueryClient();
  return useSubmitMutation({
    mutationFn: (id: string) =>
      request(`/items/${encodeURIComponent(id)}`, z.undefined(), { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: itemKeys.all }),
  });
}
