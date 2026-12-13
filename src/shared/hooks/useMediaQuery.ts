import { useSyncExternalStore } from 'react';

/** True while the media query matches. Use rem queries so they agree with the Tailwind breakpoints. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mql = window.matchMedia(query);
      mql.addEventListener('change', onChange);
      return () => mql.removeEventListener('change', onChange);
    },
    () => window.matchMedia(query).matches,
    () => false,
  );
}

/** md (48rem = 768px): dialogs stop being bottom sheets, tables replace cards. */
export const useIsTablet = () => useMediaQuery('(min-width: 48rem)');
/** lg (64rem = 1024px): sidebar layout, desktop filter pills, popovers instead of sheets. */
export const useIsDesktop = () => useMediaQuery('(min-width: 64rem)');
