import { cn } from '@/shared/lib/cn';

/** One line, cut with an ellipsis, full text on hover. Use for names, emails, codes in tight places. */
export function Truncate({ children, className }: { children: string; className?: string }) {
  return (
    <span className={cn('block min-w-0 truncate', className)} title={children}>
      {children}
    </span>
  );
}
