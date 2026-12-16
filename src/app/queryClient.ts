import { QueryClient } from '@tanstack/react-query';
import { ApiError } from '@/shared/lib/http';

/** Query defaults live here only. Never auto-retry 4xx or mutations. */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      // One quick retry: a worker on a failed list should see the error with Retry in ~1 s, not after
      // the default backoff (RM-PM run 5 audit: ~7 s of skeleton before the error appeared).
      retry: (count, error) =>
        !(error instanceof ApiError && error.status >= 400 && error.status < 500) && count < 1,
      retryDelay: 800,
    },
    mutations: { retry: false },
  },
});
