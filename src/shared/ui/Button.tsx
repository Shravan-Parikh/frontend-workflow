import { forwardRef, type ButtonHTMLAttributes } from 'react';
import { cn } from '@/shared/lib/cn';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
type Size = 'md' | 'sm' | 'icon';

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-primary text-on-primary hover:bg-primary-hover',
  secondary: 'border border-border-strong bg-surface text-fg hover:bg-sunken',
  ghost: 'bg-transparent text-fg hover:bg-sunken',
  danger: 'bg-danger-solid text-on-primary hover:opacity-90',
};
// Every size keeps a 44px hit area on touch screens: the visible box can be smaller, the
// invisible ::before grows it (the gate's small-tap-target check understands this).
const SIZES: Record<Size, string> = {
  md: 'h-10 px-4 text-body gap-2',
  sm: 'h-8 px-3 text-body-sm gap-1.5',
  icon: 'size-9 justify-center',
};

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size };

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'primary', size = 'md', className, type = 'button', ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(
        'relative inline-flex shrink-0 items-center rounded-md font-medium whitespace-nowrap transition-colors',
        'before:absolute before:-inset-x-1 before:top-1/2 before:h-11 before:min-w-11 before:-translate-y-1/2 before:content-[""]',
        'disabled:pointer-events-none disabled:opacity-50',
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...props}
    />
  );
});
