import { forwardRef, useId, type InputHTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';

/** The input box look, shared by Field, Select and DatePicker triggers so they line up in a form. */
export const fieldBox = (error?: boolean) =>
  cn(
    'h-10 w-full min-w-0 rounded-md border bg-surface px-3 text-body text-fg placeholder:text-subtle',
    error ? 'border-danger' : 'border-border-strong',
  );

/** The label look, shared by Field, Select and DatePicker. */
export const labelClass = 'text-body-sm font-medium text-fg';

type FieldProps = InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  hint?: string;
  error?: string;
  endAdornment?: ReactNode;
};

/** Label + input + hint + inline error, wired with aria-describedby. A placeholder is never the label. */
export const Field = forwardRef<HTMLInputElement, FieldProps>(function Field(
  { label, hint, error, endAdornment, className, id, ...props },
  ref,
) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined;
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <label htmlFor={inputId} className={labelClass}>
        {label}
      </label>
      <div className="relative">
        <input
          ref={ref}
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={cn(fieldBox(!!error), endAdornment ? 'pr-11' : null)}
          {...props}
        />
        {endAdornment ? (
          <div data-adornment className="absolute inset-y-0 right-0 flex items-center pr-1">
            {endAdornment}
          </div>
        ) : null}
      </div>
      {hint && !error ? (
        <p id={hintId} className="text-caption text-muted">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} role="alert" className="text-caption text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
});
