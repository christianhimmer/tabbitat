import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { randomUUID } from 'node:crypto';
import { db } from './db.js';
import { env, VERSION } from './env.js';
import {
  acceptInvite,
  countUsers,
  createInvite,
  createSession,
  createUser,
  findInvite,
  findUserByEmail,
  revokeSession,
  userFromToken,
  verifyPassword,
  type User,
} from './auth.js';
import { pullChanges, pushChanges, roleIn, workspaceIdsOf, type Change } from './sync.js';

type Variables = { user: User; token: string };

export const app = new Hono<{ Variables: Variables }>();

// El token va en el header Authorization, no en cookies: abrir CORS es seguro.
app.use('*', cors({ origin: '*', allowHeaders: ['Authorization', 'Content-Type'], allowMethods: ['GET', 'POST', 'PATCH', 'DELETE'] }));

app.get('/health', (c) => c.json({ ok: true, service: 'tabbitat-sync', version: VERSION }));

const auth = async (
  c: { req: { header: (name: string) => string | undefined }; json: (body: unknown, status: number) => Response; set: (key: string, value: unknown) => void },
  next: () => Promise<void>,
) => {
  const header = c.req.header('authorization') ?? '';
  const token = header.toLowerCase().startsWith('bearer ') ? header.slice(7) : '';
  const user = token ? userFromToken(token) : null;

  if (!user) return c.json({ error: 'No autorizado' }, 401);

  c.set('user', user);
  c.set('token', token);
  await next();
  return undefined;
};

const isEmail = (value: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value);

// ---------------------------------------------------------------------------
// Cuentas
// ---------------------------------------------------------------------------

app.post('/auth/register', async (c) => {
  const body = await c.req.json<{ email?: string; password?: string; name?: string; invite?: string }>();
  const email = (body.email ?? '').trim().toLowerCase();
  const password = body.password ?? '';

  if (!isEmail(email)) return c.json({ error: 'Correo no válido' }, 400);
  if (password.length < 8) return c.json({ error: 'La contraseña necesita 8 caracteres o más' }, 400);
  if (findUserByEmail(email)) return c.json({ error: 'Ese correo ya está registrado' }, 409);

  const invite = body.invite ? findInvite(body.invite) : null;
  const first = countUsers() === 0;

  if (!first && !invite && !env.allowRegistration) {
    return c.json({ error: 'El registro está cerrado: hace falta una invitación' }, 403);
  }

  const user = createUser(email, password, body.name ?? '');
  if (invite?.email && invite.email !== email) {
    return c.json({ error: 'La invitación es para otro correo' }, 403);
  }
  if (body.invite) acceptInvite(body.invite, user.id);

  const token = createSession(user.id);
  return c.json({ token, user }, 201);
});

app.post('/auth/login', async (c) => {
  const body = await c.req.json<{ email?: string; password?: string }>();
  const email = (body.email ?? '').trim().toLowerCase();

  const row = findUserByEmail(email);
  if (!row || !verifyPassword(body.password ?? '', row.password_hash)) {
    return c.json({ error: 'Correo o contraseña incorrectos' }, 401);
  }

  const { password_hash: _ignored, ...user } = row;
  return c.json({ token: createSession(user.id), user });
});

app.post('/auth/logout', auth, (c) => {
  revokeSession(c.get('token'));
  return c.json({ ok: true });
});

app.get('/auth/me', auth, (c) => {
  const user = c.get('user');
  const workspaces = db
    .prepare(
      `select w.*, m.role from workspaces w
         join memberships m on m.workspace_id = w.id
        where m.user_id = ? and w.deleted_at is null
        order by w.position, w.name`,
    )
    .all(user.id);

  return c.json({ user, workspaces });
});

// ---------------------------------------------------------------------------
// Mesas de trabajo
// ---------------------------------------------------------------------------

app.get('/workspaces', auth, (c) => {
  const user = c.get('user');
  const rows = db
    .prepare(
      `select w.*, m.role from workspaces w
         join memberships m on m.workspace_id = w.id
        where m.user_id = ? and w.deleted_at is null
        order by w.position, w.name`,
    )
    .all(user.id);

  return c.json({ workspaces: rows });
});

app.post('/workspaces', auth, async (c) => {
  const user = c.get('user');
  const body = await c.req.json<{ name?: string }>();
  const name = (body.name ?? '').trim();
  if (!name) return c.json({ error: 'Falta el nombre' }, 400);

  const now = Date.now();
  const id = randomUUID();

  db.transaction(() => {
    db.prepare(
      `insert into workspaces (id, name, owner_id, position, created_at, updated_at, rev, server_seq)
       values (?, ?, ?, ?, ?, ?, ?, (select coalesce(max(server_seq),0)+1 from workspaces))`,
    ).run(id, name, user.id, now, now, now, randomUUID());

    db.prepare(
      'insert into memberships (workspace_id, user_id, role, created_at) values (?, ?, ?, ?)',
    ).run(id, user.id, 'owner', now);
  })();

  return c.json({ id, name }, 201);
});

app.post('/workspaces/:id/invites', auth, async (c) => {
  const user = c.get('user');
  const workspaceId = c.req.param('id');

  if (roleIn(workspaceId, user.id) !== 'owner') {
    return c.json({ error: 'Solo el dueño puede invitar' }, 403);
  }

  const body = await c.req.json<{ role?: 'editor' | 'viewer'; email?: string }>();
  const role = body.role === 'viewer' ? 'viewer' : 'editor';
  const { code, expiresAt } = createInvite(workspaceId, role, user.id, body.email);

  return c.json({ code, role, expiresAt }, 201);
});

app.post('/invites/:code/accept', auth, (c) => {
  const user = c.get('user');
  const workspaceId = acceptInvite(c.req.param('code'), user.id);
  if (!workspaceId) return c.json({ error: 'Invitación vencida o ya usada' }, 404);
  return c.json({ workspaceId });
});

// ---------------------------------------------------------------------------
// Sincronización
// ---------------------------------------------------------------------------

app.get('/sync/pull', auth, (c) => {
  const user = c.get('user');
  const cursor = Number(c.req.query('cursor') ?? 0) || 0;
  const limit = Math.min(Number(c.req.query('limit') ?? env.pullLimit) || env.pullLimit, 1000);

  return c.json(pullChanges(user.id, cursor, limit));
});

app.post('/sync/push', auth, async (c) => {
  const user = c.get('user');
  const body = await c.req.json<{ changes?: Change[] }>();
  const changes = Array.isArray(body.changes) ? body.changes : [];

  if (changes.length > 2000) return c.json({ error: 'Demasiados cambios en una sola petición' }, 413);

  return c.json(pushChanges(user.id, changes));
});

app.get('/sync/status', auth, (c) => {
  const user = c.get('user');
  return c.json({ workspaces: workspaceIdsOf(user.id).length });
});
