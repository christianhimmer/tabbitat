/** Utilidades de URL y presentación. Sin llamadas de red. */

/** Dominio legible de una URL ("figma.com"). Vacío si no aplica. */
export function hostOf(url: string): string {
  try {
    const u = new URL(url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return u.protocol.replace(':', '');
    return u.hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

/**
 * Normaliza una URL escrita a mano: sin espacios sobrantes y con `https://`
 * delante si no trae protocolo. Devuelve cadena vacía si no queda nada.
 */
export function normalizeUrl(raw: string): string {
  const text = raw.trim();
  if (!text) return '';
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) return text;
  return `https://${text}`;
}

/** Solo http(s) y chrome:// no se guardan como tarjeta. */
export function isSavableUrl(url: string | undefined): url is string {
  if (!url) return false;
  return url.startsWith('http://') || url.startsWith('https://');
}

/** Clave de deduplicación: mismo destino ignorando hash y barra final. */
export function urlKey(url: string): string {
  try {
    const u = new URL(url);
    u.hash = '';
    const s = u.toString();
    return s.endsWith('/') ? s.slice(0, -1) : s;
  } catch {
    return url;
  }
}

/** Primera letra para el avatar de respaldo. */
export function initialOf(text: string): string {
  const t = text.trim();
  if (!t) return '?';
  return Array.from(t)[0]!.toUpperCase();
}
