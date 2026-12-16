/** Cuentas, sesiones e invitaciones. Web Crypto + noble para hashes. */

import { scrypt } from '@noble/hashes/scrypt.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { dbFirst, dbRun, dbAll } from './db.js';

export interface User {
  id: string;
  email: string;
  name: string;
  created_at: number;
  is_admin: number;
  avatar_color: string | null;
  avatar_image: string | null;
  profile_updated_at: number;
}

const encoder = new TextEncoder();
const PBKDF2_ITERATIONS = 100_000;

export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0');
  return out;
}

export function hexToBytes(hex: string): Uint8Array | null {
  if (hex.length % 2 !== 0 || /[^0-9a-f]/i.test(hex)) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function randomBytes(length: number): Uint8Array {
  return crypto.getRandomValues(new Uint8Array(length));
}

function randomToken(bytes = 24): string {
  return bytesToBase64Url(randomBytes(bytes));
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

export function sha256Hex(value: string): string {
  return bytesToHex(sha256(encoder.encode(value)));
}

/** Hash nuevo: PBKDF2-SHA256, nativo de Web Crypto y rápido en Workers. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    key,
    256,
  );
  return `pbkdf2$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(new Uint8Array(bits))}`;
}

/** Acepta el formato nuevo y también los scrypt heredados del servidor Node. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');

  if (parts[0] === 'pbkdf2' && parts.length === 4) {
    const iterations = Number(parts[1]);
    const salt = hexToBytes(parts[2] ?? '');
    const expected = hexToBytes(parts[3] ?? '');
    if (!Number.isInteger(iterations) || iterations <= 0 || !salt || !expected) return false;

    const key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(password),
      'PBKDF2',
      false,
      ['deriveBits'],
    );
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
      key,
      expected.length * 8,
    );
    return sameBytes(new Uint8Array(bits), expected);
  }

  if (parts[0] === 'scrypt' && parts.length === 3) {
    const salt = hexToBytes(parts[1] ?? '');
    const expected = hexToBytes(parts[2] ?? '');
    if (!salt || !expected) return false;
    const derived = scrypt(encoder.encode(password), salt, {
      N: 16384,
      r: 8,
      p: 1,
      dkLen: expected.length,
    });
    return sameBytes(derived, expected);
  }

  return false;
}

export async function createUser(
  db: D1Database,
  email: string,
  password: string,
  name: string,
  isAdmin = false,
): Promise<User> {
  const now = Date.now();
  const user: User = {
    id: crypto.randomUUID(),
    email: email.trim().toLowerCase(),
    name: name.trim() || email.split('@')[0] || 'Sin nombre',
    created_at: now,
    is_admin: isAdmin ? 1 : 0,
    avatar_color: null,
    avatar_image: null,
    profile_updated_at: now,
  };

  await dbRun(
    db,
    `insert into users (id, email, password_hash, name, created_at, is_admin, profile_updated_at)
     values (?, ?, ?, ?, ?, ?, ?)`,
    user.id,
    user.email,
    await hashPassword(password),
    user.name,
    user.created_at,
    user.is_admin,
    user.profile_updated_at,
  );

  return user;
}

export async function isAdmin(db: D1Database, userId: string): Promise<boolean> {
  const row = await dbFirst<{ is_admin: number }>(
    db,
    'select is_admin from users where id = ?',
    userId,
  );
  return row?.is_admin === 1;
}

export type UserWithHash = User & { password_hash: string };

export async function findUserByEmail(
  db: D1Database,
  email: string,
): Promise<UserWithHash | null> {
  return dbFirst<UserWithHash>(
    db,
    `select id, email, password_hash, name, created_at, is_admin,
            avatar_color, avatar_image, profile_updated_at
       from users where email = ?`,
    email.trim().toLowerCase(),
  );
}

export async function updatePasswordHash(db: D1Database, userId: string, hash: string) {
  await dbRun(db, 'update users set password_hash = ? where id = ?', hash, userId);
}

export async function countUsers(db: D1Database): Promise<number> {
  const row = await dbFirst<{ n: number }>(db, 'select count(*) as n from users');
  return Number(row?.n ?? 0);
}

export async function createSession(
  db: D1Database,
  userId: string,
  tokenDays: number,
): Promise<string> {
  const token = randomToken(24);
  const now = Date.now();
  await dbRun(
    db,
    'insert into tokens (token_hash, user_id, created_at, expires_at) values (?, ?, ?, ?)',
    sha256Hex(token),
    userId,
    now,
    now + tokenDays * 24 * 60 * 60 * 1000,
  );
  return token;
}

export async function userFromToken(db: D1Database, token: string): Promise<User | null> {
  return dbFirst<User>(
    db,
    `select u.id, u.email, u.name, u.created_at, u.is_admin,
            u.avatar_color, u.avatar_image, u.profile_updated_at
       from tokens t join users u on u.id = t.user_id
      where t.token_hash = ? and t.expires_at > ?`,
    sha256Hex(token),
    Date.now(),
  );
}

export async function revokeSession(db: D1Database, token: string): Promise<void> {
  await dbRun(db, 'delete from tokens where token_hash = ?', sha256Hex(token));
}

const INVITE_DAYS = 14;
const DAY = 24 * 60 * 60 * 1000;

export interface InviteRow {
  code_hash: string;
  code: string | null;
  workspace_id: string;
  email: string | null;
  role: 'admin' | 'member';
  created_by: string;
  created_at: number;
  expires_at: number;
  accepted_by: string | null;
  accepted_at: number | null;
}

export async function createInvite(
  db: D1Database,
  workspaceId: string,
  role: 'admin' | 'member',
  createdBy: string,
  email?: string,
): Promise<{ code: string; expiresAt: number }> {
  const code = randomToken(12);
  const now = Date.now();
  const expiresAt = now + INVITE_DAYS * DAY;

  await dbRun(
    db,
    `insert into invites (code_hash, code, workspace_id, email, role, created_by, created_at, expires_at)
     values (?, ?, ?, ?, ?, ?, ?, ?)`,
    sha256Hex(code),
    code,
    workspaceId,
    email?.toLowerCase() ?? null,
    role,
    createdBy,
    now,
    expiresAt,
  );

  return { code, expiresAt };
}

export async function findInvite(db: D1Database, code: string): Promise<InviteRow | null> {
  return dbFirst<InviteRow>(
    db,
    'select * from invites where code_hash = ? and accepted_at is null and expires_at > ?',
    sha256Hex(code),
    Date.now(),
  );
}

export interface ServerInviteRow {
  code_hash: string;
  code: string | null;
  email: string | null;
  created_by: string;
  created_at: number;
  expires_at: number;
  accepted_by: string | null;
  accepted_at: number | null;
}

export async function createServerInvite(
  db: D1Database,
  createdBy: string,
  email?: string,
): Promise<{ code: string; expiresAt: number }> {
  const code = randomToken(12);
  const now = Date.now();
  const expiresAt = now + INVITE_DAYS * DAY;

  await dbRun(
    db,
    `insert into server_invites (code_hash, code, email, created_by, created_at, expires_at)
     values (?, ?, ?, ?, ?, ?)`,
    sha256Hex(code),
    code,
    email?.toLowerCase() ?? null,
    createdBy,
    now,
    expiresAt,
  );

  return { code, expiresAt };
}

export async function findServerInvite(
  db: D1Database,
  code: string,
): Promise<ServerInviteRow | null> {
  return dbFirst<ServerInviteRow>(
    db,
    `select * from server_invites
      where code_hash = ? and accepted_at is null and expires_at > ?`,
    sha256Hex(code),
    Date.now(),
  );
}

export async function acceptServerInvite(
  db: D1Database,
  code: string,
  userId: string,
): Promise<boolean> {
  const invite = await findServerInvite(db, code);
  if (!invite) return false;

  await dbRun(
    db,
    'update server_invites set accepted_by = ?, accepted_at = ? where code_hash = ?',
    userId,
    Date.now(),
    invite.code_hash,
  );
  return true;
}

export async function listServerInvites(db: D1Database) {
  const since = Date.now() - 7 * DAY;
  return dbAll<{
    code: string | null;
    email: string | null;
    created_at: number;
    expires_at: number;
  }>(
    db,
    `select code, email, created_at, expires_at from server_invites
      where accepted_at is null and expires_at > ?
      order by created_at asc`,
    since,
  );
}

export async function revokeServerInvite(db: D1Database, code: string): Promise<boolean> {
  const result = await dbRun(db, 'delete from server_invites where code_hash = ?', sha256Hex(code));
  return Number(result.meta.changes ?? 0) > 0;
}

export async function acceptInvite(
  db: D1Database,
  code: string,
  userId: string,
): Promise<string | null> {
  const invite = await findInvite(db, code);
  if (!invite) return null;

  const now = Date.now();
  await db.batch([
    db
      .prepare(
        'insert or ignore into memberships (workspace_id, user_id, role, created_at) values (?, ?, ?, ?)',
      )
      .bind(invite.workspace_id, userId, invite.role, now),
    db
      .prepare('update invites set accepted_by = ?, accepted_at = ? where code_hash = ?')
      .bind(userId, now, invite.code_hash),
  ]);

  return invite.workspace_id;
}
