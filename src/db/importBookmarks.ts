/**
 * Importa marcadores HTML (Netscape): el formato de Chrome, Edge, Firefox y
 * también el export de Raindrop.
 *
 * Crea una colección por carpeta y salta URLs repetidas dentro de cada una.
 */

import { parseBookmarksHtml } from './bookmarks';
import { addCards, createList, ensureLabel, listLists } from './repo';
import type { TabList } from './types';
import { db } from './db';
import { colorForName } from '@/lib/tabColors';
import { nameKey } from '@/lib/names';

export interface BookmarkImportResult {
  /** Colecciones creadas nuevas. */
  lists: number;
  /** Colecciones que ya estaban en este espacio y se han completado. */
  reused: number;
  cards: number;
  skipped: number;
  /** Etiquetas distintas que se crearon o reutilizaron. */
  tags: number;
}

export async function importBookmarks(
  spaceId: string,
  html: string,
  meId: string | null = null,
): Promise<BookmarkImportResult> {
  const groups = parseBookmarksHtml(html);

  // Las etiquetas son de la mesa: se crean en la mesa del espacio de destino.
  const space = await db.spaces.get(spaceId);
  const workspaceId = space?.workspaceId ?? spaceId;

  // Todas las etiquetas del archivo se crean antes de insertar tarjetas, para
  // no repetir la búsqueda por nombre en cada una de las mil tarjetas.
  const labelIds = new Map<string, string>();
  for (const group of groups) {
    for (const item of group.items) {
      for (const tag of item.tags) {
        const key = nameKey(tag);
        if (labelIds.has(key)) continue;
        const label = await ensureLabel(workspaceId, tag, meId);
        if (label) labelIds.set(key, label.id);
      }
    }
  }

  let lists = 0;
  let reused = 0;
  let cards = 0;
  let skipped = 0;

  // Si la colección ya existe en este espacio, se completa en vez de crear una
  // copia con "(2)". Importar dos veces el mismo archivo deja de duplicar.
  const existing = new Map<string, TabList>();
  for (const list of await listLists(spaceId)) {
    existing.set(nameKey(list.name), list);
  }

  for (const group of groups) {
    const found = existing.get(nameKey(group.name));

    // El export HTML de Raindrop no trae los colores de las colecciones: se
    // derivan del nombre para que el tablero no quede todo gris (ADR-063).
    const list =
      found ??
      (await createList(spaceId, group.name, 'collection', colorForName(group.name)));

    if (found) reused += 1;
    else {
      lists += 1;
      existing.set(nameKey(list.name), list);
    }

    const result = await addCards(
      list.id,
      group.items.map((item) => ({
        url: item.url,
        title: item.title,
        note: item.note,
        labelIds: item.tags
          .map((tag) => labelIds.get(nameKey(tag)))
          .filter((id): id is string => typeof id === 'string'),
      })),
    );

    cards += result.added;
    skipped += result.skipped;
  }

  return { lists, reused, cards, skipped, tags: labelIds.size };
}
