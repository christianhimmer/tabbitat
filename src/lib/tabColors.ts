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
