import * as Popover from '@radix-ui/react-popover';
import { Check, ChevronDown, Search } from 'lucide-react';
import { useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useI18n } from '@/shared/i18n/i18n';
import { cn } from '@/shared/lib/cn';
import { qaOpenRequested } from '@/shared/qa';
import { fieldBox, labelClass } from './Field';
import { KeepTokens } from './KeepTokens';

export type Option = { value: string; label: string; hint?: string };

type SelectProps = {
  label: string;
  /** Keep the label for screen readers only (filter pills, table cells). */
  hideLabel?: boolean;
  /** '' = nothing selected. */
  value: string;
  onChange: (value: string) => void;
  options: readonly Option[];
  placeholder?: string;
  /** Search box at the top of the panel. Default: on for more than 6 options. */
  searchable?: boolean;
  searchPlaceholder?: string;
  /** Server-side autocomplete: called with the typed text (the options prop is then the result). */
  onSearch?: (q: string) => void;
  /** Adds a first row with value '' that clears the choice (filters: "All"). */
  allLabel?: string;
  error?: string;
  disabled?: boolean;
  /** `field` = form field (label above). `pill` = filter pill "Label  Value ⌄". */
  appearance?: 'field' | 'pill';
  /** data-qa of the panel + data-qa-open of the trigger; `?open=<qa>` opens it on load. */
  qa?: string;
  /** Form field name (forms, gate flows). */
  name?: string;
  leading?: ReactNode;
  className?: string;
};

/**
 * Dropdown select with an optional search box, keyboard (arrows + Enter) and a "no results" row.
 * Panel = popover, as wide as the trigger, never taller than the space left on screen.
 */
export function Select({
  label,
  hideLabel,
  value,
  onChange,
  options,
  placeholder,
  searchable = options.length > 6,
  searchPlaceholder,
  onSearch,
  allLabel,
  error,
  disabled,
  appearance = 'field',
  qa,
  name,
  leading,
  className,
}: SelectProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(() => qaOpenRequested(qa));
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const id = useId();
  const searchRef = useRef<HTMLInputElement>(null);
  const pill = appearance === 'pill';

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered =
      q && !onSearch
        ? options.filter((o) => `${o.label} ${o.hint ?? ''}`.toLowerCase().includes(q))
        : options;
    return allLabel && !q ? [{ value: '', label: allLabel }, ...filtered] : filtered;
  }, [options, query, allLabel, onSearch]);

  const selected = options.find((o) => o.value === value);
  const shown = selected?.label ?? (allLabel && !value ? allLabel : null);
  const empty = placeholder ?? t('common.selectPlaceholder');

  const pick = (o: Option) => {
    onChange(o.value);
    setOpen(false);
  };

  const onListKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => Math.min(rows.length - 1, a + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === 'Enter' && rows[active]) {
      e.preventDefault();
      pick(rows[active]);
    }
  };

  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', pill && 'shrink', className)}>
      <span id={`${id}-label`} className={cn(labelClass, hideLabel || pill ? 'sr-only' : null)}>
        {label}
      </span>
      <Popover.Root
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          setQuery('');
          setActive(0);
        }}
      >
        <Popover.Trigger asChild disabled={disabled}>
          <button
            type="button"
            name={name}
            data-name={name}
            role="combobox"
            aria-expanded={open}
            aria-controls={`${id}-list`}
            aria-haspopup="listbox"
            aria-labelledby={`${id}-label ${id}-value`}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : undefined}
            data-qa-open={qa}
            className={cn(
              pill
                ? 'flex h-10 max-w-72 min-w-0 items-center gap-2 rounded-md border border-border-strong bg-surface px-3 text-body'
                : cn(fieldBox(!!error), 'flex items-center gap-2 text-left'),
              open && 'ring-2 ring-focus ring-inset',
              disabled && 'opacity-50',
            )}
          >
            {leading ? <span className="flex shrink-0 text-muted">{leading}</span> : null}
            {pill ? (
              <span aria-hidden className="shrink-0 text-muted">
                {label}
              </span>
            ) : null}
            <span
              id={`${id}-value`}
              className={cn(
                'min-w-0 flex-1 truncate',
                pill && 'font-medium',
                shown ? 'text-fg' : 'text-subtle',
              )}
            >
              {shown ?? empty}
            </span>
            <ChevronDown size={16} aria-hidden className="shrink-0 text-muted" />
          </button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            data-qa={qa}
            align="start"
            sideOffset={4}
            collisionPadding={12}
            onOpenAutoFocus={(e) => {
              if (searchable) {
                e.preventDefault();
                searchRef.current?.focus();
              }
            }}
            onKeyDown={onListKey}
            className={cn(
              'z-50 flex max-h-(--radix-popover-content-available-height) flex-col gap-1 overflow-hidden rounded-lg border border-border bg-surface p-2 shadow-raised outline-none',
              pill
                ? 'w-72 max-w-(--radix-popover-content-available-width)'
                : 'w-(--radix-popover-trigger-width) min-w-44',
            )}
          >
            {searchable ? (
              <label className="flex h-10 shrink-0 items-center gap-2 rounded-md bg-sunken px-3">
                <Search size={16} aria-hidden className="shrink-0 text-muted" />
                <input
                  ref={searchRef}
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setActive(0);
                    onSearch?.(e.target.value);
                  }}
                  placeholder={searchPlaceholder ?? t('common.search')}
                  aria-label={searchPlaceholder ?? t('common.search')}
                  aria-controls={`${id}-list`}
                  className="min-w-0 flex-1 bg-transparent text-body text-fg outline-none placeholder:text-subtle"
                />
              </label>
            ) : null}
            <ul
              id={`${id}-list`}
              role="listbox"
              aria-labelledby={`${id}-label`}
              className="relative flex min-h-0 flex-col gap-0.5 overflow-y-auto"
            >
              {rows.length === 0 ? (
                <li data-qa="select-no-results" className="px-3 py-2.5 text-body text-muted">
                  {t('common.noResults')}
                </li>
              ) : (
                rows.map((o, i) => {
                  const isSel = o.value === value;
                  return (
                    // Keyboard: arrows + Enter are handled on the panel (onListKey), like a native listbox.
                    // eslint-disable-next-line jsx-a11y/click-events-have-key-events
                    <li
                      key={o.value || '__all'}
                      role="option"
                      aria-selected={isSel}
                      onMouseEnter={() => setActive(i)}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => pick(o)}
                      className={cn(
                        'flex min-h-11 shrink-0 cursor-pointer items-center gap-2 rounded-md px-3 py-2 text-body',
                        isSel ? 'bg-primary-soft text-fg' : 'text-fg',
                        i === active && !isSel && 'bg-sunken',
                      )}
                    >
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="break-words">
                          <KeepTokens text={o.label} />
                        </span>
                        {o.hint ? (
                          <span className="text-caption break-words text-muted">
                            <KeepTokens text={o.hint} />
                          </span>
                        ) : null}
                      </span>
                      {isSel ? <Check size={16} aria-hidden className="shrink-0 text-primary" /> : null}
                    </li>
                  );
                })
              )}
            </ul>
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

/** Unique options from list rows, sorted by label (filters built from what a list holds). */
export function optionsFrom<T>(
  rows: readonly T[] | undefined,
  pick: (row: T) => string | null | undefined,
  label?: (row: T) => string,
): Option[] {
  const seen = new Map<string, string>();
  for (const r of rows ?? []) {
    const v = pick(r);
    if (v && !seen.has(v)) seen.set(v, label ? label(r) : v);
  }
  return [...seen.entries()]
    .sort((a, b) => a[1].localeCompare(b[1]))
    .map(([value, l]) => ({ value, label: l }));
}
