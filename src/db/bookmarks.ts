/**
 * Importador de marcadores en formato Netscape (`.html`).
 *
 * Es el que exportan **todos** los navegadores y también **Raindrop**, así que
 * un solo importador cubre las dos migraciones que importan.
 *
 * Se parsea con expresiones regulares en vez de `DOMParser` para que funcione
 * igual en el navegador y en los tests (Node no tiene DOM).
 */

export interface BookmarkGroup {
  /** Ruta de carpetas unida con " / ". Vacío = raíz. */
  path: string;
  name: string;
  items: Array<{ title: string; url: string }>;
}

function unescapeHtml(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

/** ¿El archivo parece marcadores HTML y no un JSON? */
export function looksLikeBookmarks(text: string): boolean {
  const head = text.slice(0, 2000).toLowerCase();
  return head.includes('netscape-bookmark') || (head.includes('<dl') && head.includes('<dt>'));
}

const TOKEN =
  /<DT>\s*<H3[^>]*>([\s\S]*?)<\/H3>|<DT>\s*<A\s+HREF="([^"]*)"[^>]*>([\s\S]*?)<\/A>|<DL>|<\/DL>|<H3[^>]*>([\s\S]*?)<\/H3>/gi;

/** Agrupa los marcadores por carpeta, conservando el orden del archivo. */
export function parseBookmarksHtml(html: string): BookmarkGroup[] {
  const groups = new Map<string, BookmarkGroup>();
  const stack: string[] = [];
  let pending: string | null = null;

  const groupFor = (path: string): BookmarkGroup => {
    const existing = groups.get(path);
    if (existing) return existing;

    const name = path === '' ? 'Marcadores' : (path.split(' / ').pop() ?? 'Marcadores');
    const created: BookmarkGroup = { path, name, items: [] };
    groups.set(path, created);
    return created;
  };

  for (const match of html.matchAll(TOKEN)) {
    const [, h3, href, linkText, looseH3] = match;

    if (h3 !== undefined || looseH3 !== undefined) {
      pending = unescapeHtml((h3 ?? looseH3 ?? '').trim());
      continue;
    }

    if (match[0].toLowerCase() === '<dl>') {
      stack.push(pending ?? '');
      pending = null;
      continue;
    }

    if (match[0].toLowerCase() === '</dl>') {
      stack.pop();
      continue;
    }

    if (href) {
      const url = unescapeHtml(href).trim();
      if (!/^https?:\/\//i.test(url)) continue;

      const path = stack.filter(Boolean).join(' / ');
      const title = unescapeHtml((linkText ?? '').trim()) || url;
      groupFor(path).items.push({ title, url });
    }
  }

  // Descarta carpetas vacías: no aportan nada y ensucian la lista.
  return [...groups.values()].filter((group) => group.items.length > 0);
}
