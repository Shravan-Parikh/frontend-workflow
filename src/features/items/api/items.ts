import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { request } from '@/shared/lib/http';
import { ItemListSchema, ItemSchema, type ItemFormValues, toCreateItem } from '../model/item';

export type ItemFilters = { q: string };

export const itemKeys = {
  all: ['items'] as const,
  list: (filters: ItemFilters) => [...itemKeys.all, 'list', filters] as const,
};

const listItems = (filters: ItemFilters, signal?: AbortSignal) =>
  request(`/items?q=${encodeURIComponent(filters.q)}`, ItemListSchema, { signal });

export function useItems(filters: ItemFilters) {
  return useQuery({
    queryKey: itemKeys.list(filters),
    queryFn: ({ signal }) => listItems(filters, signal),
    placeholderData: keepPreviousData,
  });
}

export function useCreateItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (values: ItemFormValues) =>
      request('/items', ItemSchema, { method: 'POST', json: toCreateItem(values) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: itemKeys.all }),
  });
}

export function useDeleteItem() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      request(`/items/${encodeURIComponent(id)}`, z.undefined(), { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: itemKeys.all }),
  });
}
