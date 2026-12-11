/**
 * Cliente HTTP del servidor de sincronización.
 *
 * Sin dependencias: `fetch` y nada más. Todas las llamadas llevan el token en
 * `Authorization`, salvo las públicas (`/health`, `/server`, info de invitación).
 */

export interface ServerInfo {
  name: string;
  version: string;
  registration: 'open' | 'invite';
}

export interface ServerUser {
  id: string;
  email: string;
  name: string;
  avatar_color?: string | null;
  avatar_image?: string | null;
  profile_updated_at?: number;
}

/** Perfil tal como viaja en cada bajada: sin la foto, que pesa. */
export interface ServerProfile {
  id: string;
  name: string;
  avatarColor: string | null;
  profileUpdatedAt: number;
}

export interface LoginResult {
  token: string;
  user: ServerUser;
}

export interface ServerSettings {
  serverName: string;
  /** Color e icono del servidor: los ve todo el que se conecta. */
  serverColor?: string | null;
  serverLogo?: string | null;
  registrationOpen: boolean;
  isAdmin: boolean;
  publicUrl: string;
}

export type MemberRole = 'owner' | 'admin' | 'member';

export interface Member {
  id: string;
  name: string;
  email: string;
  avatarColor: string | null;
  role: MemberRole;
  /** Si sus espacios están limitados a `spaceIds`. */
  restricted: boolean;
  spaceIds: string[];
  joinedAt: number;
}

export interface Invite {
  code: string | null;
  email: string | null;
  /** Solo en invitaciones a una mesa; las del servidor no llevan rol. */
  role?: string;
  createdAt?: number;
  expiresAt: number;
  link: string | null;
}

export interface ServerChange {
  entity: 'workspace' | 'space' | 'list' | 'card' | 'note' | 'label';
  data: Record<string, unknown>;
}

export interface PullResult {
  cursor: number;
  changes: ServerChange[];
  /** Perfil del usuario en el servidor (sin la foto). */
  me?: ServerProfile;
  /** Espacios a los que ya no tiene acceso: hay que borrarlos en local. */
  hidden?: string[];
}

export interface PushResult {
  cursor: number;
  applied: number;
  rejected: number;
  /** Detalle por fila: solo lo aceptado se marca como sincronizado. */
  details?: Array<{
    entity: string;
    id: string;
    ok: boolean;
    reason?: string;
    /** Qué dijo la base de datos cuando falló. */
    message?: string;
  }>;
}

/** Quita la barra final y valida el esquema. */
export function normalizeUrl(input: string): string {
  const trimmed = input.trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[^/\s]+/i.test(trimmed)) {
    throw new Error('La dirección debe empezar por http:// o https://');
  }
  return trimmed;
}

export class ServerError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function request<T>(
  url: string,
  path: string,
  init: RequestInit = {},
  token?: string,
): Promise<T> {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    ...(init.headers as Record<string, string> | undefined),
  };
  if (token) headers.authorization = `Bearer ${token}`;

  let response: Response;
  try {
    response = await fetch(`${url}${path}`, { ...init, headers });
  } catch {
    throw new ServerError(`No se pudo conectar con ${url}`, 0);
  }

  const text = await response.text();
  const body = text ? (JSON.parse(text) as unknown) : null;

  if (!response.ok) {
    const message =
      typeof body === 'object' && body !== null && typeof (body as { error?: string }).error === 'string'
        ? (body as { error: string }).error
        : `Error ${response.status}`;
    throw new ServerError(message, response.status);
  }

  return body as T;
}

export const server = {
  info: (url: string) => request<ServerInfo>(url, '/server'),

  login: (url: string, email: string, password: string) =>
    request<LoginResult>(url, '/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  register: (
    url: string,
    input: { email: string; password: string; name?: string; invite?: string },
  ) =>
    request<LoginResult>(url, '/auth/register', {
      method: 'POST',
      body: JSON.stringify(input),
    }),

  me: (url: string, token: string) =>
    request<{ user: ServerUser; workspaces: Array<Record<string, unknown>> }>(url, '/auth/me', {}, token),

  /**
   * Mesas que el servidor conoce para este usuario. Con `all` incluye las
   * borradas, que sirven para no resucitarlas desde la caché local.
   */
  workspaces: (url: string, token: string, all = false) =>
    request<{ workspaces: Array<{ id: string; name: string; deleted_at?: number | null }> }>(
      url,
      `/workspaces${all ? '?all=1' : ''}`,
      {},
      token,
    ),

  settings: (url: string, token: string) => request<ServerSettings>(url, '/settings', {}, token),

  createWorkspace: (url: string, token: string, name: string) =>
    request<{ id: string; name: string }>(
      url,
      '/workspaces',
      { method: 'POST', body: JSON.stringify({ name }) },
      token,
    ),

  /** Nombre, color e icono del servidor (solo administrador). */
  setServerIdentity: (
    url: string,
    token: string,
    changes: { serverName?: string; serverColor?: string | null; serverLogo?: string | null },
  ) =>
    request<ServerSettings>(url, '/settings', {
      method: 'PATCH',
      body: JSON.stringify(changes),
    }, token),

  setRegistrationOpen: (url: string, token: string, open: boolean) =>
    request<{ registrationOpen: boolean }>(
      url,
      '/settings',
      { method: 'PATCH', body: JSON.stringify({ registrationOpen: open }) },
      token,
    ),

  /** Personas de una mesa (cualquiera que pertenezca puede verlas). */
  members: (url: string, token: string, workspaceId: string) =>
    request<{ members: Member[]; me: string }>(
      url,
      `/workspaces/${workspaceId}/members`,
      {},
      token,
    ),

  setMemberRole: (url: string, token: string, workspaceId: string, userId: string, role: MemberRole) =>
    request<{ members: Member[] }>(
      url,
      `/workspaces/${workspaceId}/members/${userId}`,
      { method: 'PATCH', body: JSON.stringify({ role }) },
      token,
    ),

  removeMember: (url: string, token: string, workspaceId: string, userId: string) =>
    request<{ members: Member[] }>(
      url,
      `/workspaces/${workspaceId}/members/${userId}`,
      { method: 'DELETE' },
      token,
    ),

  setMemberSpaces: (
    url: string,
    token: string,
    workspaceId: string,
    userId: string,
    spaces: { restricted: boolean; spaceIds: string[] },
  ) =>
    request<{ members: Member[] }>(
      url,
      `/workspaces/${workspaceId}/members/${userId}/spaces`,
      { method: 'PUT', body: JSON.stringify(spaces) },
      token,
    ),

  /** Invitación a una mesa concreta (desde Miembros). */
  workspaceInvite: (url: string, token: string, workspaceId: string) =>
    request<{ code: string; expiresAt: number }>(
      url,
      `/workspaces/${workspaceId}/invites`,
      { method: 'POST', body: JSON.stringify({}) },
      token,
    ),

  /** Invitaciones al servidor: solo crean cuenta, no dan acceso a mesas. */
  invites: (url: string, token: string) =>
    request<{ invites: Invite[] }>(url, '/invites', {}, token),

  createInvite: (url: string, token: string, email?: string) =>
    request<{ code: string; expiresAt: number; link: string }>(
      url,
      '/invites',
      { method: 'POST', body: JSON.stringify({ email }) },
      token,
    ),

  revokeInvite: (url: string, token: string, code: string) =>
    request<{ ok: true }>(url, `/invites/${code}`, { method: 'DELETE' }, token),

  updateProfile: (
    url: string,
    token: string,
    changes: { name?: string; avatarColor?: string | null; avatarImage?: string | null },
  ) =>
    request<{ user: ServerUser }>(url, '/profile', {
      method: 'PATCH',
      body: JSON.stringify(changes),
    }, token),

  pull: (url: string, token: string, cursor: number) =>
    request<PullResult>(url, `/sync/pull?cursor=${cursor}`, {}, token),

  push: (url: string, token: string, changes: ServerChange[]) =>
    request<PushResult>(url, '/sync/push', {
      method: 'POST',
      body: JSON.stringify({ changes }),
    }, token),
};
