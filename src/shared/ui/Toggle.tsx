import type { LucideIcon } from 'lucide-react';
import { cn } from '@/shared/lib/cn';

/** On/off switch (36×20 track, 44px hit area). `label` is the accessible name. */
export function Switch({
  checked,
  onChange,
  label,
  disabled,
  className,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors before:absolute before:-inset-3 before:content-[""] disabled:opacity-50',
        checked ? 'justify-end bg-primary' : 'justify-start bg-border-strong',
        className,
      )}
    >
      <span aria-hidden className="size-4 rounded-full bg-surface shadow-card" />
    </button>
  );
}

export type SegmentOption<T extends string> = { value: T; label: string; icon?: LucideIcon };

/**
 * Segmented control: tabs (`role="tablist"`) or a view toggle (`iconOnly`: icons with the label as
 * the accessible name, e.g. Cards | Table | Split). Fixed segments, so switching language keeps
 * the layout; labels truncate.
 */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
  iconOnly,
  className,
}: {
  value: T;
  onChange: (v: T) => void;
  options: readonly SegmentOption<T>[];
  /** Accessible name of the group. */
  label: string;
  iconOnly?: boolean;
  className?: string;
}) {
  return (
    <div
      role={iconOnly ? 'group' : 'tablist'}
      aria-label={label}
      className={cn('flex h-10 min-w-0 shrink-0 gap-1 rounded-md bg-sunken p-1', className)}
    >
      {options.map((o) => {
        const active = o.value === value;
        const Icon = o.icon;
        return (
          <button
            key={o.value}
            type="button"
            {...(iconOnly
              ? { 'aria-pressed': active, 'aria-label': o.label }
              : { role: 'tab', 'aria-selected': active })}
            onClick={() => onChange(o.value)}
            className={cn(
              'relative flex min-w-0 items-center justify-center gap-1.5 rounded-sm px-3 text-body before:absolute before:inset-x-0 before:-inset-y-1 before:content-[""]',
              iconOnly ? 'w-9 px-0' : 'flex-1',
              active
                ? 'bg-surface font-semibold text-fg shadow-card'
                : 'font-medium text-muted hover:text-fg',
            )}
          >
            {Icon ? <Icon size={16} aria-hidden className="shrink-0" /> : null}
            {iconOnly ? null : <span className="truncate">{o.label}</span>}
          </button>
        );
      })}
    </div>
  );
}
