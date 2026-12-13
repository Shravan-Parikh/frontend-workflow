import { useEffect, useRef } from 'react';
import { useI18n } from '@/shared/i18n/i18n';
import { Button } from './Button';

/**
 * End of an infinite list (pair with useInfiniteList): loads the next page when it scrolls into view,
 * with a "Load more" button as the fallback (keyboard, no IntersectionObserver).
 *
 * It stays mounted at the end of the list (data-qa="load-sentinel", data-done when everything is
 * loaded) and only goes inert: unmounting it shrinks the page, and the gate's "page keeps growing"
 * scroll check then fails on any list that loads to its end.
 */
export function LoadSentinel({
  hasMore,
  loading,
  onLoad,
  remaining,
}: {
  hasMore: boolean;
  loading?: boolean;
  onLoad: () => void;
  remaining?: number;
}) {
  const { t, formatNumber } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || !hasMore || loading || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) onLoad();
    });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, loading, onLoad]);
  return (
    <div
      ref={ref}
      data-qa="load-sentinel"
      data-done={hasMore ? undefined : 'true'}
      aria-busy={loading || undefined}
      className="flex min-h-11 justify-center py-2"
    >
      {hasMore ? (
        <Button variant="secondary" className="w-full justify-center" disabled={loading} onClick={onLoad}>
          {loading
            ? t('common.loading')
            : remaining
              ? t('common.loadMoreRemaining', { count: formatNumber(remaining) })
              : t('common.loadMore')}
        </Button>
      ) : null}
    </div>
  );
}
