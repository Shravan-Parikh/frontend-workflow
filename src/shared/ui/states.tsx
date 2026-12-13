import { AlertTriangle, Inbox, Lock, SearchX } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { cn } from '@/shared/lib/cn';
import { useI18n } from '@/shared/i18n/i18n';
import { toApiError } from '@/shared/lib/http';
import { Button } from './Button';

/** Shared loading / empty / error / denied / not-found states. Every async view uses these. */

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn('animate-pulse rounded-md bg-sunken', className)} />;
}

export function SkeletonRows({ rows = 6 }: { rows?: number }) {
  const { t } = useI18n();
  return (
    <div role="status" aria-label={t('common.loading')} className="flex flex-col gap-2">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-12 w-full" />
      ))}
    </div>
  );
}

type StateProps = { icon: ReactNode; title: string; body?: string; action?: ReactNode; qa: string };

function StateBlock({ icon, title, body, action, qa }: StateProps) {
  return (
    <div data-qa={qa} className="flex flex-col items-center justify-center gap-3 px-4 py-12 text-center">
      <div className="text-subtle">{icon}</div>
      <h2 className="text-title font-semibold text-fg">{title}</h2>
      {body ? <p className="max-w-md text-body text-muted">{body}</p> : null}
      {action}
    </div>
  );
}

export function EmptyState({
  title,
  body,
  action,
  searched,
}: {
  title: string;
  body?: string;
  action?: ReactNode;
  searched?: boolean;
}) {
  return (
    <StateBlock
      qa="empty-state"
      icon={searched ? <SearchX size={32} aria-hidden /> : <Inbox size={32} aria-hidden />}
      title={title}
      body={body}
      action={action}
    />
  );
}

/**
 * Never shows raw error text: the ApiError code maps to a translated message.
 * A 404 is not a failure to retry: the record is gone (deleted, already processed, bad link), so it
 * renders as an empty state "This record no longer exists" with a way back.
 */
export function ErrorState({
  error,
  onRetry,
  backTo,
}: {
  error: unknown;
  onRetry?: () => void;
  backTo?: string;
}) {
  const { t } = useI18n();
  const apiError = toApiError(error);
  if (apiError.status === 404)
    return (
      <EmptyState
        title={t('errors.not_found')}
        action={
          <Link to={backTo ?? '/'} className="text-body font-medium text-primary underline">
            {backTo ? t('common.back') : t('common.backHome')}
          </Link>
        }
      />
    );
  return (
    <StateBlock
      qa="error-state"
      icon={<AlertTriangle size={32} aria-hidden />}
      title={t('errors.loadTitle')}
      body={t(`errors.${apiError.code}`)}
      action={
        onRetry ? (
          <Button variant="secondary" onClick={onRetry}>
            {t('common.retry')}
          </Button>
        ) : null
      }
    />
  );
}

export function AccessDenied() {
  const { t } = useI18n();
  return (
    <StateBlock
      qa="access-denied"
      icon={<Lock size={32} aria-hidden />}
      title={t('states.deniedTitle')}
      body={t('states.deniedBody')}
      action={
        <Link to="/" className="text-body font-medium text-primary underline">
          {t('common.backHome')}
        </Link>
      }
    />
  );
}

export function NotFound() {
  const { t } = useI18n();
  return (
    <StateBlock
      qa="not-found"
      icon={<SearchX size={32} aria-hidden />}
      title={t('states.notFoundTitle')}
      body={t('states.notFoundBody')}
      action={
        <Link to="/" className="text-body font-medium text-primary underline">
          {t('common.backHome')}
        </Link>
      }
    />
  );
}
