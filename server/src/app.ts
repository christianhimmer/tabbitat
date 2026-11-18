import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { randomUUID } from 'node:crypto';
import { db, getSetting, setSetting } from './db.js';
import { env, VERSION } from './env.js';
import {
  acceptInvite,
  acceptServerInvite,
  countUsers,
  isAdmin,
  sha256,
  createInvite,
  createServerInvite,
  createSession,
  createUser,
  findInvite,
  findServerInvite,
  findUserByEmail,
  listServerInvites,
  revokeServerInvite,
  revokeSession,
  userFromToken,
  verifyPassword,
  type User,
} from './auth.js';
import { pullChanges, pushChanges, roleIn, workspaceIdsOf, type Change } from './sync.js';
import { broadcast, eventsRoute } from './events.js';

type Variables = { user: User; token: string };

export const app = new Hono<{ Variables: Variables }>();

// El token va en el header Authorization, no en cookies: abrir CORS es seguro.
app.use('*', cors({ origin: '*', allowHeaders: ['Authorization', 'Content-Type'], allowMethods: ['GET', 'POST', 'PATCH', 'DELETE'] }));

app.get('/health', (c) => c.json({ ok: true, service: 'tabbitat-sync', version: VERSION }));


/** Página raíz: alguien abre la URL en el navegador y entiende qué es esto. */
app.get('/', (c) =>
  c.html(`<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${env.serverName} · Tabbitat</title>
<style>
  :root { color-scheme: dark; }
  body { margin:0; min-height:100vh; display:grid; place-items:center; background:#1c1c1e; color:#dbdbdb;
         font-family: ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; padding:24px; }
  .card { width:min(560px,100%); background:#222; border:1px solid rgba(250,250,250,.09); border-radius:18px; padding:28px 30px; }
  .brand { display:flex; align-items:center; gap:10px; margin-bottom:20px; font-weight:600; font-size:15px; }
  .mark { display:flex; flex-direction:column; gap:2px; width:26px; height:26px; padding:0 5px; border-radius:7px; background:#0f172a; justify-content:center; }
  .mark i { display:block; height:3px; border-radius:2px; background:#f59e0b; }
  .mark i:nth-child(2){ width:78%; background:#fbbf24 } .mark i:nth-child(3){ width:56%; background:#fde68a }
  h1 { margin:0 0 4px; font-size:21px; letter-spacing:-.01em; }
  .sub { margin:0 0 18px; font-size:13px; color:#a0a0a0; }
  .pill { display:inline-flex; align-items:center; gap:7px; padding:5px 11px; border-radius:999px;
          background:rgba(34,197,94,.12); color:#4ade80; font-size:12px; font-weight:600; margin-bottom:18px; }
  .dot { width:7px; height:7px; border-radius:50%; background:#22c55e; }
  p, li { font-size:13.5px; line-height:1.65; color:#a0a0a0; }
  strong { color:#dbdbdb; font-weight:600; }
  ol { margin:0; padding-left:20px; }
  code { padding:2px 6px; border-radius:5px; background:#1a1a1c; border:1px solid rgba(250,250,250,.09); font-size:12.5px; }
  footer { margin-top:20px; padding-top:14px; border-top:1px solid rgba(250,250,250,.09); font-size:12px; color:#7c7c7c; }
</style>
</head>
<body>
  <div class="card">
    <div class="brand"><span class="mark"><i></i><i></i><i></i></span> Tabbitat</div>
    <h1>Servidor de sincronización</h1>
    <p class="sub">${env.serverName}</p>
    <div class="pill"><span class="dot"></span> funcionando</div>
    <p><strong>Registro cerrado.</strong> Solo se puede crear cuenta con una invitación de quien administra este servidor.</p>
    <p>Para conectar la extensión:</p>
    <ol>
      <li>Abre Tabbitat y ve a <strong>Ajustes → Cuenta</strong>.</li>
      <li>Elige <strong>Conectar a mi servidor</strong>.</li>
      <li>Pega la dirección del servidor <code>${env.publicUrl || 'https://tu-servidor'}</code> y el correo con el que te invitaron.</li>
    </ol>
    <footer>tabbitat-sync v${VERSION} · datos en SQLite, un solo contenedor</footer>
  </div>
</body>
</html>`),
);

/** Identidad pública del servidor: la extensión la usa al conectar. */
/** Nombre del servidor: lo que el administrador haya puesto, o el del .env. */
const serverName = () => getSetting('server_name', env.serverName);
const serverColor = () => getSetting('server_color', '') || null;
const serverLogo = () => getSetting('server_logo', '') || null;

app.get('/server', (c) =>
  c.json({
    name: serverName(),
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

/** Crea una mesa con su dueño. Devuelve el id. */
function createWorkspaceFor(userId: string, name: string): string {
  const now = Date.now();
  const id = randomUUID();

  db.transaction(() => {
    db.prepare(
      `insert into workspaces (id, name, owner_id, position, created_at, updated_at, rev, server_seq)
       values (?, ?, ?, ?, ?, ?, ?, (select coalesce(max(server_seq),0)+1 from workspaces))`,
    ).run(id, name, userId, now, now, now, randomUUID());

    db.prepare(
      'insert into memberships (workspace_id, user_id, role, created_at) values (?, ?, ?, ?)',
    ).run(id, userId, 'owner', now);
  })();

  return id;
}

const registrationOpen = () => getSetting('registration_open', env.allowRegistration ? '1' : '0') === '1';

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
  const serverInvite = body.invite && !invite ? findServerInvite(body.invite) : null;
  const first = countUsers() === 0;

  if (!first && !invite && !serverInvite && !registrationOpen()) {
    return c.json({ error: 'El registro está cerrado: hace falta una invitación' }, 403);
  }

  if (serverInvite?.email && serverInvite.email !== email) {
    return c.json({ error: 'La invitación es para otro correo' }, 403);
  }

  if (invite?.email && invite.email !== email) {
    return c.json({ error: 'La invitación es para otro correo' }, 403);
  }

  // El primero que se registra es el administrador y estrena su mesa.
  const user = createUser(email, password, body.name ?? '', first);
  if (first) createWorkspaceFor(user.id, 'Mi mesa de trabajo');
  if (body.invite) acceptInvite(body.invite, user.id);
  if (body.invite) acceptServerInvite(body.invite, user.id);

  // Quien entra con una invitación del servidor tiene su propia mesa.
  if (serverInvite) createWorkspaceFor(user.id, 'Mi mesa de trabajo');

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

/**
 * Cambiar el perfil. El nombre, el color y la foto viven en la cuenta, no en el
 * navegador: así todos los equipos ven lo mismo.
 */
app.patch('/profile', auth, async (c) => {
  const user = c.get('user');
  const body = await c.req.json<{
    name?: string;
    avatarColor?: string | null;
    avatarImage?: string | null;
  }>();

  const changes: string[] = [];
  const values: unknown[] = [];

  if (body.name !== undefined) {
    const name = body.name.trim().slice(0, 60);
    if (!name) return c.json({ error: 'El nombre no puede quedar vacío' }, 400);
    changes.push('name = ?');
    values.push(name);
  }

  if (body.avatarColor !== undefined) {
    changes.push('avatar_color = ?');
    values.push(body.avatarColor ? String(body.avatarColor).slice(0, 32) : null);
  }

  if (body.avatarImage !== undefined) {
    // Una foto de 256 px en data URL no llega ni de lejos a este tope.
    if (body.avatarImage && body.avatarImage.length > 400_000) {
      return c.json({ error: 'La imagen es demasiado grande' }, 413);
    }
    changes.push('avatar_image = ?');
    values.push(body.avatarImage ?? null);
  }

  if (changes.length === 0) return c.json({ user });

  changes.push('profile_updated_at = ?');
  values.push(Date.now());

  db.prepare(`update users set ${changes.join(', ')} where id = ?`).run(...values, user.id);

  const updated = db
    .prepare(
      `select id, email, name, created_at, is_admin,
              avatar_color, avatar_image, profile_updated_at
         from users where id = ?`,
    )
    .get(user.id);

  return c.json({ user: updated });
});

// ---------------------------------------------------------------------------
// Mesas de trabajo
// ---------------------------------------------------------------------------

app.get('/workspaces', auth, (c) => {
  const user = c.get('user');
  const includeDeleted = c.req.query('all') === '1';

  const rows = db
    .prepare(
      `select w.*, m.role from workspaces w
         join memberships m on m.workspace_id = w.id
        where m.user_id = ?${includeDeleted ? '' : ' and w.deleted_at is null'}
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

  const id = createWorkspaceFor(user.id, name);

  return c.json({ id, name }, 201);
});

app.post('/workspaces/:id/invites', auth, async (c) => {
  const user = c.get('user');
  const workspaceId = c.req.param('id');

  if (roleIn(workspaceId, user.id) !== 'owner') {
    return c.json({ error: 'Solo el dueño puede invitar' }, 403);
  }

  const body = await c.req.json<{ email?: string }>().catch(() => ({ email: undefined }));
  // Quien entra por invitación lo hace como Miembro, igual que en Toby.
  const role = 'member' as const;
  const { code, expiresAt } = createInvite(workspaceId, role, user.id, body?.email);

  return c.json({ code, role, expiresAt }, 201);
});

/**
 * Info pública de una invitación. No expone correos ni datos de la mesa:
 * solo el nombre, el rol y hasta cuándo vale, para que la extensión pueda
 * mostrar "te invitaron a la mesa X" antes de crear la cuenta.
 */
app.get('/invites/:code', (c) => {
  const code = c.req.param('code');
  const invite = findInvite(code);
  const serverInvite = invite ? null : findServerInvite(code);

  if (!invite && !serverInvite) {
    return c.json({ valid: false, error: 'Invitación vencida o ya usada' }, 404);
  }

  if (serverInvite) {
    return c.json({
      valid: true,
      server: serverName(),
      workspace: null,
      role: null,
      expiresAt: serverInvite.expires_at,
    });
  }

  const workspace = db
    .prepare('select name from workspaces where id = ?')
    .get(invite!.workspace_id) as { name: string } | undefined;

  return c.json({
    valid: true,
    server: serverName(),
    workspace: workspace?.name ?? 'Mesa de trabajo',
    role: invite!.role,
    expiresAt: invite!.expires_at,
  });
});

/** Página para abrir desde el enlace que se manda por correo. */
app.get('/join/:code', (c) => {
  const code = c.req.param('code');
  const invite = findInvite(code);
  const serverInvite = invite ? null : findServerInvite(code);

  const valid = Boolean(invite || serverInvite);
  const title = valid
    ? serverInvite
      ? 'Te invitaron a un servidor'
      : 'Te invitaron a una mesa de trabajo'
    : 'Invitación no válida';
  const workspace = invite
    ? (db.prepare('select name from workspaces where id = ?').get(invite.workspace_id) as
        | { name: string }
        | undefined)?.name ?? 'Mesa de trabajo'
    : '';
  const role = invite?.role === 'admin' ? 'administrador de la mesa' : 'miembro';

  return c.html(`<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · ${serverName()}</title>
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
    ${serverInvite
      ? `<h1>${title}</h1>
         <p>En <strong>${serverName()}</strong> puedes crear tu cuenta: es tuya, con
            tu propia mesa de trabajo. No verás las mesas de otras personas.</p>
         <ol>
           <li>Instala la extensión <strong>Tabbitat</strong> en tu navegador.</li>
           <li>Al abrirla, elige <strong>Crear cuenta</strong>.</li>
           <li>Dirección del servidor:</li>
         </ol>
         <code>${env.publicUrl || ''}</code>
         <ol start="4">
           <li>Usa este código de invitación:</li>
         </ol>
         <code>${code}</code>`
      : invite
        ? `<h1>${title}</h1>
           <p>En el servidor <strong>${serverName()}</strong>, rol: ${role}.</p>
           <code>${workspace}</code>
           <ol>
             <li>Abre Tabbitat → <strong>Ajustes → Cuenta → Conectar</strong>.</li>
             <li>Pega esta URL del servidor y el correo con el que te invitaron.</li>
             <li>Usa este código cuando lo pida:</li>
           </ol>
           <code>${code}</code>`
        : `<h1 class="error">${title}</h1>
           <p>El enlace venció o ya se usó. Pide una nueva.</p>`}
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
// Ajustes del servidor (solo administrador)
// ---------------------------------------------------------------------------

app.get('/settings', auth, (c) => {
  const user = c.get('user');
  return c.json({
    serverName: serverName(),
    serverColor: serverColor(),
    serverLogo: serverLogo(),
    registrationOpen: registrationOpen(),
    isAdmin: isAdmin(user.id),
    publicUrl: env.publicUrl,
  });
});

/**
 * Ajustes del servidor: registro abierto y su identidad (nombre, color, icono).
 * El nombre y el icono son del servidor, no de una mesa: los ven todas las
 * personas que se conecten.
 */
app.patch('/settings', auth, async (c) => {
  const user = c.get('user');
  if (!isAdmin(user.id)) return c.json({ error: 'Solo el administrador' }, 403);

  const body = await c.req.json<{
    registrationOpen?: boolean;
    serverName?: string;
    serverColor?: string | null;
    serverLogo?: string | null;
  }>();

  if (typeof body.registrationOpen === 'boolean') {
    setSetting('registration_open', body.registrationOpen ? '1' : '0');
  }

  if (body.serverName !== undefined) {
    const name = body.serverName.trim().slice(0, 40);
    if (!name) return c.json({ error: 'El nombre no puede quedar vacío' }, 400);
    setSetting('server_name', name);
  }

  if (body.serverColor !== undefined) {
    setSetting('server_color', body.serverColor ? String(body.serverColor).slice(0, 32) : '');
  }

  if (body.serverLogo !== undefined) {
    if (body.serverLogo && body.serverLogo.length > 400_000) {
      return c.json({ error: 'La imagen es demasiado grande' }, 413);
    }
    setSetting('server_logo', body.serverLogo ?? '');
  }

  return c.json({
    serverName: serverName(),
    serverColor: serverColor(),
    serverLogo: serverLogo(),
    registrationOpen: registrationOpen(),
  });
});

/* -------------------------------------------------------------------------
   Invitaciones al servidor (solo administrador)
   -------------------------------------------------------------------------
   Solo sirven para crear una cuenta. No dan acceso a ninguna mesa. */

app.post('/invites', auth, async (c) => {
  const user = c.get('user');
  if (!isAdmin(user.id)) return c.json({ error: 'Solo el administrador puede invitar' }, 403);

  const body = await c.req.json<{ email?: string }>().catch(() => ({ email: undefined }));
  const { code, expiresAt } = createServerInvite(user.id, body?.email?.trim() || undefined);

  return c.json({ code, expiresAt, link: `${env.publicUrl || ''}/join/${code}` }, 201);
});

app.get('/invites', auth, (c) => {
  const user = c.get('user');
  if (!isAdmin(user.id)) return c.json({ error: 'Solo el administrador' }, 403);

  const base = env.publicUrl || '';
  return c.json({
    invites: listServerInvites().map((row) => ({
      code: row.code,
      email: row.email,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
      link: row.code ? `${base}/join/${row.code}` : null,
    })),
  });
});

/** Personas de una mesa, con su papel y los espacios que tienen. */
function membersOf(workspaceId: string) {
  const rows = db
    .prepare(
      `select u.id, u.name, u.email, u.avatar_color as avatarColor,
              m.role, m.restricted, m.created_at as joinedAt
         from memberships m join users u on u.id = m.user_id
        where m.workspace_id = ?
        order by case m.role when 'owner' then 0 when 'admin' then 1 else 2 end, u.name`,
    )
    .all(workspaceId) as Array<{
    id: string;
    name: string;
    email: string;
    avatarColor: string | null;
    role: 'owner' | 'admin' | 'member';
    restricted: number;
    joinedAt: number;
  }>;

  const grants = db
    .prepare(
      `select sm.space_id as id, sm.user_id as userId from space_members sm
         join spaces s on s.id = sm.space_id
        where s.workspace_id = ?`,
    )
    .all(workspaceId) as Array<{ id: string; userId: string }>;

  return rows.map((row) => ({
    ...row,
    restricted: row.restricted === 1,
    spaceIds: grants.filter((grant) => grant.userId === row.id).map((grant) => grant.id),
  }));
}

app.get('/workspaces/:id/members', auth, (c) => {
  const user = c.get('user');
  const workspaceId = c.req.param('id');

  if (!roleIn(workspaceId, user.id)) return c.json({ error: 'No perteneces a esa mesa' }, 403);

  return c.json({ members: membersOf(workspaceId), me: user.id });
});

app.patch('/workspaces/:id/members/:userId', auth, async (c) => {
  const user = c.get('user');
  const workspaceId = c.req.param('id');
  const targetId = c.req.param('userId');

  const role = roleIn(workspaceId, user.id);
  if (role !== 'owner' && role !== 'admin') {
    return c.json({ error: 'Solo el dueño o un admin pueden cambiar papeles' }, 403);
  }

  if (roleIn(workspaceId, targetId) === 'owner') {
    return c.json({ error: 'El dueño de la mesa no se puede cambiar' }, 400);
  }

  const body = await c.req.json<{ role?: 'admin' | 'member' }>();
  if (body.role !== 'admin' && body.role !== 'member') {
    return c.json({ error: 'Papel no válido' }, 400);
  }

  db.prepare('update memberships set role = ? where workspace_id = ? and user_id = ?').run(
    body.role,
    workspaceId,
    targetId,
  );

  return c.json({ members: membersOf(workspaceId) });
});

app.delete('/workspaces/:id/members/:userId', auth, (c) => {
  const user = c.get('user');
  const workspaceId = c.req.param('id');
  const targetId = c.req.param('userId');

  const role = roleIn(workspaceId, user.id);
  const isSelf = targetId === user.id;

  // Uno puede irse por su cuenta; para sacar a otro hace falta ser dueño o admin.
  if (!isSelf && role !== 'owner' && role !== 'admin') {
    return c.json({ error: 'Solo el dueño o un admin pueden quitar miembros' }, 403);
  }

  if (roleIn(workspaceId, targetId) === 'owner') {
    return c.json({ error: 'El dueño no puede salir de la mesa' }, 400);
  }

  db.prepare('delete from space_members where user_id = ? and space_id in (select id from spaces where workspace_id = ?)').run(
    targetId,
    workspaceId,
  );
  db.prepare('delete from memberships where workspace_id = ? and user_id = ?').run(
    workspaceId,
    targetId,
  );

  return c.json({ members: membersOf(workspaceId) });
});

/**
 * Espacios a los que llega un miembro. `restricted: false` = todos.
 * Solo el dueño o un admin lo cambian.
 */
app.put('/workspaces/:id/members/:userId/spaces', auth, async (c) => {
  const user = c.get('user');
  const workspaceId = c.req.param('id');
  const targetId = c.req.param('userId');

  const role = roleIn(workspaceId, user.id);
  if (role !== 'owner' && role !== 'admin') {
    return c.json({ error: 'Solo el dueño o un admin reparten los espacios' }, 403);
  }

  if (roleIn(workspaceId, targetId) === 'owner') {
    return c.json({ error: 'El dueño ve toda la mesa' }, 400);
  }

  const body = await c.req.json<{ restricted?: boolean; spaceIds?: string[] }>();
  const restricted = body.restricted === true;
  const ids = Array.isArray(body.spaceIds) ? body.spaceIds.filter((id) => typeof id === 'string') : [];

  db.transaction(() => {
    db.prepare('update memberships set restricted = ? where workspace_id = ? and user_id = ?').run(
      restricted ? 1 : 0,
      workspaceId,
      targetId,
    );

    db.prepare(
      'delete from space_members where user_id = ? and space_id in (select id from spaces where workspace_id = ?)',
    ).run(targetId, workspaceId);

    if (restricted) {
      const insert = db.prepare(
        'insert or ignore into space_members (space_id, user_id) select id, ? from spaces where id = ? and workspace_id = ?',
      );
      for (const spaceId of ids) insert.run(targetId, spaceId, workspaceId);
    }
  })();

  return c.json({ members: membersOf(workspaceId) });
});

/** Invitaciones pendientes de una mesa, con su enlace listo para mandar. */
app.get('/workspaces/:id/invites', auth, (c) => {
  const user = c.get('user');
  const workspaceId = c.req.param('id');

  if (roleIn(workspaceId, user.id) !== 'owner') {
    return c.json({ error: 'Solo el dueño puede ver las invitaciones' }, 403);
  }

  const rows = db
    .prepare(
      `select code, email, role, created_at, expires_at from invites
        where workspace_id = ? and accepted_at is null and expires_at > ?
        order by created_at desc`,
    )
    .all(workspaceId, Date.now()) as Array<{
    code: string | null;
    email: string | null;
    role: string;
    created_at: number;
    expires_at: number;
  }>;

  const base = env.publicUrl || '';
  return c.json({
    invites: rows.map((row) => ({
      code: row.code,
      email: row.email,
      role: row.role,
      expiresAt: row.expires_at,
      link: row.code ? `${base}/join/${row.code}` : null,
    })),
  });
});

app.delete('/invites/:code', auth, (c) => {
  const user = c.get('user');
  const code = c.req.param('code');

  // Primero las del servidor: son las que crea el administrador.
  if (isAdmin(user.id) && revokeServerInvite(code)) return c.json({ ok: true });

  const invite = db
    .prepare('select workspace_id from invites where code_hash = ?')
    .get(sha256(code)) as { workspace_id: string } | undefined;

  if (!invite) return c.json({ error: 'No existe' }, 404);
  if (roleIn(invite.workspace_id, user.id) !== 'owner') {
    return c.json({ error: 'Solo el dueño puede revocar' }, 403);
  }

  db.prepare('delete from invites where code_hash = ?').run(sha256(code));
  return c.json({ ok: true });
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

  const result = pushChanges(user.id, changes);

  // Quien tenga la app abierta en otro navegador se entera ahora, no dentro de
  // medio minuto.
  if (result.applied > 0) {
    broadcast(c.get('token'), { seq: result.cursor, applied: result.applied });
  }

  return c.json(result);
});

/**
 * Avisos en vivo (SSE). La conexión queda abierta; el navegador la reabre sola
 * si se corta.
 */
app.get('/sync/events', auth, eventsRoute());

app.get('/sync/status', auth, (c) => {
  const user = c.get('user');
  return c.json({ workspaces: workspaceIdsOf(user.id).length });
});
