import type { ReactNode } from 'react';

/** Title on the left, actions on the right; wraps under the title on narrow screens. */
export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3 md:mb-6">
      <div className="min-w-0 flex-1">
        <h1 className="truncate text-heading font-semibold text-fg" title={title}>
          {title}
        </h1>
        {subtitle ? <p className="mt-0.5 text-body text-muted">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}
