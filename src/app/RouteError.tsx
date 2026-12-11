import { AlertTriangle } from 'lucide-react';
import { useRouteError } from 'react-router-dom';
import { useI18n } from '@/shared/i18n/i18n';
import { Button } from '@/shared/ui';

/** Error boundary for every route: a friendly message, never a stack trace on screen. */
export function RouteError() {
  const error = useRouteError();
  const { t } = useI18n();
  console.error(error);
  return (
    <div
      data-qa="route-error"
      className="flex flex-col items-center justify-center gap-3 px-4 py-16 text-center"
    >
      <AlertTriangle size={32} aria-hidden className="text-subtle" />
      <h1 className="text-title font-semibold">{t('errors.pageCrashed')}</h1>
      <Button variant="secondary" onClick={() => window.location.reload()}>
        {t('common.retry')}
      </Button>
    </div>
  );
}
