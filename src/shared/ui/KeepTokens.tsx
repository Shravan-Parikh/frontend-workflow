import type { ReactNode } from 'react';

/** Same token shape as the audit's `token-wrapped` check: IDs (PF-118, REQ-2026-01420), quantities, dates. */
const TOKEN = /[A-Z]{2,}[-/][A-Z0-9][A-Z0-9/-]*\d|\d[\d,.:/-]*\d(?:\s?(?:AM|PM|kg|KG|EA|L))?/g;

/** Wrapping text whose IDs and numbers never break mid-token (the words around them still wrap). */
export function KeepTokens({ text }: { text: string }): ReactNode {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(TOKEN)) {
    const at = m.index ?? 0;
    if (at > last) parts.push(text.slice(last, at));
    parts.push(
      <span key={at} className="whitespace-nowrap tabular-nums">
        {m[0]}
      </span>,
    );
    last = at + m[0].length;
  }
  if (parts.length === 0) return text;
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}
