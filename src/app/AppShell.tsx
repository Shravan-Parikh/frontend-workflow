import * as RadixDialog from '@radix-ui/react-dialog';
import { LogOut, Menu, Moon, Sun, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useMatches } from 'react-router-dom';
import { can, signOut, useSession } from '@/features/auth';
import { getConfig } from '@/shared/config/runtime';
import { LOCALES, useI18n } from '@/shared/i18n/i18n';
import { cn } from '@/shared/lib/cn';
import { useTheme } from '@/shared/theme/theme';
import { Button, Truncate } from '@/shared/ui';
import { NAV } from './nav';

/**
 * THE SCROLL CONTRACT (do not break it in pages):
 * - the shell is exactly one screen tall (h-dvh) and never scrolls itself;
 * - <main data-scroll-root> is the ONE scroll area of every page;
 * - sidebar and top bar never move; wide content scrolls inside its own box (overflow-x-auto).
 * Pages must not use h-screen / 100vh / w-screen, and must not add their own page-level scroll.
 */
export function AppShell() {
  const { t } = useI18n();
  const location = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  useDocumentTitle();

  useEffect(() => setDrawerOpen(false), [location.pathname]);

  return (
    <div className="relative flex h-dvh overflow-hidden bg-page text-fg">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-surface focus:p-2"
      >
        {t('app.skipToContent')}
      </a>
      <aside className="hidden w-sidebar shrink-0 flex-col border-r border-border bg-surface lg:flex">
        <SidebarContent />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-topbar shrink-0 items-center gap-2 border-b border-border bg-surface px-3 md:px-4">
          <RadixDialog.Root open={drawerOpen} onOpenChange={setDrawerOpen}>
            <RadixDialog.Trigger asChild>
              <Button variant="ghost" size="icon" className="lg:hidden" aria-label={t('nav.menu')}>
                <Menu size={20} aria-hidden />
              </Button>
            </RadixDialog.Trigger>
            <RadixDialog.Portal>
              <RadixDialog.Overlay className="fixed inset-0 z-40 bg-overlay lg:hidden" />
              <RadixDialog.Content
                aria-describedby={undefined}
                className="fixed inset-y-0 left-0 z-50 flex w-sidebar max-w-[85vw] flex-col bg-surface shadow-overlay lg:hidden"
              >
                <RadixDialog.Title className="sr-only">{t('nav.menu')}</RadixDialog.Title>
                <div className="flex h-topbar shrink-0 items-center justify-end px-3">
                  <RadixDialog.Close asChild>
                    <Button variant="ghost" size="icon" aria-label={t('nav.closeMenu')}>
                      <X size={20} aria-hidden />
                    </Button>
                  </RadixDialog.Close>
                </div>
                <SidebarContent />
              </RadixDialog.Content>
            </RadixDialog.Portal>
          </RadixDialog.Root>
          <span className="min-w-0 flex-1 truncate text-title font-semibold lg:invisible">
            {getConfig().appName}
          </span>
          <LocaleSwitch />
          <ThemeSwitch />
        </header>

        <main
          id="main"
          data-scroll-root
          className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain"
        >
          <div className="mx-auto w-full max-w-page p-4 md:p-6">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}

function SidebarContent() {
  const { t } = useI18n();
  const current = useSession();
  const items = NAV.filter((n) => can(current?.user.role, n.action));
  return (
    <>
      <div className="flex h-topbar shrink-0 items-center px-5 text-title font-semibold max-lg:hidden">
        <Truncate>{getConfig().appName}</Truncate>
      </div>
      <nav className="min-h-0 flex-1 overflow-y-auto px-3 py-2" aria-label={t('nav.menu')}>
        <ul className="flex flex-col gap-1">
          {items.map((n) => (
            <li key={n.to}>
              <NavLink
                to={n.to}
                className={({ isActive }) =>
                  cn(
                    'flex h-11 items-center gap-3 rounded-md px-3 text-body font-medium',
                    isActive ? 'bg-sunken text-fg' : 'text-muted hover:bg-sunken hover:text-fg',
                  )
                }
              >
                <n.icon size={18} aria-hidden />
                <span className="min-w-0 truncate">{t(n.labelKey)}</span>
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <div className="shrink-0 border-t border-border p-3">
        {current ? (
          <div className="mb-2 min-w-0 px-2">
            <Truncate className="text-body font-medium">{current.user.name}</Truncate>
            <Truncate className="text-caption text-muted">{current.user.role}</Truncate>
          </div>
        ) : null}
        <Button variant="ghost" className="w-full" onClick={signOut}>
          <LogOut size={16} aria-hidden />
          {t('nav.signOut')}
        </Button>
      </div>
    </>
  );
}

/** Fixed-width segments, so switching language never changes the header's layout. */
function LocaleSwitch() {
  const { locale, setLocale, t } = useI18n();
  if (LOCALES.length < 2) return null;
  return (
    <div
      role="group"
      aria-label={t('nav.language')}
      className="flex shrink-0 rounded-md border border-border p-0.5"
    >
      {LOCALES.map((l) => (
        <button
          key={l}
          type="button"
          aria-pressed={locale === l}
          onClick={() => setLocale(l)}
          className={cn(
            "relative h-8 w-10 rounded-sm text-body-sm font-medium uppercase before:absolute before:inset-x-0 before:-inset-y-1.5 before:content-['']",
            locale === l ? 'bg-sunken text-fg' : 'text-muted',
          )}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

function ThemeSwitch() {
  const { resolved, setPreference } = useTheme();
  const { t } = useI18n();
  const next = resolved === 'dark' ? 'light' : 'dark';
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={`${t('nav.theme')}: ${t(`theme.${next}`)}`}
      onClick={() => setPreference(next)}
    >
      {resolved === 'dark' ? <Sun size={18} aria-hidden /> : <Moon size={18} aria-hidden />}
    </Button>
  );
}

/** Every route sets the document title through `handle.titleKey`. */
function useDocumentTitle() {
  const matches = useMatches();
  const { t } = useI18n();
  const last = [...matches].reverse().find((m) => (m.handle as { titleKey?: string } | undefined)?.titleKey);
  const key = (last?.handle as { titleKey?: string } | undefined)?.titleKey;
  useEffect(() => {
    document.title = key ? `${t(key)} · ${getConfig().appName}` : getConfig().appName;
  }, [key, t]);
}
