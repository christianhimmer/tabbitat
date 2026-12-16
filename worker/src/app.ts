import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { dbAll, dbFirst, dbRun, getSetting, nextSeqBlock, setSetting } from './db.js';
import { config, VERSION, type AppEnv } from './env.js';
import {
  acceptInvite,
  acceptServerInvite,
  countUsers,
  createInvite,
  createServerInvite,
  createSession,
  createUser,
  findInvite,
  findServerInvite,
  findUserByEmail,
  hashPassword,
  isAdmin,
  listServerInvites,
  revokeServerInvite,
  revokeSession,
  sha256Hex,
  updatePasswordHash,
  userFromToken,
  verifyPassword,
  type User,
} from './auth.js';
import { pullChanges, pushChanges, roleIn, workspaceIdsOf, type Change } from './sync.js';

export const app = new Hono<AppEnv>();

// El token va en el header Authorization, no en cookies: abrir CORS es seguro.
app.use(
  '*',
  cors({
    origin: '*',
    allowHeaders: ['Authorization', 'Content-Type'],
    allowMethods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  }),
);

app.get('/health', (c) => c.json({ ok: true, service: 'tabbitat-sync', version: VERSION }));

const layout = (title: string, body: string) => `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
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
  code { display:block; margin:14px 0; padding:12px 14px; border-radius:11px; background:#1a1a1c; border:1px solid rgba(250,250,250,.09);
         font-size:14px; word-break:break-all; }
  footer { margin-top:20px; padding-top:14px; border-top:1px solid rgba(250,250,250,.09); font-size:12px; color:#7c7c7c; }
  .error { color:#ef5350; }
</style>
</head>
<body>
  <div class="card">
    <div class="brand"><span class="mark"><i></i><i></i><i></i></span> Tabbitat</div>
    ${body}
  </div>
</body>
</html>`;

const serverName = (c: { env: AppEnv['Bindings'] }, name: string) =>
  getSetting(c.env.DB, 'server_name', config(c.env).serverName);
const serverColor = async (c: { env: AppEnv['Bindings'] }) =>
  (await getSetting(c.env.DB, 'server_color', '')) || null;
const serverLogo = async (c: { env: AppEnv['Bindings'] }) =>
  (await getSetting(c.env.DB, 'server_logo', '')) || null;

app.get('/', async (c) => {
  const cfg = config(c.env);
  const name = await serverName(c, cfg.serverName);
  return c.html(
    layout(
      `${name} · Tabbitat`,
      `<h1>Servidor de sincronización</h1>
       <p class="sub">${name}</p>
       <div class="pill"><span class="dot"></span> funcionando</div>
       <p><strong>Registro cerrado.</strong> Solo se puede crear cuenta con una invitación de quien administra este servidor.</p>
       <p>Para conectar la extensión:</p>
       <ol>
         <li>Abre Tabbitat y ve a <strong>Ajustes → Cuenta</strong>.</li>
         <li>Elige <strong>Conectar a mi servidor</strong>.</li>
         <li>Pega la dirección del servidor <code>${cfg.publicUrl || 'https://tu-servidor'}</code> y el correo con el que te invitaron.</li>
       </ol>
       <footer>tabbitat-sync v${VERSION} · Cloudflare Workers + D1</footer>`,
    ),
  );
});

/** Identidad pública del servidor: la extensión la usa al conectar. */
app.get('/server', async (c) => {
  const cfg = config(c.env);
  const registration =
    (await getSetting(c.env.DB, 'registration_open', cfg.allowRegistration ? '1' : '0')) === '1';
  return c.json({
    name: await serverName(c, cfg.serverName),
    version: VERSION,
    registration: registration ? 'open' : 'invite',
  });
});

const auth = async (
  c: {
    req: { header: (name: string) => string | undefined };
    env: AppEnv['Bindings'];
    json: (body: unknown, status: number) => Response;
    set: (key: 'user' | 'token', value: unknown) => void;
  },
  next: () => Promise<void>,
) => {
  const header = c.req.header('authorization') ?? '';
  const token = header.toLowerCase().startsWith('bearer ') ? header.slice(7) : '';
  const user = token ? await userFromToken(c.env.DB, token) : null;

  if (!user) return c.json({ error: 'No autorizado' }, 401);

  c.set('user', user);
  c.set('token', token);
  await next();
  return undefined;
};

const isEmail = (value: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value);

/** Crea una mesa con su dueño. Devuelve el id. */
async function createWorkspaceFor(db: D1Database, userId: string, name: string): Promise<string> {
  const now = Date.now();
  const id = crypto.randomUUID();
  const seq = await nextSeqBlock(db, 1);
  await db.batch([
    db
      .prepare(
        `insert into workspaces (id, name, owner_id, position, created_at, updated_at, rev, server_seq)
         values (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(id, name, userId, now, now, now, crypto.randomUUID(), seq),
    db
      .prepare(
        'insert into memberships (workspace_id, user_id, role, created_at) values (?, ?, ?, ?)',
      )
      .bind(id, userId, 'owner', now),
  ]);
  return id;
}

// ---------------------------------------------------------------------------
// Cuentas
// ---------------------------------------------------------------------------

app.post('/auth/register', async (c) => {
  const db = c.env.DB;
  const body = await c.req.json<{
    email?: string;
    password?: string;
    name?: string;
    invite?: string;
  }>();
  const email = (body.email ?? '').trim().toLowerCase();
  const password = body.password ?? '';

  if (!isEmail(email)) return c.json({ error: 'Correo no válido' }, 400);
  if (password.length < 8)
    return c.json({ error: 'La contraseña necesita 8 caracteres o más' }, 400);
  if (await findUserByEmail(db, email))
    return c.json({ error: 'Ese correo ya está registrado' }, 409);

  const invite = body.invite ? await findInvite(db, body.invite) : null;
  const serverInvite =
    body.invite && !invite ? await findServerInvite(db, body.invite) : null;
  const first = (await countUsers(db)) === 0;
  const registrationOpen =
    (await getSetting(db, 'registration_open', config(c.env).allowRegistration ? '1' : '0')) ===
    '1';

  if (!first && !invite && !serverInvite && !registrationOpen) {
    return c.json({ error: 'El registro está cerrado: hace falta una invitación' }, 403);
  }

  if (serverInvite?.email && serverInvite.email !== email) {
    return c.json({ error: 'La invitación es para otro correo' }, 403);
  }
  if (invite?.email && invite.email !== email) {
    return c.json({ error: 'La invitación es para otro correo' }, 403);
  }

  const user = await createUser(db, email, password, body.name ?? '', first);
  if (first) await createWorkspaceFor(db, user.id, 'Mi mesa de trabajo');
  if (body.invite) await acceptInvite(db, body.invite, user.id);
  if (body.invite) await acceptServerInvite(db, body.invite, user.id);
  if (serverInvite) await createWorkspaceFor(db, user.id, 'Mi mesa de trabajo');

  const token = await createSession(db, user.id, config(c.env).tokenDays);
  return c.json({ token, user }, 201);
});

app.post('/auth/login', async (c) => {
  const db = c.env.DB;
  const body = await c.req.json<{ email?: string; password?: string }>();
  const email = (body.email ?? '').trim().toLowerCase();

  const row = await findUserByEmail(db, email);
  if (!row || !(await verifyPassword(body.password ?? '', row.password_hash))) {
    return c.json({ error: 'Correo o contraseña incorrectos' }, 401);
  }

  // Si venía un hash scrypt del servidor Node, se actualiza a PBKDF2.
  if (row.password_hash.startsWith('scrypt$')) {
    try {
      await updatePasswordHash(db, row.id, await hashPassword(body.password ?? ''));
    } catch {
      // No bloquea el inicio de sesión si falla la actualización.
    }
  }

  const { password_hash: _ignored, ...user } = row;
  return c.json({ token: await createSession(db, row.id, config(c.env).tokenDays), user });
});

app.post('/auth/logout', auth, async (c) => {
  await revokeSession(c.env.DB, c.get('token'));
  return c.json({ ok: true });
});

app.get('/auth/me', auth, async (c) => {
  const user = c.get('user');
  const workspaces = await dbAll(
    c.env.DB,
    `select w.*, m.role from workspaces w
       join memberships m on m.workspace_id = w.id
      where m.user_id = ? and w.deleted_at is null
      order by w.position, w.name`,
    user.id,
  );
  return c.json({ user, workspaces });
});

/** Cambiar el perfil (nombre, color y foto viven en la cuenta). */
app.patch('/profile', auth, async (c) => {
  const db = c.env.DB;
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
    if (body.avatarImage && body.avatarImage.length > 400_000) {
      return c.json({ error: 'La imagen es demasiado grande' }, 413);
    }
    changes.push('avatar_image = ?');
    values.push(body.avatarImage ?? null);
  }
  if (changes.length === 0) return c.json({ user });

  changes.push('profile_updated_at = ?');
  values.push(Date.now());
  await dbRun(db, `update users set ${changes.join(', ')} where id = ?`, ...values, user.id);

  const updated = await dbFirst(
    db,
    `select id, email, name, created_at, is_admin,
            avatar_color, avatar_image, profile_updated_at
       from users where id = ?`,
    user.id,
  );
  return c.json({ user: updated });
});

// ---------------------------------------------------------------------------
// Mesas de trabajo
// ---------------------------------------------------------------------------

app.get('/workspaces', auth, async (c) => {
  const user = c.get('user');
  const includeDeleted = c.req.query('all') === '1';
  const rows = await dbAll(
    c.env.DB,
    `select w.*, m.role from workspaces w
       join memberships m on m.workspace_id = w.id
      where m.user_id = ?${includeDeleted ? '' : ' and w.deleted_at is null'}
      order by w.position, w.name`,
    user.id,
  );
  return c.json({ workspaces: rows });
});

app.post('/workspaces', auth, async (c) => {
  const user = c.get('user');
  const body = await c.req.json<{ name?: string }>();
  const name = (body.name ?? '').trim();
  if (!name) return c.json({ error: 'Falta el nombre' }, 400);
  const id = await createWorkspaceFor(c.env.DB, user.id, name);
  return c.json({ id, name }, 201);
});

app.post('/workspaces/:id/invites', auth, async (c) => {
  const db = c.env.DB;
  const user = c.get('user');
  const workspaceId = c.req.param('id');
  if ((await roleIn(db, workspaceId, user.id)) !== 'owner') {
    return c.json({ error: 'Solo el dueño puede invitar' }, 403);
  }
  const body = await c.req
    .json<{ email?: string }>()
    .catch(() => ({ email: undefined }));
  const { code, expiresAt } = await createInvite(db, workspaceId, 'member', user.id, body?.email);
  return c.json({ code, role: 'member', expiresAt }, 201);
});

app.get('/invites/:code', async (c) => {
  const db = c.env.DB;
  const cfg = config(c.env);
  const code = c.req.param('code');
  const invite = await findInvite(db, code);
  const serverInvite = invite ? null : await findServerInvite(db, code);

  if (!invite && !serverInvite) {
    return c.json({ valid: false, error: 'Invitación vencida o ya usada' }, 404);
  }
  if (serverInvite) {
    return c.json({
      valid: true,
      server: await serverName(c, cfg.serverName),
      workspace: null,
      role: null,
      expiresAt: serverInvite.expires_at,
    });
  }

  const workspace = await dbFirst<{ name: string }>(
    db,
    'select name from workspaces where id = ?',
    invite!.workspace_id,
  );
  return c.json({
    valid: true,
    server: await serverName(c, cfg.serverName),
    workspace: workspace?.name ?? 'Mesa de trabajo',
    role: invite!.role,
    expiresAt: invite!.expires_at,
  });
});

app.get('/join/:code', async (c) => {
  const db = c.env.DB;
  const cfg = config(c.env);
  const code = c.req.param('code');
  const invite = await findInvite(db, code);
  const serverInvite = invite ? null : await findServerInvite(db, code);
  const name = await serverName(c, cfg.serverName);

  const valid = Boolean(invite || serverInvite);
  const title = valid
    ? serverInvite
      ? 'Te invitaron a un servidor'
      : 'Te invitaron a una mesa de trabajo'
    : 'Invitación no válida';
  const workspace = invite
    ? (await dbFirst<{ name: string }>(db, 'select name from workspaces where id = ?', invite.workspace_id))
        ?.name ?? 'Mesa de trabajo'
    : '';
  const role = invite?.role === 'admin' ? 'administrador de la mesa' : 'miembro';

  return c.html(
    layout(
      `${title} · ${name}`,
      serverInvite
        ? `<h1>${title}</h1>
           <p>En <strong>${name}</strong> puedes crear tu cuenta: es tuya, con tu propia mesa de trabajo. No verás las mesas de otras personas.</p>
           <ol><li>Instala la extensión <strong>Tabbitat</strong> en tu navegador.</li><li>Al abrirla, elige <strong>Crear cuenta</strong>.</li><li>Dirección del servidor:</li></ol>
           <code>${cfg.publicUrl || ''}</code>
           <ol start="4"><li>Usa este código de invitación:</li></ol><code>${code}</code>`
        : invite
          ? `<h1>${title}</h1>
             <p>En el servidor <strong>${name}</strong>, rol: ${role}.</p>
             <code>${workspace}</code>
             <ol><li>Abre Tabbitat → <strong>Ajustes → Cuenta → Conectar</strong>.</li><li>Pega esta URL del servidor y el correo con el que te invitaron.</li><li>Usa este código cuando lo pida:</li></ol>
             <code>${code}</code>`
          : `<h1 class="error">${title}</h1><p>El enlace venció o ya se usó. Pide una nueva.</p>`,
    ),
  );
});

app.post('/invites/:code/accept', auth, async (c) => {
  const user = c.get('user');
  const workspaceId = await acceptInvite(c.env.DB, c.req.param('code'), user.id);
  if (!workspaceId) return c.json({ error: 'Invitación vencida o ya usada' }, 404);
  return c.json({ workspaceId });
});

// ---------------------------------------------------------------------------
// Ajustes del servidor (solo administrador)
// ---------------------------------------------------------------------------

app.get('/settings', auth, async (c) => {
  const db = c.env.DB;
  const cfg = config(c.env);
  const user = c.get('user');
  return c.json({
    serverName: await serverName(c, cfg.serverName),
    serverColor: await serverColor(c),
    serverLogo: await serverLogo(c),
    registrationOpen:
      (await getSetting(db, 'registration_open', cfg.allowRegistration ? '1' : '0')) === '1',
    isAdmin: await isAdmin(db, user.id),
    publicUrl: cfg.publicUrl,
  });
});

app.patch('/settings', auth, async (c) => {
  const db = c.env.DB;
  const cfg = config(c.env);
  const user = c.get('user');
  if (!(await isAdmin(db, user.id))) return c.json({ error: 'Solo el administrador' }, 403);

  const body = await c.req.json<{
    registrationOpen?: boolean;
    serverName?: string;
    serverColor?: string | null;
    serverLogo?: string | null;
  }>();

  if (typeof body.registrationOpen === 'boolean') {
    await setSetting(db, 'registration_open', body.registrationOpen ? '1' : '0');
  }
  if (body.serverName !== undefined) {
    const name = body.serverName.trim().slice(0, 40);
    if (!name) return c.json({ error: 'El nombre no puede quedar vacío' }, 400);
    await setSetting(db, 'server_name', name);
  }
  if (body.serverColor !== undefined) {
    await setSetting(
      db,
      'server_color',
      body.serverColor ? String(body.serverColor).slice(0, 32) : '',
    );
  }
  if (body.serverLogo !== undefined) {
    if (body.serverLogo && body.serverLogo.length > 400_000) {
      return c.json({ error: 'La imagen es demasiado grande' }, 413);
    }
    await setSetting(db, 'server_logo', body.serverLogo ?? '');
  }

  return c.json({
    serverName: await serverName(c, cfg.serverName),
    serverColor: await serverColor(c),
    serverLogo: await serverLogo(c),
    registrationOpen:
      (await getSetting(db, 'registration_open', cfg.allowRegistration ? '1' : '0')) === '1',
  });
});

/* Invitaciones al servidor (solo administrador). */

app.post('/invites', auth, async (c) => {
  const db = c.env.DB;
  const cfg = config(c.env);
  const user = c.get('user');
  if (!(await isAdmin(db, user.id)))
    return c.json({ error: 'Solo el administrador puede invitar' }, 403);

  const body = await c.req.json<{ email?: string }>().catch(() => ({ email: undefined }));
  const { code, expiresAt } = await createServerInvite(db, user.id, body?.email?.trim() || undefined);
  return c.json({ code, expiresAt, link: `${cfg.publicUrl}/join/${code}` }, 201);
});

app.get('/invites', auth, async (c) => {
  const db = c.env.DB;
  const cfg = config(c.env);
  const user = c.get('user');
  if (!(await isAdmin(db, user.id))) return c.json({ error: 'Solo el administrador' }, 403);

  const invites = (await listServerInvites(db)).map((row) => ({
    code: row.code,
    email: row.email,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    link: row.code ? `${cfg.publicUrl}/join/${row.code}` : null,
  }));
  return c.json({ invites });
});

/** Personas de una mesa, con su papel y los espacios que tienen. */
async function membersOf(db: D1Database, workspaceId: string) {
  const rows = await dbAll<{
    id: string;
    name: string;
    email: string;
    avatarColor: string | null;
    role: 'owner' | 'admin' | 'member';
    restricted: number;
    joinedAt: number;
  }>(
    db,
    `select u.id, u.name, u.email, u.avatar_color as avatarColor,
            m.role, m.restricted, m.created_at as joinedAt
       from memberships m join users u on u.id = m.user_id
      where m.workspace_id = ?
      order by case m.role when 'owner' then 0 when 'admin' then 1 else 2 end, u.name`,
    workspaceId,
  );
  const grants = await dbAll<{ id: string; userId: string }>(
    db,
    `select sm.space_id as id, sm.user_id as userId from space_members sm
       join spaces s on s.id = sm.space_id
      where s.workspace_id = ?`,
    workspaceId,
  );
  return rows.map((row) => ({
    ...row,
    restricted: row.restricted === 1,
    spaceIds: grants.filter((grant) => grant.userId === row.id).map((grant) => grant.id),
  }));
}

app.get('/workspaces/:id/members', auth, async (c) => {
  const db = c.env.DB;
  const user = c.get('user');
  const workspaceId = c.req.param('id');
  if (!(await roleIn(db, workspaceId, user.id)))
    return c.json({ error: 'No perteneces a esa mesa' }, 403);
  return c.json({ members: await membersOf(db, workspaceId), me: user.id });
});

app.patch('/workspaces/:id/members/:userId', auth, async (c) => {
  const db = c.env.DB;
  const user = c.get('user');
  const workspaceId = c.req.param('id');
  const targetId = c.req.param('userId');
  const role = await roleIn(db, workspaceId, user.id);
  if (role !== 'owner' && role !== 'admin') {
    return c.json({ error: 'Solo el dueño o un admin pueden cambiar papeles' }, 403);
  }
  if ((await roleIn(db, workspaceId, targetId)) === 'owner') {
    return c.json({ error: 'El dueño de la mesa no se puede cambiar' }, 400);
  }
  const body = await c.req.json<{ role?: 'admin' | 'member' }>();
  if (body.role !== 'admin' && body.role !== 'member') {
    return c.json({ error: 'Papel no válido' }, 400);
  }
  await dbRun(
    db,
    'update memberships set role = ? where workspace_id = ? and user_id = ?',
    body.role,
    workspaceId,
    targetId,
  );
  return c.json({ members: await membersOf(db, workspaceId) });
});

app.delete('/workspaces/:id/members/:userId', auth, async (c) => {
  const db = c.env.DB;
  const user = c.get('user');
  const workspaceId = c.req.param('id');
  const targetId = c.req.param('userId');
  const role = await roleIn(db, workspaceId, user.id);
  const isSelf = targetId === user.id;

  if (!isSelf && role !== 'owner' && role !== 'admin') {
    return c.json({ error: 'Solo el dueño o un admin pueden quitar miembros' }, 403);
  }
  if ((await roleIn(db, workspaceId, targetId)) === 'owner') {
    return c.json({ error: 'El dueño no puede salir de la mesa' }, 400);
  }

  await db.batch([
    db
      .prepare(
        `delete from space_members where user_id = ?
          and space_id in (select id from spaces where workspace_id = ?)`,
      )
      .bind(targetId, workspaceId),
    db
      .prepare('delete from memberships where workspace_id = ? and user_id = ?')
      .bind(workspaceId, targetId),
  ]);
  return c.json({ members: await membersOf(db, workspaceId) });
});

app.put('/workspaces/:id/members/:userId/spaces', auth, async (c) => {
  const db = c.env.DB;
  const user = c.get('user');
  const workspaceId = c.req.param('id');
  const targetId = c.req.param('userId');
  const role = await roleIn(db, workspaceId, user.id);
  if (role !== 'owner' && role !== 'admin') {
    return c.json({ error: 'Solo el dueño o un admin reparten los espacios' }, 403);
  }
  if ((await roleIn(db, workspaceId, targetId)) === 'owner') {
    return c.json({ error: 'El dueño ve toda la mesa' }, 400);
  }

  const body = await c.req.json<{ restricted?: boolean; spaceIds?: string[] }>();
  const restricted = body.restricted === true;
  const ids = Array.isArray(body.spaceIds)
    ? body.spaceIds.filter((id) => typeof id === 'string')
    : [];

  const statements: D1PreparedStatement[] = [
    db
      .prepare('update memberships set restricted = ? where workspace_id = ? and user_id = ?')
      .bind(restricted ? 1 : 0, workspaceId, targetId),
    db
      .prepare(
        'delete from space_members where user_id = ? and space_id in (select id from spaces where workspace_id = ?)',
      )
      .bind(targetId, workspaceId),
  ];
  if (restricted) {
    for (const spaceId of ids) {
      statements.push(
        db
          .prepare(
            `insert or ignore into space_members (space_id, user_id)
             select id, ? from spaces where id = ? and workspace_id = ?`,
          )
          .bind(targetId, spaceId, workspaceId),
      );
    }
  }
  await db.batch(statements);
  return c.json({ members: await membersOf(db, workspaceId) });
});

app.get('/workspaces/:id/invites', auth, async (c) => {
  const db = c.env.DB;
  const cfg = config(c.env);
  const user = c.get('user');
  const workspaceId = c.req.param('id');
  if ((await roleIn(db, workspaceId, user.id)) !== 'owner') {
    return c.json({ error: 'Solo el dueño puede ver las invitaciones' }, 403);
  }
  const rows = await dbAll<{
    code: string | null;
    email: string | null;
    role: string;
    created_at: number;
    expires_at: number;
  }>(
    db,
    `select code, email, role, created_at, expires_at from invites
      where workspace_id = ? and accepted_at is null and expires_at > ?
      order by created_at desc`,
    workspaceId,
    Date.now(),
  );
  const base = cfg.publicUrl || '';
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

app.delete('/invites/:code', auth, async (c) => {
  const db = c.env.DB;
  const user = c.get('user');
  const code = c.req.param('code');

  if ((await isAdmin(db, user.id)) && (await revokeServerInvite(db, code))) {
    return c.json({ ok: true });
  }

  const invite = await dbFirst<{ workspace_id: string }>(
    db,
    'select workspace_id from invites where code_hash = ?',
    sha256Hex(code),
  );
  if (!invite) return c.json({ error: 'No existe' }, 404);
  if ((await roleIn(db, invite.workspace_id, user.id)) !== 'owner') {
    return c.json({ error: 'Solo el dueño puede revocar' }, 403);
  }
  await dbRun(db, 'delete from invites where code_hash = ?', sha256Hex(code));
  return c.json({ ok: true });
});

// ---------------------------------------------------------------------------
// Sincronización
// ---------------------------------------------------------------------------

app.get('/sync/pull', auth, async (c) => {
  const cfg = config(c.env);
  const user = c.get('user');
  const cursor = Number(c.req.query('cursor') ?? 0) || 0;
  const limit = Math.min(Number(c.req.query('limit') ?? cfg.pullLimit) || cfg.pullLimit, 1000);
  return c.json(await pullChanges(c.env.DB, user.id, cursor, limit));
});

app.post('/sync/push', auth, async (c) => {
  const user = c.get('user');
  const body = await c.req.json<{ changes?: Change[] }>();
  const changes = Array.isArray(body.changes) ? body.changes : [];
  if (changes.length > 2000) {
    return c.json({ error: 'Demasiados cambios en una sola petición' }, 413);
  }
  const result = await pushChanges(c.env.DB, user.id, changes);
  return c.json(result);
});

/**
 * Avisos en vivo: en Workers no hay memoria compartida entre peticiones.
 * La extensión reintenta con espera creciente; el latido periódico del cliente
 * mantiene la sincronización al día.
 */
app.get('/sync/events', auth, () => new Response(null, { status: 204 }));

app.get('/sync/status', auth, async (c) => {
  const user = c.get('user');
  return c.json({ workspaces: (await workspaceIdsOf(c.env.DB, user.id)).length });
});
