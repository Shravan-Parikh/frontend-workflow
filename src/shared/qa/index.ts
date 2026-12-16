import { useEffect, useRef, useState } from 'react';
import { qaHooksEnabled } from '@/shared/config/runtime';

/**
 * URL hooks for the QA gate and for designers' links:
 *
 *   ?open=<name>   opens the dialog / menu / select / date picker / filter whose content has
 *                  data-qa="<name>" (several: ?open=a&open=b). Coverage `route:/x?open=<name>`.
 *   ?state=<name>  shows a demo state of the page (mock builds only); the page marks it with
 *                  data-qa-state="<name>". Coverage `route:/x?state=<name>`.
 *
 * Shared Dialog, Select, DatePicker, Filters and menus already read ?open= from their `qa` prop.
 * A page's own state:
 *
 *   const [open, setOpen] = useQaOpen('add-unit');
 *   const demo = qaState();                       // ['saved-toast'] etc.; [] outside mock builds
 */
export function qaOpenRequested(name: string | undefined): boolean {
  if (!name || typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).getAll('open').includes(name);
}

/** useState(false) that starts open when ?open=<name> is in the URL. */
export function useQaOpen(name: string | undefined) {
  return useState(() => qaOpenRequested(name));
}

/** Demo states asked for with ?state= (mock / dev builds only, never in production). */
export function qaState(): string[] {
  if (!qaHooksEnabled || typeof window === 'undefined') return [];
  return new URLSearchParams(window.location.search).getAll('state');
}

/** True when ?state=<name> is in the URL (mock builds only). */
export const qaStateIs = (name: string): boolean => qaState().includes(name);

/**
 * For controlled components (Dialog): asks the owner to open once on mount when ?open=<qa> is in the
 * URL, so a page gets `?open=` for free just by passing `qa` to the shared Dialog.
 */
export function useQaAutoOpen(qa: string | undefined, open: boolean, onOpenChange: (open: boolean) => void) {
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    if (!open && qaOpenRequested(qa)) onOpenChange(true);
  }, [qa, open, onOpenChange]);
}
