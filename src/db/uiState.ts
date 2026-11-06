/**
 * Estado de interfaz que conviene recordar entre sesiones: qué colecciones
 * dejó abiertas o cerradas el usuario.
 *
 * No es dato sincronizable (no viaja al servidor), así que vive en la tabla
 * `meta` y no en las entidades.
 */

import { db } from './db';

const EXPANDED_KEY = 'ui.expandedLists';

export async function loadExpandedLists(): Promise<string[]> {
  const row = await db.meta.get(EXPANDED_KEY);
  if (!row || !Array.isArray(row.value)) return [];
  return row.value.filter((id): id is string => typeof id === 'string');
}

export async function saveExpandedLists(ids: string[]): Promise<void> {
  await db.meta.put({ key: EXPANDED_KEY, value: ids });
}
