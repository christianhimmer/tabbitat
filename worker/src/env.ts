/** Configuración por bindings de Workers. Nada de secretos en el código. */

export interface Bindings {
  DB: D1Database;
  SERVER_NAME?: string;
  PUBLIC_URL?: string;
  ALLOW_REGISTRATION?: string;
  TOKEN_DAYS?: string;
  PULL_LIMIT?: string;
  ADMIN_EMAIL?: string;
  ADMIN_PASSWORD?: string;
}

export interface EnvVariables {
  user: import('./auth.js').User;
  token: string;
}

export type AppEnv = {
  Bindings: Bindings;
  Variables: EnvVariables;
};

export function config(bindings: Bindings) {
  return {
    serverName: bindings.SERVER_NAME?.trim() || 'Tabbitat',
    publicUrl: bindings.PUBLIC_URL?.trim().replace(/\/$/, '') || '',
    allowRegistration:
      bindings.ALLOW_REGISTRATION === '1' ||
      (bindings.ALLOW_REGISTRATION ?? '').toLowerCase() === 'true',
    adminEmail: bindings.ADMIN_EMAIL?.trim().toLowerCase() || '',
    adminPassword: bindings.ADMIN_PASSWORD || '',
    tokenDays: Number(bindings.TOKEN_DAYS ?? 90) || 90,
    pullLimit: Number(bindings.PULL_LIMIT ?? 500) || 500,
  };
}

export const VERSION = '1.1.0';
