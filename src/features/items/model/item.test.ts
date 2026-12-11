import { ItemFormSchema } from './item';

const valid = { name: 'Bottle cap', code: 'RM-1', quantity: '10', minWeight: '1', maxWeight: '2' };

describe('ItemFormSchema', () => {
  it('accepts a valid item', () => {
    expect(ItemFormSchema.safeParse(valid).success).toBe(true);
  });
  it('rejects letters in a number field', () => {
    const r = ItemFormSchema.safeParse({ ...valid, minWeight: 'abc' });
    expect(r.success).toBe(false);
  });
  it('rejects min weight above max weight', () => {
    const r = ItemFormSchema.safeParse({ ...valid, minWeight: '5', maxWeight: '2' });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.message).toBe('items.errMinMax');
  });
});
