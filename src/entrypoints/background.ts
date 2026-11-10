import { defineBackground } from 'wxt/utils/define-background';
import { browser } from 'wxt/browser';
import { db } from '@/db/db';
import { touch } from '@/db/repo';
import { isSavableUrl, urlKey } from '@/lib/url';

/**
 * Rellena el favicon de las pestañas guardadas cuando Chrome lo descubre.
 *
 * Muchas páginas no exponen el icono hasta que se cargan, así que al guardar
 * queda vacío y la tarjeta muestra la inicial. Aquí, cuando el navegador
 * reporta el favicon de esa URL, se completa la tarjeta.
 */
async function fillFavicon(url: string, icon: string): Promise<void> {
  const key = urlKey(url);
  const rows = await db.cards
    .filter((card) => card.deletedAt === null && !card.favIconUrl && urlKey(card.url) === key)
    .toArray();

  for (const card of rows) {
    await db.cards.update(card.id, { favIconUrl: icon, ...touch() });
  }
}

export default defineBackground(() => {
  browser.tabs.onUpdated.addListener((_tabId, info, tab) => {
    if (!info.favIconUrl || !isSavableUrl(tab.url)) return;
    void fillFavicon(tab.url, info.favIconUrl);
  });
});
