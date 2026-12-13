import { keepPreviousData, useInfiniteQuery, type QueryKey } from '@tanstack/react-query';

/** One page of an offset-paged list, whatever the API's envelope looks like (map it in fetchPage). */
export type ListPage<T> = { rows: T[]; total: number; offset: number };

/**
 * Offset-paged list with infinite scroll. Pair it with <LoadSentinel> after the last row.
 * Filters belong in the key (and are sent by fetchPage), so search runs on the server across all pages.
 *
 *   const list = useInfiniteList({
 *     queryKey: ['items', filters],
 *     fetchPage: ({ offset, limit, signal }) => listItems({ ...filters, offset, limit }, signal),
 *   });
 *   list.rows · list.total · list.remaining · list.hasNextPage · list.fetchNextPage · list.isFetchingNextPage
 */
export function useInfiniteList<T>({
  queryKey,
  fetchPage,
  limit = 50,
  enabled = true,
  refetchInterval = false,
}: {
  queryKey: QueryKey;
  fetchPage: (p: { offset: number; limit: number; signal: AbortSignal }) => Promise<ListPage<T>>;
  limit?: number;
  enabled?: boolean;
  refetchInterval?: number | false;
}) {
  const q = useInfiniteQuery({
    queryKey: [...queryKey, 'infinite', limit],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) => fetchPage({ offset: pageParam, limit, signal }),
    getNextPageParam: (last: ListPage<T>) => {
      const next = last.offset + last.rows.length;
      return last.rows.length > 0 && next < last.total ? next : undefined;
    },
    enabled,
    refetchInterval,
    // A new search keeps the old rows on screen until the new first page arrives (no flash).
    placeholderData: keepPreviousData,
  });
  const rows = q.data?.pages.flatMap((pg) => pg.rows) ?? [];
  const total = q.data?.pages[0]?.total ?? 0;
  return { ...q, rows, total, remaining: Math.max(0, total - rows.length) };
}
