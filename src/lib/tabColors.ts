/**
 * Colores de los grupos de pestañas de Chrome, en hex.
 *
 * Chrome expone el color como nombre (`green`, `blue`…), no como valor. El
 * mapa vive aquí para poder usarlo tanto en el panel de pestañas abiertas como
 * al guardar un grupo como colección (que hereda su color).
 */

export const GROUP_COLORS: Record<string, string> = {
  grey: '#9aa0a6',
  blue: '#4c8bf5',
  red: '#f2545b',
  yellow: '#f9c642',
  green: '#3ba55d',
  pink: '#f06292',
  purple: '#a06cd5',
  cyan: '#26c6da',
  orange: '#f59e0b',
};

export function groupColor(color: string | undefined): string {
  if (!color) return GROUP_COLORS.grey!;
  return GROUP_COLORS[color] ?? GROUP_COLORS.grey!;
}

/** Nombres en español para los menús. */
export const COLOR_NAMES: Record<string, string> = {
  grey: 'Gris',
  blue: 'Azul',
  red: 'Rojo',
  yellow: 'Amarillo',
  green: 'Verde',
  pink: 'Rosa',
  purple: 'Morado',
  cyan: 'Celeste',
  orange: 'Naranja',
};

export interface ColorOption {
  name: string;
  label: string;
  hex: string;
}

export const COLOR_OPTIONS: ColorOption[] = Object.entries(GROUP_COLORS).map(([name, hex]) => ({
  name,
  label: COLOR_NAMES[name] ?? name,
  hex,
}));

/** Etiqueta legible de un hex, para el botón del filtro. */
export function colorLabel(hex: string | null): string | null {
  if (!hex) return null;
  return COLOR_OPTIONS.find((option) => option.hex === hex)?.label ?? null;
}
