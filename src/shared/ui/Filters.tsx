import { ChevronDown, ListFilter } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { useIsDesktop } from '@/shared/hooks/useMediaQuery';
import { useI18n } from '@/shared/i18n/i18n';
import { cn } from '@/shared/lib/cn';
import { qaOpenRequested } from '@/shared/qa';
import { DatePicker, NO_DATES, type DateRange } from './DatePicker';
import { Select, type Option } from './Select';

/**
 * One config, two layouts. Phones/tablets: a collapsible "Filters" card (count of applied filters,
 * fields in a 2-column grid, Clear all). Desktop (lg): a row of filter pills, then `trailing`
 * (view toggle …). Values belong in the URL (search params) and are sent to the server, so a filter
 * covers every page, not only the loaded rows.
 *
 * Gate hooks: the card is data-qa="filters" (`?open=filters` opens it), each field is
 * `filter-<key>` (`?open=filter-<key>` opens its panel).
 */
export type FilterField =
  | {
      kind: 'select';
      key: string;
      label: string;
      value: string;
      onChange: (v: string) => void;
      options: readonly Option[];
      /** Label of the "no filter" row and value (default "All"). */
      allLabel?: string;
      searchable?: boolean;
      onSearch?: (q: string) => void;
    }
  | {
      kind: 'date';
      key: string;
      label: string;
      value: DateRange;
      onChange: (v: DateRange) => void;
      range?: boolean;
      min?: string;
      max?: string;
    };

const isSet = (f: FilterField) => (f.kind === 'date' ? Boolean(f.value.from) : Boolean(f.value));

export function Filters({
  fields,
  defaultOpen = false,
  trailing,
  className,
}: {
  fields: readonly FilterField[];
  defaultOpen?: boolean;
  /** After the filters: right of the pills on desktop, under the card on phones. */
  trailing?: ReactNode;
  className?: string;
}) {
  const desktop = useIsDesktop();
  const { t } = useI18n();
  const bodyId = useId();
  const [open, setOpen] = useState(
    () => defaultOpen || qaOpenRequested('filters') || fields.some((f) => qaOpenRequested(`filter-${f.key}`)),
  );
  const applied = fields.filter(isSet).length;
  const clearAll = () => {
    for (const f of fields) {
      if (!isSet(f)) continue;
      if (f.kind === 'date') f.onChange(NO_DATES);
      else f.onChange('');
    }
  };
  const clear = applied ? (
    <button
      type="button"
      onClick={clearAll}
      className="relative h-10 shrink-0 px-2 text-body font-medium text-primary before:absolute before:inset-x-0 before:-inset-y-0.5 before:content-['']"
    >
      {t('filters.clear')}
    </button>
  ) : null;

  const field = (f: FilterField, pill: boolean) =>
    f.kind === 'select' ? (
      <Select
        key={f.key}
        qa={`filter-${f.key}`}
        appearance={pill ? 'pill' : 'field'}
        label={f.label}
        value={f.value}
        onChange={f.onChange}
        options={f.options}
        allLabel={f.allLabel ?? t('filters.all')}
        searchable={f.searchable}
        onSearch={f.onSearch}
      />
    ) : (
      <DatePicker
        key={f.key}
        qa={`filter-${f.key}`}
        label={f.label}
        hideLabel={pill}
        value={f.value}
        onChange={f.onChange}
        range={f.range}
        min={f.min}
        max={f.max}
        className={pill ? 'w-64' : 'col-span-2'}
      />
    );

  if (desktop)
    return (
      <div className={cn('flex min-w-0 items-center gap-3', className)}>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
          {fields.map((f) => field(f, true))}
          {clear}
        </div>
        {trailing}
      </div>
    );

  return (
    <div className={cn('flex min-w-0 flex-col gap-3', className)}>
      <section
        data-qa="filters"
        className="flex min-w-0 flex-col rounded-lg border border-border bg-surface px-4"
      >
        <button
          type="button"
          data-qa-open="filters"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen((o) => !o)}
          className="flex h-12 w-full min-w-0 items-center gap-2 text-left"
        >
          <ListFilter size={18} aria-hidden className="shrink-0 text-fg" />
          <span className="min-w-0 flex-1 truncate text-body font-semibold text-fg">
            {t('filters.title')}
          </span>
          {applied ? (
            <span className="shrink-0 text-caption font-medium text-primary">
              {t('filters.applied', { count: applied })}
            </span>
          ) : null}
          <ChevronDown
            size={18}
            aria-hidden
            className={cn('shrink-0 text-fg transition-transform', open && 'rotate-180')}
          />
        </button>
        {open ? (
          <div id={bodyId} className="flex flex-col gap-3 pb-4">
            <div className="grid grid-cols-2 gap-3">{fields.map((f) => field(f, false))}</div>
            {clear ? <div className="-ml-2">{clear}</div> : null}
          </div>
        ) : null}
      </section>
      {trailing ? <div className="flex justify-end">{trailing}</div> : null}
    </div>
  );
}
