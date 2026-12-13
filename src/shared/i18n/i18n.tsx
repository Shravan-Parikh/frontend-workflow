import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import en from './messages/en.json';
import hi from './messages/hi.json';

/**
 * Tiny i18n layer. All user-facing text lives in messages/<locale>.json.
 * Add a locale: add its JSON, add it to MESSAGES and LOCALES. Remove Hindi if the app is English-only.
 * A missing key renders as ⟦key⟧ so the QA gate (raw-i18n-key) catches it.
 */
const MESSAGES = { en, hi } as const;
export type Locale = keyof typeof MESSAGES;
export const LOCALES: readonly Locale[] = ['en', 'hi'];
export const DEFAULT_LOCALE: Locale = 'en';
export const LOCALE_KEY = 'fw.locale';

type Vars = Record<string, string | number>;
type Translate = (key: string, vars?: Vars) => string;

function lookup(locale: Locale, key: string): string | undefined {
  let node: unknown = MESSAGES[locale];
  for (const part of key.split('.')) {
    if (node && typeof node === 'object' && part in node) node = (node as Record<string, unknown>)[part];
    else return undefined;
  }
  return typeof node === 'string' ? node : undefined;
}

const readLocale = (): Locale => {
  const stored = localStorage.getItem(LOCALE_KEY);
  return stored && (LOCALES as readonly string[]).includes(stored) ? (stored as Locale) : DEFAULT_LOCALE;
};

type I18nValue = {
  locale: Locale;
  setLocale: (l: Locale) => void;
  t: Translate;
  formatNumber: (n: number) => string;
  /** BCP 47 tag for Intl (dates, numbers) in the current locale. */
  intlLocale: string;
};
const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(readLocale);

  const setLocale = useCallback((next: Locale) => {
    localStorage.setItem(LOCALE_KEY, next);
    setLocaleState(next);
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const value = useMemo<I18nValue>(() => {
    const t: Translate = (key, vars) => {
      const template = lookup(locale, key) ?? lookup(DEFAULT_LOCALE, key);
      if (template === undefined) return `⟦${key}⟧`;
      return vars
        ? template.replace(/\{(\w+)\}/g, (_, name: string) => String(vars[name] ?? `{${name}}`))
        : template;
    };
    const intlLocale = locale === 'hi' ? 'hi-IN' : 'en-IN';
    const nf = new Intl.NumberFormat(intlLocale);
    return { locale, setLocale, t, formatNumber: (n) => nf.format(n), intlLocale };
  }, [locale, setLocale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used inside I18nProvider');
  return ctx;
}
