// qa-ignore: hardcoded-text — dev-only stress gallery, never shown to users
import { useState } from 'react';
import {
  Button,
  DataTable,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  PageHeader,
  SkeletonRows,
  Truncate,
} from '@/shared/ui';
import { ApiError } from '@/shared/lib/http';

/**
 * Dev/mock-only stress gallery at /__kit (instead of Storybook). Every shared component in its
 * hardest states: very long text, Hindi, empty, error, many rows, narrow widths. The QA gate audits
 * this page like any other, so a component bug is caught once here, not on every screen.
 * Add each new shared component here with its stress states.
 */
const LONG =
  'Extremely long material description that keeps going to test truncation and wrapping in tight spaces';
const HINDI = 'बहुत लंबा सामग्री विवरण जो तंग जगहों में काट-छाँट और रैपिंग जाँचने के लिए चलता रहता है';
type Row = { id: string; name: string; code: string };
const ROWS: Row[] = Array.from({ length: 30 }, (_, i) => ({
  id: String(i),
  name: i % 3 === 0 ? LONG : i % 3 === 1 ? HINDI : `Item ${i}`,
  code: `CODE-${String(i).padStart(5, '0')}-WITH-A-LONG-SUFFIX`,
}));

export function KitGalleryPage() {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title={`Page header with a ${LONG}`}
        subtitle={HINDI}
        actions={
          <>
            <Button variant="secondary">Secondary</Button>
            <Button data-qa-open="kit-dialog" onClick={() => setOpen(true)}>
              Open dialog
            </Button>
          </>
        }
      />
      <section className="grid gap-4 md:grid-cols-3">
        <Field label="Label" hint="Hint text" />
        <Field label={HINDI} error={`Error: ${LONG}`} />
        <Field label="Disabled" disabled defaultValue={LONG} />
      </section>
      <section className="flex flex-wrap gap-2">
        <Button>Primary</Button>
        <Button variant="secondary">Secondary</Button>
        <Button variant="ghost">Ghost</Button>
        <Button variant="danger">Danger</Button>
        <Button size="sm">Small</Button>
        <Button disabled>Disabled</Button>
      </section>
      <section className="grid gap-4 md:grid-cols-2">
        <div className="rounded-lg border border-border bg-surface">
          <EmptyState title={LONG} body={HINDI} />
        </div>
        <div className="rounded-lg border border-border bg-surface">
          <ErrorState error={new ApiError(500, 'server')} onRetry={() => undefined} />
        </div>
        <SkeletonRows rows={3} />
      </section>
      <DataTable
        caption="Stress table"
        rows={ROWS}
        rowKey={(r) => r.id}
        columns={[
          { key: 'name', header: 'Name', cell: (r) => <Truncate>{r.name}</Truncate> },
          { key: 'code', header: 'Code', cell: (r) => <Truncate>{r.code}</Truncate>, className: 'w-56' },
        ]}
        mobileCard={(r) => (
          <div className="min-w-0">
            <Truncate className="font-medium">{r.name}</Truncate>
            <Truncate className="text-body-sm text-muted">{r.code}</Truncate>
          </div>
        )}
      />
      <Dialog
        qa="kit-dialog"
        open={open}
        onOpenChange={setOpen}
        title={LONG}
        description={HINDI}
        footer={<Button onClick={() => setOpen(false)}>Close</Button>}
      >
        <div className="flex flex-col gap-4">
          {Array.from({ length: 12 }, (_, i) => (
            <Field key={i} label={`Field ${i + 1}`} />
          ))}
        </div>
      </Dialog>
    </div>
  );
}
