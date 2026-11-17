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

export type EntityKind = 'workspace' | 'space' | 'list' | 'card' | 'label';

export interface Change {
  entity: EntityKind;
  data: Record<string, unknown>;
}

const TABLES: Record<EntityKind, string> = {
  workspace: 'workspaces',
  space: 'spaces',
  list: 'lists',
  card: 'cards',
  label: 'labels',
};

/** Orden de aplicación: primero el padre, después el hijo. */
const ORDER: EntityKind[] = ['workspace', 'space', 'list', 'card', 'label'];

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
  label: ['id', 'space_id', 'owner_id', 'name', 'color', 'position', 'created_at', 'updated_at', 'rev', 'deleted_at'],
};

export function workspaceIdsOf(userId: string): string[] {
  return (
    db.prepare('select workspace_id as id from memberships where user_id = ?').all(userId) as Array<{
      id: string;
    }>
  ).map((row) => row.id);
}

export function roleIn(workspaceId: string, userId: string): 'owner' | 'editor' | 'viewer' | null {
  const row = db
    .prepare('select role from memberships where workspace_id = ? and user_id = ?')
    .get(workspaceId, userId) as { role: 'owner' | 'editor' | 'viewer' } | undefined;
  return row?.role ?? null;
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

  const inWorkspaces = workspaceIds.map(() => '?').join(',');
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
        `select * from workspaces where id in (${inWorkspaces}) and server_seq > ? order by server_seq limit ?`,
      )
      .all(...workspaceIds, cursor, limit) as Array<Record<string, unknown>>,
  );

  push(
    'space',
    db
      .prepare(
        `select * from spaces where workspace_id in (${inWorkspaces}) and server_seq > ? order by server_seq limit ?`,
      )
      .all(...workspaceIds, cursor, limit) as Array<Record<string, unknown>>,
  );

  push(
    'list',
    db
      .prepare(
        `select l.* from lists l join spaces s on s.id = l.space_id
          where s.workspace_id in (${inWorkspaces}) and l.server_seq > ?
          order by l.server_seq limit ?`,
      )
      .all(...workspaceIds, cursor, limit) as Array<Record<string, unknown>>,
  );

  push(
    'card',
    db
      .prepare(
        `select c.* from cards c join spaces s on s.id = c.space_id
          where s.workspace_id in (${inWorkspaces}) and c.server_seq > ?
          order by c.server_seq limit ?`,
      )
      .all(...workspaceIds, cursor, limit) as Array<Record<string, unknown>>,
  );

  // Las etiquetas son privadas: solo viajan las del propio usuario.
  push(
    'label',
    db
      .prepare(
        `select l.* from labels l join spaces s on s.id = l.space_id
          where s.workspace_id in (${inWorkspaces}) and l.owner_id = ? and l.server_seq > ?
          order by l.server_seq limit ?`,
      )
      .all(...workspaceIds, userId, cursor, limit) as Array<Record<string, unknown>>,
  );

  const exhausted = changes.length < limit;
  return { cursor: exhausted ? Math.max(maxSeq, cursor) : maxSeq, changes, me };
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

      if (role === 'viewer') {
        record(false, 'viewer');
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
