/**
 * Calendar days as ISO `YYYY-MM-DD` strings in the user's local time (filters, date pickers).
 * Convert to the API's format in the feature's api/*.ts, never in components. If the design fixes a
 * time zone (e.g. the plant's), format with `timeZone` in formatDay / formatDateTime.
 */
export const isoDay = (y: number, m0: number, d: number): string =>
  `${String(y).padStart(4, '0')}-${String(m0 + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

export const toIsoDate = (d: Date): string => isoDay(d.getFullYear(), d.getMonth(), d.getDate());

/** `YYYY-MM-DD` → local Date at midnight, or null if it isn't one. */
export function fromIsoDate(iso: string | null | undefined): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? '');
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

export const todayIso = (): string => toIsoDate(new Date());

/** 42 days (6 weeks, Monday first) covering the month, for a calendar grid. */
export function monthGrid(year: number, month0: number): Date[] {
  const offset = (new Date(year, month0, 1).getDay() + 6) % 7;
  return Array.from({ length: 42 }, (_, i) => new Date(year, month0, 1 - offset + i));
}

/** Mo–Su short names in the locale (no i18n keys needed). 2024-01-01 was a Monday. */
export function weekdayNames(locale: string, width: 'narrow' | 'short' = 'short'): string[] {
  const f = new Intl.DateTimeFormat(locale, { weekday: width });
  return Array.from({ length: 7 }, (_, i) => f.format(new Date(2024, 0, 1 + i)));
}

/** `YYYY-MM-DD` → "21/11/26" style (locale order), '' for none. */
export function formatDay(iso: string | null | undefined, locale: string, timeZone?: string): string {
  const d = fromIsoDate(iso);
  if (!d) return '';
  return new Intl.DateTimeFormat(locale, {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    timeZone,
  }).format(d);
}

/** Timestamp (ms, ISO string or Date) → date + time, '—' for none. */
export function formatDateTime(
  v: number | string | Date | null | undefined,
  locale: string,
  timeZone?: string,
): string {
  if (v == null || v === '') return '—';
  const d = v instanceof Date ? v : new Date(v);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat(locale, {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
  }).format(d);
}

export function formatMonth(year: number, month0: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(
    new Date(year, month0, 1),
  );
}
