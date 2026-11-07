/** Configuración por variables de entorno. Nada de secretos en el código. */

function flag(name: string, fallback = false): boolean {
  const value = process.env[name];
  if (value === undefined) return fallback;
  return value === '1' || value.toLowerCase() === 'true';
}

export const env = {
  port: Number(process.env.PORT ?? 8787),
  /** Nombre visible para quien recibe una invitación ("Casa de Juan"). */
  serverName: process.env.SERVER_NAME?.trim() || 'Tabbitat',
  /** URL pública, solo para mostrarla en las páginas. */
  publicUrl: process.env.PUBLIC_URL?.trim().replace(/\/$/, '') || '',
  dbPath: process.env.DATABASE_PATH ?? './data/tabbitat.db',
  /** Solo para pruebas: abre el registro sin invitación. */
  allowRegistration: flag('ALLOW_REGISTRATION'),
  /** Se crea al arrancar si no existe ningún usuario. */
  adminEmail: process.env.ADMIN_EMAIL?.trim().toLowerCase() ?? '',
  adminPassword: process.env.ADMIN_PASSWORD ?? '',
  /** Días de validez del token de sesión. */
  tokenDays: Number(process.env.TOKEN_DAYS ?? 90),
  /** Máximo de cambios por respuesta de /sync/pull. */
  pullLimit: Number(process.env.PULL_LIMIT ?? 500),
};

export const VERSION = '0.1.0';
