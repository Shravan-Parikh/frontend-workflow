import { QueryClientProvider } from '@tanstack/react-query';
import { useEffect, type ReactNode } from 'react';
import { ToastBar, Toaster } from 'react-hot-toast';
import { isMockEnabled } from '@/shared/config/runtime';
import { I18nProvider, LOCALES, useI18n, type Locale } from '@/shared/i18n/i18n';
import { ThemeProvider, useTheme } from '@/shared/theme/theme';
import { queryClient } from './queryClient';

/** Mock/dev builds only: hooks the QA gate uses to flip language and theme in place. */
function GateHooks() {
  const { setLocale } = useI18n();
  const { setPreference } = useTheme();
  useEffect(() => {
    if (!isMockEnabled) return;
    window.__fw = {
      setLocale: (l) => (LOCALES as readonly string[]).includes(l) && setLocale(l as Locale),
      setTheme: setPreference,
    };
    return () => {
      delete window.__fw;
    };
  }, [setLocale, setPreference]);
  return null;
}

export function Providers({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider>
      <I18nProvider>
        <QueryClientProvider client={queryClient}>
          <GateHooks />
          {children}
          <Toaster
            position="bottom-center"
            // Above the docked page footer (AppShell sets --toast-offset from its height).
            containerStyle={{ bottom: 'calc(var(--toast-offset, 0rem) + 1rem)' }}
            toastOptions={{
              // Success stays 5 s: long enough to read and for the flows' result-vanished window.
              success: { duration: 5000 },
              className: '!bg-surface !text-fg !text-body !shadow-raised !border !border-border',
            }}
          >
            {/* data-qa="toast": the gate's toast checks and flows find every toast by it. */}
            {(toast) => (
              <div data-qa="toast">
                <ToastBar toast={toast} />
              </div>
            )}
          </Toaster>
        </QueryClientProvider>
      </I18nProvider>
    </ThemeProvider>
  );
}
