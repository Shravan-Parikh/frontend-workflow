import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';

export type Column<T> = {
  key: string;
  header: string;
  cell: (row: T) => ReactNode;
  /** Tailwind width/alignment classes for this column, e.g. 'w-32 text-right'. */
  className?: string;
};

type DataTableProps<T> = {
  rows: readonly T[];
  columns: readonly Column<T>[];
  rowKey: (row: T) => string;
  /** How a row looks on phones (below md). Without it the table scrolls sideways inside its own box. */
  mobileCard?: (row: T) => ReactNode;
  caption: string;
};

/**
 * Table from md up, cards on phones. The table sits in its own overflow-x-auto box, so a wide table
 * never makes the whole page scroll sideways.
 */
export function DataTable<T>({ rows, columns, rowKey, mobileCard, caption }: DataTableProps<T>) {
  return (
    <>
      {mobileCard ? (
        <ul className="flex flex-col gap-2 md:hidden">
          {rows.map((row) => (
            <li key={rowKey(row)} className="rounded-lg border border-border bg-surface p-3">
              {mobileCard(row)}
            </li>
          ))}
        </ul>
      ) : null}
      <div
        className={cn(
          'relative overflow-x-auto rounded-lg border border-border bg-surface',
          mobileCard ? 'hidden md:block' : null,
        )}
      >
        <table className="w-full min-w-160 border-collapse text-left text-body">
          <caption className="sr-only">{caption}</caption>
          <thead className="bg-sunken text-body-sm text-muted">
            <tr>
              {columns.map((c) => (
                <th
                  key={c.key}
                  scope="col"
                  className={cn('h-10 px-4 font-medium whitespace-nowrap', c.className)}
                >
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={rowKey(row)} className="border-t border-border">
                {columns.map((c) => (
                  <td key={c.key} className={cn('h-14 max-w-0 px-4 align-middle', c.className)}>
                    {c.cell(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
