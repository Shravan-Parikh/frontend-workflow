/**
 * The role matrix from Phase 0 (design-ref/QUESTIONS-developer.md), in one place.
 * Route guards, hidden buttons and the QA gate's role checks all read this table.
 * Hiding a button is not access control: the server must check the same rules.
 */
export const ROLES = ['admin', 'user'] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = {
  'items.view': ['admin', 'user'],
  'items.create': ['admin'],
  'items.delete': ['admin'],
} as const satisfies Record<string, readonly Role[]>;

export type Action = keyof typeof PERMISSIONS;

export const isRole = (value: string | undefined): value is Role =>
  value !== undefined && (ROLES as readonly string[]).includes(value);

export function can(role: string | undefined, action: Action): boolean {
  return isRole(role) && (PERMISSIONS[action] as readonly Role[]).includes(role);
}
