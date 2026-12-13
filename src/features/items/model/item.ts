import { z } from 'zod';

/** Example feature. Replace it with the app's real features in Phase 3, then delete it. */
export const ItemSchema = z.object({
  id: z.string(),
  name: z.string(),
  code: z.string(),
  quantity: z.number(),
  minWeight: z.number(),
  maxWeight: z.number(),
  status: z.enum(['active', 'inactive']),
});
export type Item = z.infer<typeof ItemSchema>;

/** One page of the list (offset paging: ?offset=&limit=). */
export const ItemListSchema = z.object({ items: z.array(ItemSchema), total: z.number(), offset: z.number() });
export type ItemList = z.infer<typeof ItemListSchema>;

/**
 * Form rules come from the field rules in QUESTIONS-developer.md. Messages are i18n keys,
 * translated where they are shown. Cross-field rules (min ≤ max) live here too.
 */
const numberField = (opts: { whole?: boolean; min?: number }) =>
  z
    .string()
    .trim()
    .min(1, 'items.errRequired')
    .refine((v) => !Number.isNaN(Number(v)), 'items.errNumber')
    .refine((v) => !opts.whole || Number.isInteger(Number(v)), 'items.errWhole')
    .refine((v) => opts.min === undefined || Number(v) >= opts.min, 'items.errMin');

export const ItemFormSchema = z
  .object({
    name: z.string().trim().min(1, 'items.errRequired').max(80, 'items.errTooLong'),
    code: z
      .string()
      .trim()
      .min(1, 'items.errRequired')
      .regex(/^[A-Za-z0-9-]+$/, 'items.errCodeFormat'),
    quantity: numberField({ whole: true, min: 0 }),
    minWeight: numberField({ min: 0 }),
    maxWeight: numberField({ min: 0 }),
  })
  .refine((v) => Number(v.minWeight) <= Number(v.maxWeight), {
    message: 'items.errMinMax',
    path: ['maxWeight'],
  });
export type ItemFormValues = z.input<typeof ItemFormSchema>;

export const toCreateItem = (v: ItemFormValues) => ({
  name: v.name.trim(),
  code: v.code.trim(),
  quantity: Number(v.quantity),
  minWeight: Number(v.minWeight),
  maxWeight: Number(v.maxWeight),
});
