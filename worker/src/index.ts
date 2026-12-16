import { app } from './app.js';
import { countUsers, createUser } from './auth.js';
import { dbFirst, dbRun } from './db.js';
import { config, type Bindings } from './env.js';

/**
 * Primer arranque: crea la cuenta administradora si la base está vacía y hay
 * ADMIN_EMAIL/ADMIN_PASSWORD. También repara una base con usuarios pero sin
 * administrador. Se ejecuta una vez por aislamiento del Worker.
 */
async function bootstrap(bindings: Bindings): Promise<void> {
  const db = bindings.DB;
  const cfg = config(bindings);

  const admins = await dbFirst<{ n: number }>(
    db,
    'select count(*) as n from users where is_admin = 1',
  );
  if (!admins || Number(admins.n) === 0) {
    const oldest = await dbFirst<{ id: string; email: string }>(
      db,
      'select id, email from users order by created_at limit 1',
    );
    if (oldest) {
      await dbRun(db, 'update users set is_admin = 1 where id = ?', oldest.id);
      console.log(`[tabbitat] ${oldest.email} pasa a administrador`);
    }
  }

  if ((await countUsers(db)) > 0) return;
  if (!cfg.adminEmail || !cfg.adminPassword) return;

  const user = await createUser(
    db,
    cfg.adminEmail,
    cfg.adminPassword,
    cfg.adminEmail.split('@')[0] ?? 'Admin',
    true,
  );
  const now = Date.now();
  const workspaceId = crypto.randomUUID();

  await db.batch([
    db
      .prepare(
        `insert into workspaces (id, name, owner_id, position, created_at, updated_at, rev, server_seq)
         values (?, ?, ?, ?, ?, ?, ?, 1)`,
      )
      .bind(workspaceId, 'Mi mesa de trabajo', user.id, 1000, now, now, crypto.randomUUID()),
    db
      .prepare('insert into memberships (workspace_id, user_id, role, created_at) values (?, ?, ?, ?)')
      .bind(workspaceId, user.id, 'owner', now),
    db
      .prepare(
        `insert into settings (key, value) values ('__seq', '1')
         on conflict(key) do update set value = case
           when cast(settings.value as integer) < 1 then '1' else settings.value end`,
      ),
  ]);
  console.log(`[tabbitat] Cuenta administradora creada: ${user.email}`);
}

let bootstrapPromise: Promise<void> | null = null;

function ensureBootstrap(bindings: Bindings): Promise<void> {
  if (!bootstrapPromise) {
    bootstrapPromise = bootstrap(bindings).catch((error) => {
      // Si falla (por ejemplo, la migración aún no se aplicó), se reintenta.
      bootstrapPromise = null;
      throw error;
    });
  }
  return bootstrapPromise;
}

export default {
  async fetch(request: Request, env: Bindings, ctx: ExecutionContext): Promise<Response> {
    try {
      await ensureBootstrap(env);
    } catch (error) {
      console.error('[tabbitat] bootstrap falló', error);
    }
    return app.fetch(request, env, ctx);
  },
};
