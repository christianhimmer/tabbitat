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
export type ThemeMode = 'auto' | 'light' | 'dark';

export interface UiPrefs {
  order: CollectionOrder;
  view: TabsView;
  /** Color hex de colección, o null para no filtrar. */
  colorFilter: string | null;
  theme: ThemeMode;
  /** Abrir las pestañas guardadas en segundo plano. */
  openInBackground: boolean;
}

const PREFS_KEY = 'ui.prefs';

const ORDERS: CollectionOrder[] = ['custom', 'modified', 'alpha', 'created'];
const VIEWS: TabsView[] = ['card', 'compact', 'list', 'grid'];

export const DEFAULT_PREFS: UiPrefs = {
  order: 'custom',
  view: 'card',
  colorFilter: null,
  theme: 'auto',
  openInBackground: true,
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
  const theme: ThemeMode =
    raw.theme === 'light' || raw.theme === 'dark' || raw.theme === 'auto' ? raw.theme : 'auto';

  return {
    order,
    view,
    colorFilter: color,
    theme,
    openInBackground: typeof raw.openInBackground === 'boolean' ? raw.openInBackground : true,
  };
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


// ---------------------------------------------------------------------------
// Perfil local
// ---------------------------------------------------------------------------

export interface Profile {
  name: string;
  avatarColor: string | null;
  /** Foto como data URL (256 px máx), o null. */
  avatarImage: string | null;
  /**
   * Versión del perfil según el servidor. Si falta, este perfil solo existe en
   * este navegador y es él el que hay que subir.
   */
  updatedAt?: number;
}

const PROFILE_KEY = 'ui.profile';

export const DEFAULT_PROFILE: Profile = { name: 'Invitado', avatarColor: null, avatarImage: null };

export async function loadProfile(): Promise<Profile> {
  const row = await db.meta.get(PROFILE_KEY);
  const value = row?.value;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { ...DEFAULT_PROFILE };

  const raw = value as Record<string, unknown>;
  return {
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name : DEFAULT_PROFILE.name,
    avatarColor: typeof raw.avatarColor === 'string' ? raw.avatarColor : null,
    avatarImage: typeof raw.avatarImage === 'string' ? raw.avatarImage : null,
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : undefined,
  };
}

export async function saveProfile(profile: Profile): Promise<void> {
  await db.meta.put({ key: PROFILE_KEY, value: profile });
}
