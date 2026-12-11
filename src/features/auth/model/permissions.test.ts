import { can } from './permissions';

describe('can', () => {
  it('follows the role matrix', () => {
    expect(can('admin', 'items.create')).toBe(true);
    expect(can('user', 'items.view')).toBe(true);
    expect(can('user', 'items.delete')).toBe(false);
  });
  it('denies unknown or missing roles', () => {
    expect(can(undefined, 'items.view')).toBe(false);
    expect(can('guest', 'items.view')).toBe(false);
  });
});
