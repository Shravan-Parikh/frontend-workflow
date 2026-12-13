import { ArrowLeft, Search, X } from 'lucide-react';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useI18n } from '@/shared/i18n/i18n';
import { cn } from '@/shared/lib/cn';
import { Button } from './Button';

/**
 * Page chrome. The shell (src/app/AppShell.tsx) owns the fixed areas and gives each page slots:
 *   header    — the top bar's title area: back arrow, title, search (desktop), actions
 *   subheader — under the top bar: the phone search row when search is open
 *   footer    — docked action bar under the scroll root (form CTAs); toasts sit above it
 * Every page inside the shell renders <Page>; its content goes in the one scroll root
 * (<main data-scroll-root>), so the bars never scroll away and the page never scrolls itself.
 */
export type ShellSlots = {
  header: HTMLElement | null;
  subheader: HTMLElement | null;
  footer: HTMLElement | null;
};
export const ShellSlotsContext = createContext<ShellSlots | null>(null);

export type PageSearch = { value: string; onChange: (v: string) => void; placeholder?: string };

type PageProps = {
  title: string;
  /** Under the title, at the top of the content (counts, context). */
  subtitle?: string;
  /** Back arrow before the title: a path, or true for history back. */
  back?: string | true;
  /** Search: a field in the top bar from md up; on phones an icon that opens a search row. */
  search?: PageSearch;
  /** Top-bar controls (buttons, menus) from md up; on phones they sit at the top of the content unless `mobileActions` is given. */
  actions?: ReactNode;
  /** Phone top-bar controls (below md) when they differ from `actions` (icon buttons). */
  mobileActions?: ReactNode;
  /** Sticky bar at the top of the scroll root: tabs, filters, view toggle (data-qa="toolbar"). */
  toolbar?: ReactNode;
  /** Docked action bar (data-qa="page-footer"), outside the scroll area. */
  footer?: ReactNode;
  /** Show the footer below lg only (desktop puts the actions in the content). */
  footerMobileOnly?: boolean;
  /** Fill the scroll root's height (split views, fit-to-screen pages: add data-fit inside). */
  fill?: boolean;
  /** Content width: `page` (max-w-page) or `narrow` (forms, details). */
  width?: 'page' | 'narrow';
  /** Marks the demo state shown (?state=<s>) for the gate. */
  qaState?: string;
  className?: string;
  children: ReactNode;
};

export function Page({
  title,
  subtitle,
  back,
  search,
  actions,
  mobileActions,
  toolbar,
  footer,
  footerMobileOnly,
  fill,
  width = 'page',
  qaState,
  className,
  children,
}: PageProps) {
  const slots = useContext(ShellSlotsContext);
  const [searching, setSearching] = useState(Boolean(search?.value));
  return (
    <>
      {slots?.header
        ? createPortal(
            <TopBar
              title={title}
              back={back}
              search={search}
              searching={searching}
              setSearching={setSearching}
              actions={actions}
              mobileActions={mobileActions}
            />,
            slots.header,
          )
        : null}
      {slots?.subheader && search && searching
        ? createPortal(
            <div className="border-b border-border bg-surface px-3 py-2 md:hidden" data-qa="search">
              <SearchField search={search} focusOnMount />
            </div>,
            slots.subheader,
          )
        : null}
      {footer && slots?.footer
        ? createPortal(
            <div
              data-qa="page-footer"
              className={cn(
                'flex shrink-0 flex-wrap justify-end gap-3 border-t border-border bg-surface px-4 py-3 md:px-6 max-md:[&>*]:flex-1 max-md:[&>*]:justify-center',
                footerMobileOnly && 'lg:hidden',
              )}
            >
              {footer}
            </div>,
            slots.footer,
          )
        : null}
      <div
        data-qa-state={qaState}
        className={cn(
          'mx-auto flex w-full min-w-0 flex-col gap-4 p-4 md:gap-6 md:p-6',
          width === 'narrow' ? 'max-w-3xl' : 'max-w-page',
          fill && 'h-full min-h-0',
          className,
        )}
      >
        {/* Without a shell (tests, standalone pages) the title still renders, in the content. */}
        {!slots?.header ? <h1 className="text-heading font-semibold break-words text-fg">{title}</h1> : null}
        {toolbar ? (
          <div
            data-qa="toolbar"
            className="sticky top-0 z-10 -mx-4 -mt-4 flex flex-col gap-3 bg-page px-4 pt-4 pb-1 md:-mx-6 md:-mt-6 md:px-6 md:pt-6"
          >
            {toolbar}
          </div>
        ) : null}
        {/* Phones: header actions without phone-specific `mobileActions` sit here, so the title keeps its width. */}
        {slots?.header && actions && !mobileActions ? (
          <div className="flex flex-wrap items-center gap-2 md:hidden">{actions}</div>
        ) : null}
        {subtitle ? <p className="text-body text-muted">{subtitle}</p> : null}
        {children}
      </div>
    </>
  );
}

function TopBar({
  title,
  back,
  search,
  searching,
  setSearching,
  actions,
  mobileActions,
}: {
  title: string;
  back?: string | true;
  search?: PageSearch;
  searching: boolean;
  setSearching: (fn: (s: boolean) => boolean) => void;
  actions?: ReactNode;
  mobileActions?: ReactNode;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  return (
    <>
      {back ? (
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('common.back')}
          onClick={() => (back === true ? navigate(-1) : navigate(back))}
        >
          <ArrowLeft size={20} aria-hidden />
        </Button>
      ) : null}
      <h1 className="min-w-0 flex-1 truncate text-title font-semibold text-fg md:text-heading" title={title}>
        {title}
      </h1>
      {search ? (
        <>
          <div className="hidden w-72 shrink md:block">
            <SearchField search={search} />
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="md:hidden"
            aria-label={searching ? t('common.closeSearch') : t('common.search')}
            aria-expanded={searching}
            data-qa-open="search"
            onClick={() => {
              if (searching) search.onChange('');
              setSearching((s) => !s);
            }}
          >
            {searching ? <X size={20} aria-hidden /> : <Search size={20} aria-hidden />}
          </Button>
        </>
      ) : null}
      {mobileActions ? (
        <>
          <div className="hidden shrink-0 items-center gap-2 md:flex">{actions}</div>
          <div className="flex shrink-0 items-center gap-1 md:hidden">{mobileActions}</div>
        </>
      ) : actions ? (
        // Phones: no room next to the title, so `actions` move to the top of the content (see Page).
        <div className="hidden shrink-0 items-center gap-2 md:flex">{actions}</div>
      ) : null}
    </>
  );
}

/** Search input that reports after a short pause (server search), with a clear button. */
export function SearchField({ search, focusOnMount }: { search: PageSearch; focusOnMount?: boolean }) {
  const { t } = useI18n();
  const ref = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(search.value);
  const { onChange, value } = search;
  useEffect(() => setDraft(value), [value]);
  useEffect(() => {
    if (focusOnMount) ref.current?.focus();
  }, [focusOnMount]);
  useEffect(() => {
    if (draft === value) return;
    const id = window.setTimeout(() => onChange(draft), 300);
    return () => window.clearTimeout(id);
  }, [draft, value, onChange]);
  const label = search.placeholder ?? t('common.search');
  return (
    <label className="flex h-10 min-w-0 items-center gap-2 rounded-md border border-border-strong bg-surface pr-1 pl-3 focus-within:ring-2 focus-within:ring-focus">
      <Search size={16} aria-hidden className="shrink-0 text-subtle" />
      <input
        ref={ref}
        type="search"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder={label}
        aria-label={label}
        className="min-w-0 flex-1 bg-transparent text-body text-fg outline-none placeholder:text-subtle [&::-webkit-search-cancel-button]:hidden"
      />
      {draft ? (
        <button
          type="button"
          aria-label={t('common.clearSearch')}
          onClick={() => {
            setDraft('');
            onChange('');
            ref.current?.focus();
          }}
          className="relative flex size-8 shrink-0 items-center justify-center rounded-md text-muted before:absolute before:-inset-1.5 before:content-[''] hover:bg-sunken"
        >
          <X size={14} aria-hidden />
        </button>
      ) : null}
    </label>
  );
}
