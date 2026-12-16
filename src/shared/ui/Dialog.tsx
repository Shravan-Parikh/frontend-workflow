// qa-ignore: viewport-unit — a modal is capped to the dynamic viewport on purpose
import * as RadixDialog from '@radix-ui/react-dialog';
import { AlertTriangle, Check, Info, X, type LucideIcon } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { useI18n } from '@/shared/i18n/i18n';
import { cn } from '@/shared/lib/cn';
import { useQaAutoOpen } from '@/shared/qa';
import { Button } from './Button';

type DialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children?: ReactNode;
  footer?: ReactNode;
  /**
   * `sheet` (default): bottom sheet on phones, centred dialog from md up.
   * `centered`: centred card at every size (designs that centre dialogs on phones too).
   */
  variant?: 'sheet' | 'centered';
  /** Max width from md up (and of the centred card on phones). */
  size?: 'sm' | 'md' | 'lg';
  /** Show the × in the header (default true; confirm-style dialogs often have none). */
  closeButton?: boolean;
  /** data-qa id: matches a `data-qa-open` trigger, and `?open=<qa>` opens it on load. */
  qa?: string;
  className?: string;
};

const WIDTH = { sm: 'md:max-w-sm', md: 'md:max-w-lg', lg: 'md:max-w-2xl' } as const;
const CENTERED_WIDTH = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl' } as const;

/**
 * The header and footer stay put and only the body scrolls, so a dialog never makes the page scroll.
 * Focus trap + Escape come from Radix.
 */
export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  variant = 'sheet',
  size = 'md',
  closeButton = true,
  qa,
  className,
}: DialogProps) {
  const { t } = useI18n();
  useQaAutoOpen(qa, open, onOpenChange);
  const sheet = variant === 'sheet';
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-40 bg-overlay" />
        <RadixDialog.Content
          data-qa={qa}
          className={cn(
            'fixed z-50 flex max-h-[calc(100dvh-2rem)] flex-col bg-surface shadow-raised outline-none',
            sheet
              ? cn(
                  'inset-x-0 bottom-0 rounded-t-xl md:inset-x-auto md:top-1/2 md:bottom-auto md:left-1/2 md:w-full md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-xl',
                  WIDTH[size],
                )
              : cn(
                  'top-1/2 left-1/2 w-[calc(100%-2.5rem)] -translate-x-1/2 -translate-y-1/2 rounded-xl',
                  CENTERED_WIDTH[size],
                ),
            className,
          )}
          {...(description ? {} : { 'aria-describedby': undefined })}
        >
          {sheet ? (
            <div aria-hidden className="flex justify-center pt-2 md:hidden">
              <span className="h-1 w-10 rounded-full bg-border-strong" />
            </div>
          ) : null}
          <div
            className={cn(
              'flex shrink-0 items-start justify-between gap-3 px-5 py-4',
              children ? 'border-b border-border' : null,
            )}
          >
            <div className="min-w-0">
              <RadixDialog.Title className="text-title font-semibold break-words text-fg">
                {title}
              </RadixDialog.Title>
              {description ? (
                <RadixDialog.Description className="mt-1 text-body break-words text-muted">
                  {description}
                </RadixDialog.Description>
              ) : null}
            </div>
            {closeButton ? (
              <RadixDialog.Close asChild>
                <Button variant="ghost" size="icon" aria-label={t('common.close')}>
                  <X size={18} aria-hidden />
                </Button>
              </RadixDialog.Close>
            ) : null}
          </div>
          {children ? (
            <div className="relative min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
          ) : null}
          {footer ? (
            <div className="flex shrink-0 flex-wrap justify-end gap-2 border-t border-border px-5 py-3">
              {footer}
            </div>
          ) : null}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

/** Cancel + confirm (primary or danger), e.g. "Delete this record?". */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel,
  onConfirm,
  danger,
  pending,
  variant = 'centered',
  qa = 'confirm-dialog',
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: () => void;
  danger?: boolean;
  /** The mutation is running: the confirm button is disabled (useSubmitMutation drops a 2nd tap anyway). */
  pending?: boolean;
  variant?: 'sheet' | 'centered';
  qa?: string;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      variant={variant}
      size="sm"
      closeButton={false}
      qa={qa}
      footer={
        <>
          <Button
            variant="secondary"
            className="flex-1 justify-center"
            onClick={() => onOpenChange(false)}
            disabled={pending}
          >
            {cancelLabel ?? t('common.cancel')}
          </Button>
          <Button
            data-qa="submit"
            variant={danger ? 'danger' : 'primary'}
            className="flex-1 justify-center"
            onClick={onConfirm}
            disabled={pending}
            aria-busy={pending || undefined}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {children}
    </Dialog>
  );
}

export type ResultTone = 'success' | 'danger' | 'warning' | 'info';
const TILE: Record<ResultTone, string> = {
  success: 'bg-success-soft text-success',
  danger: 'bg-danger-soft text-danger',
  warning: 'bg-warning-soft text-warning',
  info: 'bg-primary-soft text-primary',
};
const ICON: Record<ResultTone, LucideIcon> = {
  success: Check,
  danger: X,
  warning: AlertTriangle,
  info: Info,
};

/**
 * The result of a submit (CLAUDE.md: every submit ends in a visible result): round tone icon,
 * centred title + message, one full-width action ("Done"). data-qa="result-dialog" for the flows.
 */
let lastPointerDown = -1;
if (typeof document !== 'undefined')
  document.addEventListener('pointerdown', () => (lastPointerDown = performance.now()), true);

export function ResultDialog({
  open,
  onClose,
  tone = 'success',
  title,
  message,
  actionLabel,
  secondary,
  qa = 'result-dialog',
  children,
}: {
  open: boolean;
  onClose: () => void;
  tone?: ResultTone;
  title: string;
  message?: ReactNode;
  actionLabel?: string;
  secondary?: ReactNode;
  qa?: string;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const Icon = ICON[tone];
  // The second tap of a double-tapped submit can start before the result opens and land on Done or
  // the overlay, closing it unseen (DigiScrapyard run 2). Ignore a close whose pointerdown came before
  // the dialog opened; a tap that starts after it opened, or a key press, closes as usual.
  const openedAt = useRef(0);
  useEffect(() => {
    if (open) openedAt.current = performance.now();
  }, [open]);
  const close = () => {
    if (lastPointerDown < openedAt.current && performance.now() - openedAt.current < 600) return;
    onClose();
  };
  const onOpenChange = (o: boolean) => {
    if (!o) close();
  };
  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-40 bg-overlay" />
        <RadixDialog.Content
          data-qa={qa}
          data-tone={tone}
          {...(message ? {} : { 'aria-describedby': undefined })}
          className="fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2.5rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-5 overflow-y-auto rounded-xl bg-surface p-6 text-center shadow-raised outline-none"
        >
          <div
            aria-hidden
            className={cn('flex size-14 shrink-0 items-center justify-center rounded-full', TILE[tone])}
          >
            <Icon size={24} />
          </div>
          <div className="flex w-full min-w-0 flex-col items-center gap-1.5">
            <RadixDialog.Title className="text-heading font-semibold break-words text-fg">
              {title}
            </RadixDialog.Title>
            {message ? (
              <RadixDialog.Description asChild>
                <div className="text-body break-words text-muted">{message}</div>
              </RadixDialog.Description>
            ) : null}
          </div>
          {children}
          <div className="flex w-full flex-col gap-3">
            <Button className="w-full justify-center" onClick={close} data-qa="result-done">
              {actionLabel ?? t('common.done')}
            </Button>
            {secondary}
          </div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
