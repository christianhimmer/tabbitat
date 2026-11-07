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

/** Identidad pública del servidor: la extensión la usa al conectar. */
app.get('/server', (c) =>
  c.json({
    name: env.serverName,
    version: VERSION,
    registration: env.allowRegistration ? 'open' : 'invite',
  }),
);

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

/**
 * Info pública de una invitación. No expone correos ni datos de la mesa:
 * solo el nombre, el rol y hasta cuándo vale, para que la extensión pueda
 * mostrar "te invitaron a la mesa X" antes de crear la cuenta.
 */
app.get('/invites/:code', (c) => {
  const invite = findInvite(c.req.param('code'));
  if (!invite) return c.json({ valid: false, error: 'Invitación vencida o ya usada' }, 404);

  const workspace = db
    .prepare('select name from workspaces where id = ?')
    .get(invite.workspace_id) as { name: string } | undefined;

  return c.json({
    valid: true,
    server: env.serverName,
    workspace: workspace?.name ?? 'Mesa de trabajo',
    role: invite.role,
    expiresAt: invite.expires_at,
  });
});

/** Página para abrir desde el enlace que se manda por correo. */
app.get('/join/:code', (c) => {
  const code = c.req.param('code');
  const invite = findInvite(code);

  const title = invite ? 'Te invitaron a una mesa de trabajo' : 'Invitación no válida';
  const workspace = invite
    ? (db.prepare('select name from workspaces where id = ?').get(invite.workspace_id) as
        | { name: string }
        | undefined)?.name ?? 'Mesa de trabajo'
    : '';
  const role = invite?.role === 'viewer' ? 'solo lectura' : 'puede editar';

  return c.html(`<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · ${env.serverName}</title>
<style>
  :root { color-scheme: dark; }
  body { margin:0; min-height:100vh; display:grid; place-items:center; background:#1c1c1e; color:#dbdbdb;
         font-family: ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; padding:24px; }
  .card { width:min(520px,100%); background:#222; border:1px solid rgba(250,250,250,.09); border-radius:18px; padding:26px 28px; }
  h1 { margin:0 0 6px; font-size:20px; }
  p  { margin:0 0 14px; font-size:14px; line-height:1.6; color:#a0a0a0; }
  strong { color:#dbdbdb; }
  .brand { display:flex; align-items:center; gap:9px; margin-bottom:18px; font-weight:600; font-size:14px; }
  .mark { display:flex; flex-direction:column; gap:2px; width:24px; height:24px; padding:0 5px; border-radius:7px; background:#0f172a; justify-content:center; }
  .mark i { display:block; height:3px; border-radius:2px; background:#f59e0b; }
  .mark i:nth-child(2){ width:78%; background:#fbbf24 } .mark i:nth-child(3){ width:56%; background:#fde68a }
  code { display:block; margin:14px 0; padding:12px 14px; border-radius:11px; background:#1a1a1c; border:1px solid rgba(250,250,250,.09);
         font-size:15px; letter-spacing:.02em; word-break:break-all; }
  ol { margin:0; padding-left:20px; font-size:14px; line-height:1.7; color:#a0a0a0; }
  .error { color:#ef5350; }
</style>
</head>
<body>
  <div class="card">
    <div class="brand"><span class="mark"><i></i><i></i><i></i></span> Tabbitat</div>
    ${invite
      ? `<h1>${title}</h1>
         <p>En el servidor <strong>${env.serverName}</strong>, rol: ${role}.</p>
         <code>${workspace}</code>
         <ol>
           <li>Abre Tabbitat → <strong>Ajustes → Cuenta → Conectar</strong>.</li>
           <li>Pega esta URL del servidor y el correo con el que te invitaron.</li>
           <li>Usa este código cuando lo pida:</li>
         </ol>
         <code>${code}</code>`
      : `<h1 class="error">${title}</h1>
         <p>El enlace venció o ya se usó. Pide una invitación nueva.</p>`}
  </div>
</body>
</html>`);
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
