import { repeat } from './lib';

describe('repeat (many-rows)', () => {
  it('gives every id-like field of a copy a unique value, not just idKey', () => {
    const rows = [
      { id: 'a', code: 'RM-1', transferNo: 'T-1', itemId: 7, name: 'Cap' },
      { id: 'b', code: 'RM-2', transferNo: 'T-2', itemId: 8, name: 'Film' },
    ];
    const out = repeat(rows, 6, 'id');
    expect(out).toHaveLength(6);
    for (const key of ['id', 'code', 'transferNo', 'itemId'] as const) {
      expect(new Set(out.map((r) => r[key])).size).toBe(6);
    }
    expect(out[0]).toBe(rows[0]);
    expect(out[2]?.name).toBe('Cap');
  });

  it('returns an empty list unchanged', () => {
    expect(repeat([], 10)).toEqual([]);
  });
});
