/**
 * Preferencias de interfaz: orden de las colecciones, vista de las pestañas y
 * filtro por color.
 *
 * Son locales (no se sincronizan), así que viven en `meta`, igual que las
 * colecciones expandidas.
 */

import { db } from './db';

export type CollectionOrder = 'custom' | 'modified' | 'alpha' | 'created';
export type TabsView = 'card' | 'compact' | 'list' | 'grid';

export interface UiPrefs {
  order: CollectionOrder;
  view: TabsView;
  /** Color hex de colección, o null para no filtrar. */
  colorFilter: string | null;
}

const PREFS_KEY = 'ui.prefs';

const ORDERS: CollectionOrder[] = ['custom', 'modified', 'alpha', 'created'];
const VIEWS: TabsView[] = ['card', 'compact', 'list', 'grid'];

export const DEFAULT_PREFS: UiPrefs = {
  order: 'custom',
  view: 'card',
  colorFilter: null,
};

export async function loadPrefs(): Promise<UiPrefs> {
  const row = await db.meta.get(PREFS_KEY);
  const value = row?.value;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { ...DEFAULT_PREFS };

  const raw = value as Record<string, unknown>;
  const order = ORDERS.includes(raw.order as CollectionOrder)
    ? (raw.order as CollectionOrder)
    : DEFAULT_PREFS.order;
  const view = VIEWS.includes(raw.view as TabsView) ? (raw.view as TabsView) : DEFAULT_PREFS.view;
  const color = typeof raw.colorFilter === 'string' && raw.colorFilter !== '' ? raw.colorFilter : null;

  return { order, view, colorFilter: color };
}

export async function savePrefs(prefs: UiPrefs): Promise<void> {
  await db.meta.put({ key: PREFS_KEY, value: prefs });
}

// ---------------------------------------------------------------------------
// Colecciones expandidas
// ---------------------------------------------------------------------------

const EXPANDED_KEY = 'ui.expandedLists';

export async function loadExpandedLists(): Promise<string[]> {
  const row = await db.meta.get(EXPANDED_KEY);
  if (!row || !Array.isArray(row.value)) return [];
  return row.value.filter((id): id is string => typeof id === 'string');
}

export async function saveExpandedLists(ids: string[]): Promise<void> {
  await db.meta.put({ key: EXPANDED_KEY, value: ids });
}
