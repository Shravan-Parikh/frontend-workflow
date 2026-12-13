import * as Popover from '@radix-ui/react-popover';
import { Calendar, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { useI18n } from '@/shared/i18n/i18n';
import { cn } from '@/shared/lib/cn';
import { formatDay, formatMonth, fromIsoDate, monthGrid, toIsoDate, weekdayNames } from '@/shared/lib/dates';
import { qaOpenRequested } from '@/shared/qa';
import { Button } from './Button';
import { fieldBox, labelClass } from './Field';

/** ISO `YYYY-MM-DD` days; '' = none. A single date is `{ from: d, to: d }`. */
export type DateRange = { from: string; to: string };
export const NO_DATES: DateRange = { from: '', to: '' };

type Props = {
  label: string;
  hideLabel?: boolean;
  /** Range (default) or a single day. */
  range?: boolean;
  value: DateRange;
  onChange: (value: DateRange) => void;
  /** Earliest / latest selectable day (ISO). */
  min?: string;
  max?: string;
  /** data-qa of the panel + data-qa-open of the trigger; `?open=<qa>` opens it on load. */
  qa?: string;
  error?: string;
  className?: string;
};

/**
 * Date or date-range field that opens a calendar popover: month header with arrows, the two picked
 * days, a Monday-first grid (ends = primary, days between = primary-soft, other month = subtle),
 * Cancel / Apply. Nothing changes until Apply. The × clears the value.
 */
export function DatePicker({
  label,
  hideLabel,
  range = true,
  value,
  onChange,
  min,
  max,
  qa,
  error,
  className,
}: Props) {
  const { t, intlLocale } = useI18n();
  const id = useId();
  const [open, setOpen] = useState(() => qaOpenRequested(qa));
  const [draft, setDraft] = useState<DateRange>(value);
  const start = fromIsoDate(value.from) ?? new Date();
  const [view, setView] = useState({ y: start.getFullYear(), m: start.getMonth() });
  const days = useMemo(() => monthGrid(view.y, view.m), [view]);
  const weekdays = useMemo(() => weekdayNames(intlLocale), [intlLocale]);
  const monthName = formatMonth(view.y, view.m, intlLocale);
  const has = Boolean(value.from);
  const text = has
    ? range && value.to && value.to !== value.from
      ? `${formatDay(value.from, intlLocale)} – ${formatDay(value.to, intlLocale)}`
      : formatDay(value.from, intlLocale)
    : range
      ? t('date.rangePlaceholder')
      : t('date.placeholder');

  const pick = (iso: string) => {
    if (!range) return setDraft({ from: iso, to: iso });
    if (!draft.from || draft.to) return setDraft({ from: iso, to: '' });
    return setDraft(iso < draft.from ? { from: iso, to: draft.from } : { from: draft.from, to: iso });
  };
  const move = (d: number) =>
    setView(({ y, m }) => {
      const n = new Date(y, m + d, 1);
      return { y: n.getFullYear(), m: n.getMonth() };
    });

  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <span id={`${id}-label`} className={cn(labelClass, hideLabel ? 'sr-only' : null)}>
        {label}
      </span>
      <Popover.Root
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (o) {
            setDraft(value);
            const s = fromIsoDate(value.from);
            if (s) setView({ y: s.getFullYear(), m: s.getMonth() });
          }
        }}
      >
        <div
          className={cn(
            fieldBox(!!error),
            'flex items-center gap-1 pr-1',
            open && 'ring-2 ring-focus ring-inset',
          )}
        >
          <Popover.Trigger asChild>
            <button
              type="button"
              data-qa-open={qa}
              aria-label={`${label}: ${text}`}
              aria-describedby={error ? `${id}-error` : undefined}
              className="flex h-full min-w-0 flex-1 items-center gap-2 text-left outline-none"
            >
              <Calendar size={16} aria-hidden className="shrink-0 text-muted" />
              <span className={cn('min-w-0 flex-1 truncate tabular-nums', has ? 'text-fg' : 'text-subtle')}>
                {text}
              </span>
            </button>
          </Popover.Trigger>
          {has ? (
            <button
              type="button"
              aria-label={t('date.clear')}
              onClick={() => onChange(NO_DATES)}
              className="relative flex size-8 shrink-0 items-center justify-center rounded-md text-muted before:absolute before:-inset-1.5 before:content-[''] hover:bg-sunken"
            >
              <X size={16} aria-hidden />
            </button>
          ) : null}
        </div>
        <Popover.Portal>
          <Popover.Content
            data-qa={qa}
            sideOffset={6}
            collisionPadding={12}
            aria-label={label}
            className="z-50 flex w-88 max-w-(--radix-popover-content-available-width) flex-col gap-4 rounded-xl border border-border bg-surface p-4 shadow-raised outline-none"
          >
            <div className="flex items-center justify-between gap-2">
              <Button variant="ghost" size="icon" aria-label={t('date.prevMonth')} onClick={() => move(-1)}>
                <ChevronLeft size={18} aria-hidden />
              </Button>
              <span aria-live="polite" className="min-w-0 truncate text-body font-semibold text-fg">
                {monthName}
              </span>
              <Button variant="ghost" size="icon" aria-label={t('date.nextMonth')} onClick={() => move(1)}>
                <ChevronRight size={18} aria-hidden />
              </Button>
            </div>
            {range ? (
              <div className="flex items-center gap-2 text-body tabular-nums">
                <span
                  className={cn(
                    'min-w-0 flex-1 truncate rounded-md bg-sunken px-3 py-2',
                    draft.from ? 'text-fg' : 'text-subtle',
                  )}
                >
                  {draft.from ? formatDay(draft.from, intlLocale) : t('date.start')}
                </span>
                <span aria-hidden className="text-muted">
                  –
                </span>
                <span
                  className={cn(
                    'min-w-0 flex-1 truncate rounded-md bg-sunken px-3 py-2',
                    draft.to ? 'text-fg' : 'text-subtle',
                  )}
                >
                  {draft.to ? formatDay(draft.to, intlLocale) : t('date.end')}
                </span>
              </div>
            ) : null}
            <div className="grid grid-cols-7 gap-1" role="group" aria-label={monthName}>
              {weekdays.map((d) => (
                <span
                  key={d}
                  aria-hidden
                  className="flex h-7 items-center justify-center text-caption font-medium text-muted"
                >
                  {d}
                </span>
              ))}
              {days.map((d) => {
                const iso = toIsoDate(d);
                const other = d.getMonth() !== view.m;
                const disabled = Boolean((min && iso < min) || (max && iso > max));
                const isEdge = iso === draft.from || iso === draft.to;
                const inRange = Boolean(
                  range && draft.from && draft.to && draft.from < iso && iso < draft.to,
                );
                return (
                  <button
                    key={iso}
                    type="button"
                    disabled={disabled}
                    aria-pressed={isEdge}
                    aria-label={formatDay(iso, intlLocale)}
                    onClick={() => pick(iso)}
                    className={cn(
                      'flex h-9 items-center justify-center rounded-md text-body tabular-nums',
                      isEdge
                        ? 'bg-primary text-on-primary'
                        : inRange
                          ? 'bg-primary-soft text-fg'
                          : other || disabled
                            ? 'text-subtle'
                            : 'text-fg hover:bg-sunken',
                      disabled && 'cursor-not-allowed',
                    )}
                  >
                    {d.getDate()}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setOpen(false)}>
                {t('common.cancel')}
              </Button>
              <Button
                size="sm"
                disabled={!draft.from}
                onClick={() => {
                  onChange({ from: draft.from, to: draft.to || draft.from });
                  setOpen(false);
                }}
              >
                {t('common.apply')}
              </Button>
            </div>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-caption text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Same as <DatePicker range>. */
export function DateRangePicker(props: Omit<Props, 'range'>) {
  return <DatePicker {...props} range />;
}
