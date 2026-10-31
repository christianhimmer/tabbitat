/**
 * Nombres únicos para listas y espacios.
 *
 * La identidad de una lista al importar es `nombre + tipo` (ADR-008), así que
 * dos listas no pueden llamarse igual dentro del mismo espacio sin que una
 * termine absorbiendo a la otra. En vez de prohibirlo, se desambigua.
 */

/** Clave de comparación: sin espacios sobrantes y sin distinguir mayúsculas. */
export function nameKey(name: string): string {
  return name.trim().toLowerCase();
}

/**
 * Devuelve `base` si está libre, o `base (2)`, `base (3)`… si ya está tomado.
 * `taken` contiene claves ya normalizadas con `nameKey`.
 */
export function uniqueName(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(nameKey(base))) return base;

  for (let index = 2; index < 1000; index += 1) {
    const candidate = `${base} (${index})`;
    if (!taken.has(nameKey(candidate))) return candidate;
  }

  return `${base} (${Date.now()})`;
}
