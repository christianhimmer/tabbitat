import { serve } from '@hono/node-server';
import { randomUUID } from 'node:crypto';
import { app } from './app.js';
import { countUsers, createUser } from './auth.js';
import { db } from './db.js';
import { env, VERSION } from './env.js';

/**
 * Si la base está vacía y hay ADMIN_EMAIL/ADMIN_PASSWORD, crea la cuenta
 * administradora con su mesa inicial. Así el primer arranque deja algo usable.
 */
function bootstrap(): void {
  // Autocuración: si hay usuarios pero ninguno es administrador, el más antiguo
  // pasa a serlo. Cubre bases creadas antes de existir el rol.
  const admins = db.prepare('select count(*) as n from users where is_admin = 1').get() as { n: number };
  if (admins.n === 0) {
    const oldest = db.prepare('select id, email from users order by created_at limit 1').get() as
      | { id: string; email: string }
      | undefined;
    if (oldest) {
      db.prepare('update users set is_admin = 1 where id = ?').run(oldest.id);
      console.log(`[tabbitat] ${oldest.email} pasa a administrador`);
    }
  }

  if (countUsers() > 0) return;

  if (!env.adminEmail || !env.adminPassword) {
    console.warn(
      '[tabbitat] Base vacía y sin ADMIN_EMAIL/ADMIN_PASSWORD: el primer registro será el administrador.',
    );
    return;
  }

  const user = createUser(env.adminEmail, env.adminPassword, env.adminEmail.split('@')[0] ?? 'Admin', true);
  const now = Date.now();
  const workspaceId = randomUUID();

  db.transaction(() => {
    db.prepare(
      `insert into workspaces (id, name, owner_id, position, created_at, updated_at, rev, server_seq)
       values (?, ?, ?, ?, ?, ?, ?, 1)`,
    ).run(workspaceId, 'Mi mesa de trabajo', user.id, 1000, now, now, randomUUID());

    db.prepare(
      'insert into memberships (workspace_id, user_id, role, created_at) values (?, ?, ?, ?)',
    ).run(workspaceId, user.id, 'owner', now);
  })();

  console.log(`[tabbitat] Cuenta administradora creada: ${user.email}`);
}

bootstrap();

serve({ fetch: app.fetch, port: env.port, hostname: '0.0.0.0' }, (info) => {
  console.log(`[tabbitat] tabbitat-sync v${VERSION} escuchando en http://0.0.0.0:${info.port}`);
  console.log(`[tabbitat] base de datos: ${env.dbPath}`);
  console.log(`[tabbitat] registro abierto: ${env.allowRegistration ? 'sí' : 'no (por invitación)'}`);
});
