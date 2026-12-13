import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';

export type TimelineTone = 'primary' | 'success' | 'warning' | 'danger' | 'neutral';

export type TimelineEntry = {
  key: string;
  title: string;
  tone: TimelineTone;
  /** Right side of the first row (quantity, amount). Never wraps. */
  aside?: string;
  /** "By <name>" line. */
  by?: string;
  /** Formatted date/time, right side of the second row. */
  at?: string;
  /** Comment box under the entry. */
  comment?: { label?: string; body: ReactNode };
  /** Anything else under the entry (photo link, chips). */
  extra?: ReactNode;
};

const DOT: Record<TimelineTone, string> = {
  primary: 'border-primary bg-primary-soft',
  success: 'border-success bg-success-soft',
  warning: 'border-warning bg-warning-soft',
  danger: 'border-danger bg-danger-soft',
  neutral: 'border-border-strong bg-sunken',
};
const NOTE: Record<TimelineTone, string> = {
  primary: 'border-primary bg-primary-soft',
  success: 'border-success bg-success-soft',
  warning: 'border-warning bg-warning-soft',
  danger: 'border-danger bg-danger-soft',
  neutral: 'border-border-strong bg-sunken',
};

/**
 * Vertical history: a tone dot per event on a rail, title + aside, "by" + time, optional comment box.
 * Long names and comments wrap; the aside and the time never do.
 */
export function Timeline({ entries, className }: { entries: readonly TimelineEntry[]; className?: string }) {
  return (
    <ol className={cn('flex min-w-0 flex-col', className)}>
      {entries.map((e, i) => {
        const last = i === entries.length - 1;
        return (
          <li key={e.key} className="flex min-w-0 gap-3">
            <div aria-hidden className="flex w-3 shrink-0 flex-col items-center pt-1">
              <span className={cn('size-3 shrink-0 rounded-full border-2', DOT[e.tone])} />
              {last ? null : <span className="w-0.5 flex-1 bg-border" />}
            </div>
            <div className={cn('flex min-w-0 flex-1 flex-col gap-1', last ? null : 'pb-6')}>
              <div className="flex min-w-0 items-start gap-3">
                <p className="min-w-0 flex-1 text-body font-semibold break-words text-fg">{e.title}</p>
                {e.aside ? (
                  <p className="shrink-0 text-body font-semibold whitespace-nowrap text-fg tabular-nums">
                    {e.aside}
                  </p>
                ) : null}
              </div>
              {e.by || e.at ? (
                <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3">
                  {e.by ? <p className="min-w-0 text-body break-words text-muted">{e.by}</p> : <span />}
                  {e.at ? (
                    <p className="shrink-0 text-caption whitespace-nowrap text-muted tabular-nums">{e.at}</p>
                  ) : null}
                </div>
              ) : null}
              {e.comment ? (
                <div className={cn('mt-1 flex flex-col gap-1 rounded-md border-l-4 px-4 py-3', NOTE[e.tone])}>
                  {e.comment.label ? (
                    <p className="text-caption font-semibold text-muted">{e.comment.label}</p>
                  ) : null}
                  <div className="text-body break-words text-fg">{e.comment.body}</div>
                </div>
              ) : null}
              {e.extra}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
