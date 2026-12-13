import { render, screen } from '@testing-library/react';
import { I18nProvider } from '@/shared/i18n/i18n';
import { LoadSentinel } from './LoadSentinel';

const wrap = (hasMore: boolean) => (
  <I18nProvider>
    <LoadSentinel hasMore={hasMore} onLoad={() => undefined} remaining={3} />
  </I18nProvider>
);

describe('LoadSentinel', () => {
  it('stays mounted (inert) at the end of the list, so the page does not shrink', () => {
    const { container, rerender } = render(wrap(true));
    expect(screen.getByRole('button')).toBeInTheDocument();
    rerender(wrap(false));
    const el = container.querySelector('[data-qa="load-sentinel"]');
    expect(el).not.toBeNull();
    expect(el).toHaveAttribute('data-done', 'true');
    expect(screen.queryByRole('button')).toBeNull();
  });
});
