/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_MOCK?: string;
}

interface Window {
  /** Set in mock/dev builds only: lets the QA gate switch language and theme without clicking. */
  __fw?: { setLocale: (l: string) => void; setTheme: (t: 'light' | 'dark' | 'system') => void };
}
