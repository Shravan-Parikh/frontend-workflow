import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';

/**
 * Desktop list + detail. Fills the content height (use inside <Page fill>); each pane scrolls on
 * its own. Both panes are `relative`, so sr-only content inside a scrolling pane can't stretch the
 * page. The selected record lives in the URL (?id=); with no id, replace the URL with the first
 * row's id — never act on "the first row" as a fallback.
 */
export function SplitView({
  list,
  detail,
  listLabel,
  className,
}: {
  list: ReactNode;
  detail: ReactNode;
  /** Accessible name of the list pane. */
  listLabel: string;
  className?: string;
}) {
  return (
    <div className={cn('flex h-full min-h-0 gap-4', className)}>
      <section
        aria-label={listLabel}
        data-qa="split-list"
        className="relative flex w-split-list max-w-[45%] shrink-0 flex-col gap-1 overflow-y-auto overscroll-contain rounded-lg border border-border bg-surface p-2"
      >
        {list}
      </section>
      <section
        data-qa="split-detail"
        className="relative flex min-h-0 min-w-0 flex-1 flex-col gap-5 overflow-y-auto overscroll-contain rounded-lg border border-border bg-surface p-6"
      >
        {detail}
      </section>
    </div>
  );
}

/** One row of the split-view list. */
export function SplitItem({
  selected,
  onClick,
  children,
}: {
  selected?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-current={selected ? 'true' : undefined}
      onClick={onClick}
      className={cn(
        'flex w-full min-w-0 shrink-0 flex-col gap-1 rounded-md px-4 py-3 text-left',
        selected ? 'bg-primary-soft' : 'hover:bg-sunken',
      )}
    >
      {children}
    </button>
  );
}
