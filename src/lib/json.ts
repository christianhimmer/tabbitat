/**
 * Lectura defensiva de JSON ajeno (respaldos propios, export de Toby).
 * Todo lo que entra de un archivo se pasa por aquí antes de tocar la base.
 */

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function stringOr(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

/** Cadena no vacía, o `null`. */
export function stringOrNull(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  return value.trim() === '' ? null : value;
}

export function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Lista de cadenas no vacías; cualquier otra cosa se descarta. */
export function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is string => typeof v === 'string' && v.trim() !== '');
}

/** `JSON.parse` con mensaje en español. */
export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('El archivo no es un JSON válido.');
  }
}
