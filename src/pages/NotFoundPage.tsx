import { useI18n } from '@/shared/i18n/i18n';
import { NotFound, Page } from '@/shared/ui';

export function NotFoundPage() {
  const { t } = useI18n();
  return (
    <Page title={t('states.notFoundTitle')}>
      <NotFound />
    </Page>
  );
}
