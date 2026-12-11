import { Package, type LucideIcon } from 'lucide-react';
import type { Action } from '@/features/auth';

/** Sidebar / drawer entries. Phase 3 replaces these with the Figma navigation. */
export type NavItem = { to: string; labelKey: string; icon: LucideIcon; action: Action };

export const NAV: readonly NavItem[] = [
  { to: '/items', labelKey: 'nav.items', icon: Package, action: 'items.view' },
];
