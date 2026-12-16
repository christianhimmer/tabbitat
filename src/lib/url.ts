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

/**
 * Clave para detectar pestañas duplicadas entre colecciones y espacios.
 * Considera la misma página aunque cambie el protocolo, el `www`, la barra
 * final, el orden de los parámetros o vengan parámetros de seguimiento.
 */
const TRACKING_PARAMS = new Set([
  'fbclid',
  'gclid',
  'dclid',
  'msclkid',
  'yclid',
  'mc_cid',
  'mc_eid',
  'igshid',
  '_hsenc',
  '_hsmi',
  'si',
]);

export function duplicateKey(url: string): string {
  const raw = url.trim();
  try {
    const u = new URL(raw);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return raw;

    u.protocol = 'https:';
    u.username = '';
    u.password = '';
    u.hostname = u.hostname.toLowerCase().replace(/^www\./, '');
    u.hash = '';

    const params = [...u.searchParams.entries()]
      .filter(([name]) => {
        const lower = name.toLowerCase();
        return !lower.startsWith('utm_') && !TRACKING_PARAMS.has(lower);
      })
      .sort(([an, av], [bn, bv]) => an.localeCompare(bn) || av.localeCompare(bv));
    u.search = '';
    for (const [name, value] of params) u.searchParams.append(name, value);

    let path = u.pathname;
    if (path === '/') path = '';
    else if (path.endsWith('/')) path = path.replace(/\/+$/, '');

    const port = u.port ? `:${u.port}` : '';
    return `${u.hostname}${port}${path}${u.search}`;
  } catch {
    return raw.toLowerCase();
  }
}

/** Primera letra para el avatar de respaldo. */
export function initialOf(text: string): string {
  const t = text.trim();
  if (!t) return '?';
  return Array.from(t)[0]!.toUpperCase();
}
