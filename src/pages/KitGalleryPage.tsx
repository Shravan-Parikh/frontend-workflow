// qa-ignore: hardcoded-text — dev-only stress gallery, never shown to users
import { LayoutGrid, Pencil, Rows3, Table2, Trash2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import toast from 'react-hot-toast';
import { ApiError } from '@/shared/lib/http';
import { useQaOpen } from '@/shared/qa';
import {
  ActionMenu,
  Button,
  ConfirmDialog,
  DataTable,
  DatePicker,
  Dialog,
  EmptyState,
  ErrorState,
  Field,
  Filters,
  KebabMenu,
  LoadSentinel,
  NO_DATES,
  Page,
  ResultDialog,
  Segmented,
  Select,
  SkeletonRows,
  SplitItem,
  SplitView,
  Switch,
  Timeline,
  Truncate,
  type DateRange,
  type Option,
} from '@/shared/ui';
import { PhotoCapture, QrScanner } from '@/shared/ui/Camera';

/**
 * Dev/mock-only stress gallery at /__kit (instead of Storybook). Every shared component in its
 * hardest states: very long text, Hindi, empty, error, many rows, narrow widths. The QA gate audits
 * this page like any other, so a component bug is caught once here, not on every screen.
 * Add each new shared component here with its stress states. `?open=<qa>` opens any of them.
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
const OPTIONS: Option[] = [
  { value: 'a', label: 'Short' },
  { value: 'b', label: LONG, hint: 'Hint under a long option' },
  { value: 'c', label: HINDI },
  ...Array.from({ length: 20 }, (_, i) => ({ value: `o${i}`, label: `Option ${i + 1}` })),
];

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-3">
      <h2 className="text-title font-semibold text-fg">{title}</h2>
      {children}
    </section>
  );
}

export function KitGalleryPage() {
  const [open, setOpen] = useQaOpen('kit-dialog');
  const [centered, setCentered] = useQaOpen('kit-centered');
  const [confirm, setConfirm] = useQaOpen('kit-confirm');
  const [result, setResult] = useQaOpen('result-dialog');
  const [camera, setCamera] = useQaOpen('kit-camera');
  const [photo, setPhoto] = useState<string | null>(null);
  const [scanned, setScanned] = useState('');
  const [sel, setSel] = useState('');
  const [selLong, setSelLong] = useState('b');
  const [day, setDay] = useState<DateRange>(NO_DATES);
  const [range, setRange] = useState<DateRange>({ from: '2026-11-03', to: '2026-11-21' });
  const [status, setStatus] = useState('');
  const [on, setOn] = useState(true);
  const [tab, setTab] = useState<'one' | 'two' | 'three'>('one');
  const [view, setView] = useState<'cards' | 'table' | 'split'>('cards');
  const [picked, setPicked] = useState('0');
  const [search, setSearch] = useState('');
  const [loaded, setLoaded] = useState(5);

  return (
    <Page
      title={`Page title with a ${LONG}`}
      subtitle={HINDI}
      search={{ value: search, onChange: setSearch, placeholder: 'Search the gallery' }}
      actions={
        <ActionMenu
          qa="kit-menu"
          trigger={<Button variant="secondary">Menu</Button>}
          items={[
            { key: 'edit', label: 'Edit', icon: Pencil, onSelect: () => toast.success('Edit') },
            { key: 'long', label: LONG, onSelect: () => undefined },
            { key: 'delete', label: 'Delete', icon: Trash2, danger: true, onSelect: () => setConfirm(true) },
          ]}
        />
      }
      footer={
        <>
          <Button variant="secondary" onClick={() => toast.success(`Toast: ${LONG}`)}>
            Show toast
          </Button>
          <Button data-qa-open="result-dialog" onClick={() => setResult(true)}>
            Submit
          </Button>
        </>
      }
    >
      <Section title="Buttons, fields, toggles">
        <div className="flex flex-wrap gap-2">
          <Button data-qa-open="kit-dialog" onClick={() => setOpen(true)}>
            Sheet dialog
          </Button>
          <Button variant="secondary" data-qa-open="kit-centered" onClick={() => setCentered(true)}>
            Centred dialog
          </Button>
          <Button variant="danger" data-qa-open="kit-confirm" onClick={() => setConfirm(true)}>
            Confirm
          </Button>
          <Button variant="ghost">Ghost</Button>
          <Button size="sm">Small</Button>
          <Button disabled>Disabled</Button>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          <Field label="Label" hint="Hint text" />
          <Field label={HINDI} error={`Error: ${LONG}`} />
          <Field label="Disabled" disabled defaultValue={LONG} />
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <Switch checked={on} onChange={setOn} label="Switch" />
          <Switch checked={false} onChange={() => undefined} label="Disabled switch" disabled />
          <Segmented
            label="Tabs"
            value={tab}
            onChange={setTab}
            className="w-full max-w-md"
            options={[
              { value: 'one', label: 'Pending' },
              { value: 'two', label: LONG },
              { value: 'three', label: HINDI },
            ]}
          />
          <Segmented
            label="View"
            iconOnly
            value={view}
            onChange={setView}
            options={[
              { value: 'cards', label: 'Cards', icon: LayoutGrid },
              { value: 'table', label: 'Table', icon: Table2 },
              { value: 'split', label: 'Split', icon: Rows3 },
            ]}
          />
        </div>
      </Section>

      <Section title="Select and date pickers">
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <Select qa="kit-select" label="Searchable select" value={sel} onChange={setSel} options={OPTIONS} />
          <Select
            label={HINDI}
            value={selLong}
            onChange={setSelLong}
            options={OPTIONS}
            error={`Error: ${LONG}`}
          />
          <Select label="No options" value="" onChange={() => undefined} options={[]} searchable />
          <Select label="Disabled" value="a" onChange={() => undefined} options={OPTIONS} disabled />
          <DatePicker qa="kit-date" label="Single date" range={false} value={day} onChange={setDay} />
          <DatePicker qa="kit-range" label="Date range" value={range} onChange={setRange} max="2026-12-31" />
          <DatePicker label="With error" value={NO_DATES} onChange={() => undefined} error="Pick a date" />
        </div>
      </Section>

      <Section title="Filters">
        <Filters
          fields={[
            {
              kind: 'select',
              key: 'status',
              label: 'Status',
              value: status,
              onChange: setStatus,
              options: OPTIONS,
            },
            {
              kind: 'select',
              key: 'long',
              label: LONG,
              value: 'b',
              onChange: () => undefined,
              options: OPTIONS,
            },
            { kind: 'date', key: 'date', label: 'Date', value: range, onChange: setRange },
          ]}
          trailing={
            <KebabMenu
              qa="kit-kebab"
              label="More"
              items={[{ key: 'x', label: 'Export', onSelect: () => undefined }]}
            />
          }
        />
      </Section>

      <Section title="States">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-lg border border-border bg-surface">
            <EmptyState title={LONG} body={HINDI} />
          </div>
          <div className="rounded-lg border border-border bg-surface">
            <ErrorState error={new ApiError(500, 'server')} onRetry={() => undefined} />
          </div>
          <div className="rounded-lg border border-border bg-surface">
            <ErrorState error={new ApiError(404, 'not_found')} backTo="/__kit" />
          </div>
          <SkeletonRows rows={3} />
        </div>
      </Section>

      <Section title="Timeline">
        <Timeline
          entries={[
            {
              key: '1',
              tone: 'primary',
              title: 'Created',
              aside: '1,250.00 kg',
              by: 'By Asha',
              at: '21/11/26 09:04',
            },
            {
              key: '2',
              tone: 'danger',
              title: LONG,
              aside: '12.5 kg',
              by: `By ${HINDI}`,
              at: '21/11/26 11:30',
              comment: { label: 'Reason', body: `${LONG} ${LONG}` },
            },
            { key: '3', tone: 'warning', title: 'Escalated' },
            { key: '4', tone: 'success', title: 'Approved', by: 'By Ravi', at: '22/11/26 08:00' },
          ]}
        />
        <div className="rounded-lg border border-border bg-surface">
          <Timeline entries={[]} />
          <EmptyState title="No history yet" />
        </div>
      </Section>

      <Section title="Split view">
        <div className="h-96 min-h-0">
          <SplitView
            listLabel="Records"
            list={ROWS.slice(0, 12).map((r) => (
              <SplitItem key={r.id} selected={picked === r.id} onClick={() => setPicked(r.id)}>
                <Truncate className="font-medium">{r.name}</Truncate>
                <span className="sr-only">Hidden caption that must not stretch the page</span>
                <Truncate className="text-body-sm text-muted">{r.code}</Truncate>
              </SplitItem>
            ))}
            detail={
              <>
                <h3 className="text-title font-semibold break-words">{ROWS[Number(picked)]?.name}</h3>
                <p className="text-body break-words text-muted">{`${LONG} `.repeat(12)}</p>
              </>
            }
          />
        </div>
      </Section>

      <Section title="Table with infinite load">
        <DataTable
          caption="Stress table"
          rows={ROWS.slice(0, loaded)}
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
        <LoadSentinel
          hasMore={loaded < ROWS.length}
          onLoad={() => setLoaded((n) => Math.min(ROWS.length, n + 5))}
          remaining={ROWS.length - loaded}
        />
      </Section>

      <Section title="Camera">
        <Button variant="secondary" data-qa-open="kit-camera" onClick={() => setCamera((c) => !c)}>
          {camera ? 'Hide camera' : 'Show camera'}
        </Button>
        {camera ? (
          <div data-qa="kit-camera" className="grid gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-2">
              <QrScanner onScan={setScanned} />
              <p className="text-body break-words text-muted">
                {scanned ? `Scanned: ${scanned}` : 'Nothing scanned'}
              </p>
            </div>
            <PhotoCapture value={photo} onChange={setPhoto} />
          </div>
        ) : null}
      </Section>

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
      <Dialog
        qa="kit-centered"
        variant="centered"
        size="sm"
        open={centered}
        onOpenChange={setCentered}
        title="Centred dialog"
        footer={<Button onClick={() => setCentered(false)}>Close</Button>}
      >
        <p className="text-body break-words">{`${HINDI} `.repeat(6)}</p>
      </Dialog>
      <ConfirmDialog
        qa="kit-confirm"
        open={confirm}
        onOpenChange={setConfirm}
        title={`Delete ${LONG}?`}
        description="This can't be undone."
        confirmLabel="Delete"
        danger
        onConfirm={() => setConfirm(false)}
      />
      <ResultDialog open={result} onClose={() => setResult(false)} title="Sent successfully" message={LONG} />
    </Page>
  );
}
