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
  items: Array<{ title: string; url: string; tags: string[]; note: string | null }>;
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
  /<DT>\s*<H3[^>]*>([\s\S]*?)<\/H3>|<DT>\s*<A\s([^>]*)>([\s\S]*?)<\/A>|<DD>([^\n<]*)|<DL>|<\/DL>/gi;

/** Atributo de una etiqueta `<A ...>`. */
function attribute(source: string, name: string): string | null {
  const match = new RegExp(`${name}="([^"]*)"`, 'i').exec(source);
  return match ? unescapeHtml(match[1] ?? '') : null;
}

/** Agrupa los marcadores por carpeta, conservando el orden del archivo. */
export function parseBookmarksHtml(html: string): BookmarkGroup[] {
  const groups = new Map<string, BookmarkGroup>();
  const stack: string[] = [];
  let pending: string | null = null;
  /** Último enlace leído, para colgarle la nota del `<DD>` que viene detrás. */
  let lastItem: BookmarkGroup['items'][number] | null = null;

  const groupFor = (path: string): BookmarkGroup => {
    const existing = groups.get(path);
    if (existing) return existing;

    const name = path === '' ? 'Marcadores' : (path.split(' / ').pop() ?? 'Marcadores');
    const created: BookmarkGroup = { path, name, items: [] };
    groups.set(path, created);
    return created;
  };

  for (const match of html.matchAll(TOKEN)) {
    const [, h3, attributes, linkText, note] = match;
    const token = match[0].toLowerCase();

    if (h3 !== undefined) {
      pending = unescapeHtml(h3.trim());
      lastItem = null;
      continue;
    }

    if (token === '<dl>') {
      stack.push(pending ?? '');
      pending = null;
      continue;
    }

    if (token === '</dl>') {
      stack.pop();
      continue;
    }

    // La primera descripción después de un enlace es la nota del usuario.
    // La segunda suele ser `<blockquote>` con la descripción de la página.
    if (note !== undefined) {
      if (lastItem && lastItem.note === null && !match[0].includes('<blockquote')) {
        const text = unescapeHtml(note.trim());
        if (text) lastItem.note = text;
      }
      continue;
    }

    if (attributes) {
      const href = attribute(attributes, 'HREF');
      const url = (href ?? '').trim();
      if (!/^https?:\/\//i.test(url)) continue;

      const path = stack.filter(Boolean).join(' / ');
      const title = unescapeHtml((linkText ?? '').trim()) || url;
      const tags = (attribute(attributes, 'TAGS') ?? '')
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean);

      lastItem = { title, url, tags, note: null };
      groupFor(path).items.push(lastItem);
    }
  }

  // Descarta carpetas vacías: no aportan nada y ensucian la lista.
  return [...groups.values()].filter((group) => group.items.length > 0);
}
