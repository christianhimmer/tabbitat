/** Cuentas, sesiones e invitaciones. Sin dependencias nativas ni JWT. */

import { createHash, randomBytes, scryptSync, timingSafeEqual, randomUUID } from 'node:crypto';
import { db } from './db.js';
import { env } from './env.js';

export interface User {
  id: string;
  email: string;
  name: string;
  created_at: number;
  is_admin: number;
  avatar_color: string | null;
  avatar_image: string | null;
  /** Cuándo cambió el perfil por última vez (para no bajar la foto siempre). */
  profile_updated_at: number;
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, saltHex, hashHex] = stored.split('$');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;

  const hash = scryptSync(password, Buffer.from(saltHex, 'hex'), 64);
  const expected = Buffer.from(hashHex, 'hex');
  return hash.length === expected.length && timingSafeEqual(hash, expected);
}

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function createUser(email: string, password: string, name: string, isAdmin = false): User {
  const user: User = {
    id: randomUUID(),
    email: email.trim().toLowerCase(),
    name: name.trim() || email.split('@')[0] || 'Sin nombre',
    created_at: Date.now(),
    is_admin: isAdmin ? 1 : 0,
    avatar_color: null,
    avatar_image: null,
    profile_updated_at: Date.now(),
  };

  db.prepare(
    'insert into users (id, email, password_hash, name, created_at, is_admin) values (?, ?, ?, ?, ?, ?)',
  ).run(user.id, user.email, hashPassword(password), user.name, user.created_at, user.is_admin);

  return user;
}

export function isAdmin(userId: string): boolean {
  const row = db.prepare('select is_admin from users where id = ?').get(userId) as
    | { is_admin: number }
    | undefined;
  return row?.is_admin === 1;
}

export function findUserByEmail(email: string): (User & { password_hash: string }) | null {
  return (
    (db
      .prepare('select * from users where email = ?')
      .get(email.trim().toLowerCase()) as (User & { password_hash: string }) | undefined) ?? null
  );
}

export function countUsers(): number {
  return (db.prepare('select count(*) as n from users').get() as { n: number }).n;
}

/** Crea una sesión y devuelve el token en claro (solo se guarda el hash). */
export function createSession(userId: string): string {
  const token = randomBytes(24).toString('base64url');
  const now = Date.now();

  db.prepare('insert into tokens (token_hash, user_id, created_at, expires_at) values (?, ?, ?, ?)').run(
    sha256(token),
    userId,
    now,
    now + env.tokenDays * 24 * 60 * 60 * 1000,
  );

  return token;
}

export function userFromToken(token: string): User | null {
  const row = db
    .prepare(
      `select u.id, u.email, u.name, u.created_at, u.is_admin,
              u.avatar_color, u.avatar_image, u.profile_updated_at from tokens t
         join users u on u.id = t.user_id
        where t.token_hash = ? and t.expires_at > ?`,
    )
    .get(sha256(token), Date.now()) as User | undefined;

  return row ?? null;
}

export function revokeSession(token: string): void {
  db.prepare('delete from tokens where token_hash = ?').run(sha256(token));
}

/** Invitación a una mesa: código de un solo uso. */
export function createInvite(
  workspaceId: string,
  role: 'admin' | 'member',
  createdBy: string,
  email?: string,
): { code: string; expiresAt: number } {
  const code = randomBytes(12).toString('base64url');
  const now = Date.now();
  const expiresAt = now + 14 * 24 * 60 * 60 * 1000;

  db.prepare(
    `insert into invites (code_hash, code, workspace_id, email, role, created_by, created_at, expires_at)
     values (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(sha256(code), code, workspaceId, email?.toLowerCase() ?? null, role, createdBy, now, expiresAt);

  return { code, expiresAt };
}

export function findInvite(code: string) {
  return (
    (db
      .prepare(
        'select * from invites where code_hash = ? and accepted_at is null and expires_at > ?',
      )
      .get(sha256(code), Date.now()) as
      | {
          code_hash: string;
          workspace_id: string;
          email: string | null;
          role: 'admin' | 'member';
          created_by: string;
          expires_at: number;
        }
      | undefined) ?? null
  );
}

/* -------------------------------------------------------------------------
   Invitaciones de servidor
   -------------------------------------------------------------------------
   Sirven para que alguien pueda **crear su cuenta**. No dan acceso a ninguna
   mesa de trabajo: cada persona que entra tiene la suya. */

const INVITE_DAYS = 14;

export function createServerInvite(
  createdBy: string,
  email?: string,
): { code: string; expiresAt: number } {
  const code = randomBytes(12).toString('base64url');
  const now = Date.now();
  const expiresAt = now + INVITE_DAYS * 24 * 60 * 60 * 1000;

  db.prepare(
    `insert into server_invites (code_hash, code, email, created_by, created_at, expires_at)
     values (?, ?, ?, ?, ?, ?)`,
  ).run(sha256(code), code, email?.toLowerCase() ?? null, createdBy, now, expiresAt);

  return { code, expiresAt };
}

export function findServerInvite(code: string) {
  return (
    (db
      .prepare(
        'select * from server_invites where code_hash = ? and accepted_at is null and expires_at > ?',
      )
      .get(sha256(code), Date.now()) as
      | {
          code_hash: string;
          code: string;
          email: string | null;
          created_by: string;
          created_at: number;
          expires_at: number;
        }
      | undefined) ?? null
  );
}

export function acceptServerInvite(code: string, userId: string): boolean {
  const invite = findServerInvite(code);
  if (!invite) return false;

  db.prepare(
    'update server_invites set accepted_by = ?, accepted_at = ? where code_hash = ?',
  ).run(userId, Date.now(), invite.code_hash);

  return true;
}

/**
 * Invitaciones pendientes y las caducadas hace poco.
 *
 * Las caducadas se enseñan unos días para que se vea que existen y se puedan
 * borrar; pasado ese tiempo ya no aportan nada.
 */
export function listServerInvites() {
  const since = Date.now() - 7 * 24 * 60 * 60 * 1000;

  return db
    .prepare(
      `select code, email, created_at, expires_at from server_invites
        where accepted_at is null and expires_at > ?
        order by created_at asc`,
    )
    .all(since) as Array<{
    code: string;
    email: string | null;
    created_at: number;
    expires_at: number;
  }>;
}

export function revokeServerInvite(code: string): boolean {
  const result = db.prepare('delete from server_invites where code_hash = ?').run(sha256(code));
  return result.changes > 0;
}

export function acceptInvite(code: string, userId: string): string | null {
  const invite = findInvite(code);
  if (!invite) return null;

  // Ya era miembro: no se duplica ni se cambia su papel.
  const already = db
    .prepare('select role from memberships where workspace_id = ? and user_id = ?')
    .get(invite.workspace_id, userId) as { role: string } | undefined;

  if (!already) {
    db.prepare(
      'insert into memberships (workspace_id, user_id, role, created_at) values (?, ?, ?, ?)',
    ).run(invite.workspace_id, userId, invite.role, Date.now());
  }

  db.prepare('update invites set accepted_by = ?, accepted_at = ? where code_hash = ?').run(
    userId,
    Date.now(),
    invite.code_hash,
  );

  db.prepare(
    'insert or replace into memberships (workspace_id, user_id, role, created_at) values (?, ?, ?, ?)',
  ).run(invite.workspace_id, userId, invite.role, Date.now());

  return invite.workspace_id;
}
