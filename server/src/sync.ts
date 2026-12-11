/**
 * Protocolo de sincronización.
 *
 * - **pull**: "dame todo lo que cambió después del cursor N" en las mesas donde
 *   el usuario es miembro. Las etiquetas de otras personas **no** se envían.
 * - **push**: el cliente manda entidades; el servidor aplica last-write-wins por
 *   `(updated_at, rev)` y le pone un `server_seq` nuevo para que los demás lo
 *   vean.
 *
 * No hay merge por campo: para un gestor de pestañas, dos personas editando la
 * misma tarjeta en el mismo segundo no existe en la práctica.
 */

import { randomUUID } from 'node:crypto';
import { db, currentSeq, nextSeq } from './db.js';

export type EntityKind = 'workspace' | 'space' | 'list' | 'card' | 'note' | 'label';

export interface Change {
  entity: EntityKind;
  data: Record<string, unknown>;
}

const TABLES: Record<EntityKind, string> = {
  workspace: 'workspaces',
  space: 'spaces',
  list: 'lists',
  card: 'cards',
  note: 'notes',
  label: 'labels',
};

/** Orden de aplicación: primero el padre, después el hijo. */
const ORDER: EntityKind[] = ['workspace', 'space', 'list', 'card', 'note', 'label'];

const COLUMNS: Record<EntityKind, string[]> = {
  workspace: [
    'id',
    'name',
    'owner_id',
    'color',
    'logo',
    'position',
    'created_at',
    'updated_at',
    'rev',
    'deleted_at',
  ],
  space: ['id', 'workspace_id', 'name', 'kind', 'color', 'position', 'created_at', 'updated_at', 'rev', 'deleted_at'],
  list: ['id', 'space_id', 'kind', 'name', 'icon', 'color', 'position', 'created_at', 'updated_at', 'rev', 'deleted_at'],
  card: [
    'id',
    'space_id',
    'list_id',
    'url',
    'title',
    'custom_title',
    'favicon_url',
    'note',
    'label_ids',
    'position',
    'created_at',
    'updated_at',
    'rev',
    'deleted_at',
  ],
  note: [
    'id',
    'space_id',
    'list_id',
    'title',
    'body',
    'position',
    'created_at',
    'updated_at',
    'rev',
    'deleted_at',
  ],
  label: [
    'id',
    'workspace_id',
    'owner_id',
    'name',
    'color',
    'position',
    'created_at',
    'updated_at',
    'rev',
    'deleted_at',
  ],
};

export function workspaceIdsOf(userId: string): string[] {
  return (
    db.prepare('select workspace_id as id from memberships where user_id = ?').all(userId) as Array<{
      id: string;
    }>
  ).map((row) => row.id);
}

export type Role = 'owner' | 'admin' | 'member';

export function roleIn(workspaceId: string, userId: string): Role | null {
  const row = db
    .prepare('select role from memberships where workspace_id = ? and user_id = ?')
    .get(workspaceId, userId) as { role: Role } | undefined;
  return row?.role ?? null;
}

/** Papel y si tiene los espacios limitados a los que se le dieron. */
export function accessIn(
  workspaceId: string,
  userId: string,
): { role: Role; restricted: boolean } | null {
  const row = db
    .prepare('select role, restricted from memberships where workspace_id = ? and user_id = ?')
    .get(workspaceId, userId) as { role: Role; restricted: number } | undefined;

  if (!row) return null;
  return { role: row.role, restricted: row.restricted === 1 };
}

/** ¿Puede este miembro ver (y tocar) ese espacio? */
function spaceAllowed(spaceId: string, userId: string): boolean {
  const space = db.prepare('select workspace_id as id from spaces where id = ?').get(spaceId) as
    | { id: string }
    | undefined;

  // Un espacio que aún no existe se puede crear: es nuevo y suyo.
  if (!space) return true;

  const access = accessIn(space.id, userId);
  if (!access) return false;
  if (access.role !== 'member' || !access.restricted) return true;

  return Boolean(
    db
      .prepare('select 1 from space_members where space_id = ? and user_id = ?')
      .get(spaceId, userId),
  );
}

function workspaceOfSpace(spaceId: string): string | null {
  const row = db.prepare('select workspace_id as id from spaces where id = ?').get(spaceId) as
    | { id: string }
    | undefined;
  return row?.id ?? null;
}

/** Mesa a la que pertenece una entidad, para comprobar permisos. */
export function workspaceOf(entity: EntityKind, data: Record<string, unknown>): string | null {
  if (entity === 'workspace') return String(data.id ?? '') || null;
  if (entity === 'space') return String(data.workspace_id ?? '') || null;
  // Las etiquetas cuelgan de la mesa, no de un espacio.
  if (entity === 'label') return String(data.workspace_id ?? '') || null;

  const spaceId = String(data.space_id ?? '');
  return spaceId ? workspaceOfSpace(spaceId) : null;
}

/** Perfil del usuario, sin la foto: se baja aparte, solo cuando cambia. */
export function profileOf(userId: string) {
  return db
    .prepare(
      `select id, name, avatar_color as avatarColor,
              profile_updated_at as profileUpdatedAt
         from users where id = ?`,
    )
    .get(userId) as
    | { id: string; name: string; avatarColor: string | null; profileUpdatedAt: number }
    | undefined;
}

export function pullChanges(userId: string, cursor: number, limit: number) {
  const me = profileOf(userId);
  const workspaceIds = workspaceIdsOf(userId);

  if (workspaceIds.length === 0) {
    return { cursor: currentSeq(), changes: [] as Change[], me };
  }

  /*
   * Un miembro «limitado» solo recibe los espacios que le dieron. El dueño y
   * los admins los ven todos, y un miembro sin límites también.
   */
  const memberships = db
    .prepare('select workspace_id, role, restricted from memberships where user_id = ?')
    .all(userId) as Array<{ workspace_id: string; role: Role; restricted: number }>;

  const full = memberships
    .filter((row) => row.role !== 'member' || row.restricted === 0)
    .map((row) => row.workspace_id);

  const limited = memberships
    .filter((row) => row.role === 'member' && row.restricted === 1)
    .map((row) => row.workspace_id);

  const allowedSpaces = limited.length
    ? (
        db
          .prepare(
            `select s.id from spaces s
               join space_members sm on sm.space_id = s.id and sm.user_id = ?
              where s.workspace_id in (${limited.map(() => '?').join(',')})`,
          )
          .all(userId, ...limited) as Array<{ id: string }>
      ).map((row) => row.id)
    : [];

  // Condición sobre un espacio (por su id).
  const spaceClause = [
    full.length ? `workspace_id in (${full.map(() => '?').join(',')})` : null,
    allowedSpaces.length ? `id in (${allowedSpaces.map(() => '?').join(',')})` : null,
  ]
    .filter(Boolean)
    .join(' or ');

  const spaceParams = [...full, ...allowedSpaces];
  if (!spaceClause) {
    return { cursor: currentSeq(), changes: [] as Change[], me };
  }

  // Para listas, tarjetas y etiquetas la condición va sobre su espacio.
  const childClause = [
    full.length ? `s.workspace_id in (${full.map(() => '?').join(',')})` : null,
    allowedSpaces.length ? `s.id in (${allowedSpaces.map(() => '?').join(',')})` : null,
  ]
    .filter(Boolean)
    .join(' or ');

  const changes: Change[] = [];
  let maxSeq = cursor;

  const push = (entity: EntityKind, rows: Array<Record<string, unknown>>) => {
    for (const row of rows) {
      changes.push({ entity, data: row });
      const seq = Number(row.server_seq ?? 0);
      if (seq > maxSeq) maxSeq = seq;
    }
  };

  push(
    'workspace',
    db
      .prepare(
        `select * from workspaces where id in (${workspaceIds.map(() => '?').join(',')})
            and server_seq > ? order by server_seq limit ?`,
      )
      .all(...workspaceIds, cursor, limit) as Array<Record<string, unknown>>,
  );

  push(
    'space',
    db
      .prepare(
        `select * from spaces where (${spaceClause}) and server_seq > ?
          order by server_seq limit ?`,
      )
      .all(...spaceParams, cursor, limit) as Array<Record<string, unknown>>,
  );

  push(
    'list',
    db
      .prepare(
        `select l.* from lists l join spaces s on s.id = l.space_id
          where (${childClause}) and l.server_seq > ?
          order by l.server_seq limit ?`,
      )
      .all(...spaceParams, cursor, limit) as Array<Record<string, unknown>>,
  );

  push(
    'card',
    db
      .prepare(
        `select c.* from cards c join spaces s on s.id = c.space_id
          where (${childClause}) and c.server_seq > ?
          order by c.server_seq limit ?`,
      )
      .all(...spaceParams, cursor, limit) as Array<Record<string, unknown>>,
  );

  push(
    'note',
    db
      .prepare(
        `select n.* from notes n join spaces s on s.id = n.space_id
          where (${childClause}) and n.server_seq > ?
          order by n.server_seq limit ?`,
      )
      .all(...spaceParams, cursor, limit) as Array<Record<string, unknown>>,
  );

  // Las etiquetas son privadas y de la mesa: viajan todas las del usuario en
  // las mesas donde está, sin mirar espacios.
  push(
    'label',
    db
      .prepare(
        `select * from labels
          where workspace_id in (${workspaceIds.map(() => '?').join(',')})
            and owner_id = ? and server_seq > ?
          order by server_seq limit ?`,
      )
      .all(...workspaceIds, userId, cursor, limit) as Array<Record<string, unknown>>,
  );

  /*
   * Espacios que esta persona no debería tener: los de una mesa donde está
   * limitada y que no le dieron. El cliente los borra de su copia local; si no,
   * seguiría viendo lo que vio antes de quitarle el acceso.
   */
  const hidden = limited.length
    ? (
        db
          .prepare(
            `select id from spaces
              where workspace_id in (${limited.map(() => '?').join(',')})
              ${allowedSpaces.length ? `and id not in (${allowedSpaces.map(() => '?').join(',')})` : ''}`,
          )
          .all(...limited, ...allowedSpaces) as Array<{ id: string }>
      ).map((row) => row.id)
    : [];

  const exhausted = changes.length < limit;
  return { cursor: exhausted ? Math.max(maxSeq, cursor) : maxSeq, changes, me, hidden };
}

export interface PushResult {
  cursor: number;
  applied: number;
  rejected: number;
  /** Qué pasó con cada fila, para que el cliente sepa qué reintentar. */
  details: PushRecord[];
}

export interface PushRecord {
  entity: EntityKind;
  id: string;
  ok: boolean;
  /** Motivo del rechazo, en clave para que el cliente lo traduzca. */
  reason?: 'no-access' | 'viewer' | 'missing-id' | 'older' | 'unknown-entity' | 'error';
  /** Qué dijo la base de datos, para poder arreglarlo sin adivinar. */
  message?: string;
}

export function pushChanges(userId: string, incoming: Change[]): PushResult {
  let applied = 0;
  let rejected = 0;
  const details: PushRecord[] = [];

  const ordered = [...incoming].sort((a, b) => ORDER.indexOf(a.entity) - ORDER.indexOf(b.entity));

  const run = db.transaction(() => {
    for (const change of ordered) {
      const id = String(change.data?.id ?? '');
      const record = (ok: boolean, reason?: PushRecord['reason'], message?: string) => {
        details.push({
          entity: change.entity,
          id,
          ok,
          reason,
          ...(message ? { message: message.slice(0, 200) } : {}),
        });
        if (ok) applied += 1;
        else rejected += 1;
      };

      const table = TABLES[change.entity];
      const columns = COLUMNS[change.entity];
      if (!table || !columns) {
        record(false, 'unknown-entity');
        continue;
      }

      if (!id) {
        record(false, 'missing-id');
        continue;
      }

      const role = roleIn(workspaceOf(change.entity, change.data) ?? '', userId);

      // Una mesa que aún no existe se puede crear desde el cliente: es suya.
      // Sin esto, un cliente con datos locales y un servidor vacío no puede
      // subir nada, porque ninguna fila hija pasa el control de permisos.
      if (!role && change.entity === 'workspace' && !workspaceExists(id)) {
        // SQLite valida las columnas NOT NULL antes de resolver el conflicto,
        // así que esta fila no se puede volver a insertar después: se da por
        // aplicada aquí mismo.
        claimWorkspace(id, change.data, userId);
        record(true);
        continue;
      }

      if (!role) {
        record(false, 'no-access');
        continue;
      }

      // Sin acceso a ese espacio no se puede escribir en él.
      const spaceId = String(change.data?.space_id ?? '');
      if (spaceId && !spaceAllowed(spaceId, userId)) {
        record(false, 'no-access');
        continue;
      }

      // El dueño de una etiqueta no se acepta del cliente: siempre es quien escribe.
      if (change.entity === 'label') change.data.owner_id = userId;

      // Una mesa ya existe con su dueño: se conserva. Sin esto, el `insert ...
      // on conflict` fallaba con "NOT NULL constraint failed: workspaces.owner_id"
      // (SQLite valida la fila nueva antes de resolver el conflicto) y renombrar
      // una mesa no se guardaba nunca.
      if (change.entity === 'workspace') {
        const owner = db.prepare('select owner_id from workspaces where id = ?').get(id) as
          | { owner_id: string }
          | undefined;
        change.data.owner_id = owner?.owner_id ?? userId;
      }

      const existing = db.prepare(`select updated_at, rev from ${table} where id = ?`).get(id) as
        | { updated_at: number; rev: string }
        | undefined;

      const incomingUpdated = Number(change.data.updated_at ?? 0);
      const incomingRev = String(change.data.rev ?? '');

      if (existing) {
        const wins =
          incomingUpdated > existing.updated_at ||
          (incomingUpdated === existing.updated_at && incomingRev > existing.rev);
        if (!wins) {
          record(false, 'older');
          continue;
        }
      }

      try {
        const values = columns.map((column) => normalize(column, change.data[column]));
        const seq = nextSeq();

        db.prepare(
          `insert into ${table} (${columns.join(', ')}, server_seq)
           values (${columns.map(() => '?').join(', ')}, ?)
           on conflict(id) do update set
             ${columns.map((column) => `${column} = excluded.${column}`).join(', ')},
             server_seq = excluded.server_seq`,
        ).run(...values, seq);

        record(true);
      } catch (error) {
        // Una fila rota (por ejemplo, una relación inexistente) no debe tumbar
        // el lote entero: se rechaza y las demás siguen.
        const message = error instanceof Error ? error.message : String(error);
        console.error('[push] rechazada', change.entity, id, message);
        record(false, 'error', message);
      }
    }
  });

  run();
  return { cursor: currentSeq(), applied, rejected, details };
}

function workspaceExists(id: string): boolean {
  return Boolean(db.prepare('select 1 from workspaces where id = ?').get(id));
}

/** Registra una mesa creada desde un cliente y deja a esa persona como dueña. */
function claimWorkspace(id: string, data: Record<string, unknown>, userId: string): void {
  const now = Date.now();
  db.prepare(
    `insert into workspaces (id, name, owner_id, position, created_at, updated_at, rev, server_seq)
     values (?, ?, ?, ?, ?, ?, ?, (select coalesce(max(server_seq),0)+1 from workspaces))`,
  ).run(
    id,
    String(data.name ?? 'Mesa'),
    userId,
    Number(data.position ?? now),
    Number(data.created_at ?? now),
    Number(data.updated_at ?? now),
    String(data.rev ?? randomUUID()),
  );

  db.prepare(
    'insert or ignore into memberships (workspace_id, user_id, role, created_at) values (?, ?, ?, ?)',
  ).run(id, userId, 'owner', now);
}

function normalize(column: string, value: unknown): unknown {
  if (value === undefined || value === null) return null;
  if (column === 'label_ids') return JSON.stringify(value);
  if (typeof value === 'boolean') return value ? 1 : 0;
  return value;
}
