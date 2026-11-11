/**
 * "hace un momento", "hace 4 min", "hace 2 h"…
 *
 * Se usa para el estado de sincronización: una fecha completa obliga a leer y
 * calcular, y lo único que importa es si fue hace poco o mucho.
 */
export function timeAgo(timestamp: number | null, now = Date.now()): string {
  if (!timestamp) return 'nunca';

  const seconds = Math.max(0, Math.round((now - timestamp) / 1000));

  if (seconds < 45) return 'hace un momento';
  if (seconds < 90) return 'hace 1 min';

  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `hace ${minutes} min`;

  const hours = Math.round(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;

  const days = Math.round(hours / 24);
  if (days === 1) return 'ayer';
  if (days < 30) return `hace ${days} días`;

  return new Date(timestamp).toLocaleDateString('es', { day: 'numeric', month: 'short' });
}
