import type { Item } from '@/features/items/model/item';

/** Deterministic fake data (same every load, so pixel diffs and screenshots are stable). Label: MOCK DATA. */
const NAMES = [
  'Bottle cap 28mm',
  'Shrink film',
  'Corrugated box A4',
  'Label roll',
  'PET preform',
  'Adhesive tape',
  'Pallet wrap',
  'Carton divider',
];

function makeItems(count: number, longText = false): Item[] {
  return Array.from({ length: count }, (_, i) => {
    const base = NAMES[i % NAMES.length] ?? 'Item';
    return {
      id: `item-${i + 1}`,
      name: longText
        ? i % 2 === 0
          ? `${base} with an unusually long supplier description that should truncate cleanly ${i + 1}`
          : `${base} — बहुत लंबा आपूर्तिकर्ता विवरण जो साफ़ तरीके से कटना चाहिए ${i + 1}`
        : `${base} ${i + 1}`,
      code: longText ? `RM-${String(10000 + i)}-EXTRA-LONG-CODE-SEGMENT` : `RM-${String(1000 + i)}`,
      quantity: (i * 37) % 900,
      minWeight: 1 + (i % 5),
      maxWeight: 6 + (i % 7),
      status: i % 4 === 3 ? 'inactive' : 'active',
    };
  });
}

/** Mutable: create / delete change it, so a flow's result shows up in the list. many-rows = repeat(items). */
export const db = {
  items: makeItems(25),
  longItems: makeItems(25, true),
};

/** Demo accounts for mock mode only. Real backends replace this whole file. */
export const DEMO_USERS = [
  {
    username: 'admin',
    password: 'demo',
    session: { token: 'mock-admin', user: { id: 'u-admin', name: 'Asha Admin', role: 'admin' } },
  },
  {
    username: 'user',
    password: 'demo',
    session: { token: 'mock-user', user: { id: 'u-user', name: 'Ravi User', role: 'user' } },
  },
] as const;
