/**
 * Importa marcadores HTML (Netscape): el formato de Chrome, Edge, Firefox y
 * también el export de Raindrop.
 *
 * Crea una colección por carpeta y salta URLs repetidas dentro de cada una.
 */

import { parseBookmarksHtml } from './bookmarks';
import { addCards, createList } from './repo';

export interface BookmarkImportResult {
  lists: number;
  cards: number;
  skipped: number;
}

export async function importBookmarks(
  spaceId: string,
  html: string,
): Promise<BookmarkImportResult> {
  const groups = parseBookmarksHtml(html);
  let lists = 0;
  let cards = 0;
  let skipped = 0;

  for (const group of groups) {
    const list = await createList(spaceId, group.name);
    const result = await addCards(
      list.id,
      group.items.map((item) => ({ url: item.url, title: item.title })),
    );

    lists += 1;
    cards += result.added;
    skipped += result.skipped;
  }

  return { lists, cards, skipped };
}
