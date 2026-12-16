/**
 * Protocolo de sincronización sobre D1.
 *
 * - **pull**: todo lo que cambió después del cursor N en las mesas del usuario.
 * - **push**: last-write-wins por (updated_at, rev), asignando un server_seq
 *   nuevo a cada fila aceptada. Las escrituras van en lotes con db.batch para
 *   que una sincronización grande no haga una llamada por fila.
 */

import { dbAll, dbFirst, dbRun, currentSeq, nextSeqBlock } from './db.js';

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
  space: [
    'id',
    'workspace_id',
    'name',
    'kind',
    'color',
    'position',
    'created_at',
    'updated_at',
    'rev',
    'deleted_at',
  ],
  list: [
    'id',
    'space_id',
    'kind',
    'name',
    'icon',
    'color',
    'position',
    'created_at',
    'updated_at',
    'rev',
    'deleted_at',
  ],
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

export type Role = 'owner' | 'admin' | 'member';

interface Membership {
  role: Role;
  restricted: number;
}

export async function workspaceIdsOf(db: D1Database, userId: string): Promise<string[]> {
  const rows = await dbAll<{ id: string }>(
    db,
    'select workspace_id as id from memberships where user_id = ?',
    userId,
  );
  return rows.map((row) => row.id);
}

export async function roleIn(
  db: D1Database,
  workspaceId: string,
  userId: string,
): Promise<Role | null> {
  const row = await dbFirst<{ role: Role }>(
    db,
    'select role from memberships where workspace_id = ? and user_id = ?',
    workspaceId,
    userId,
  );
  return row?.role ?? null;
}

export async function profileOf(db: D1Database, userId: string) {
  return dbFirst<{
    id: string;
    name: string;
    avatarColor: string | null;
    profileUpdatedAt: number;
  }>(
    db,
    `select id, name, avatar_color as avatarColor,
            profile_updated_at as profileUpdatedAt
       from users where id = ?`,
    userId,
  );
}

export async function pullChanges(
  db: D1Database,
  userId: string,
  cursor: number,
  limit: number,
) {
  const me = await profileOf(db, userId);
  const workspaceIds = await workspaceIdsOf(db, userId);

  if (workspaceIds.length === 0) {
    return { cursor: await currentSeq(db), changes: [] as Change[], me };
  }

  const memberships = await dbAll<{ workspace_id: string; role: Role; restricted: number }>(
    db,
    'select workspace_id, role, restricted from memberships where user_id = ?',
    userId,
  );

  const full = memberships
    .filter((row) => row.role !== 'member' || row.restricted === 0)
    .map((row) => row.workspace_id);
  const limited = memberships
    .filter((row) => row.role === 'member' && row.restricted === 1)
    .map((row) => row.workspace_id);

  let allowedSpaces: string[] = [];
  if (limited.length > 0) {
    const rows = await dbAll<{ id: string }>(
      db,
      `select s.id from spaces s
         join space_members sm on sm.space_id = s.id and sm.user_id = ?
        where s.workspace_id in (${limited.map(() => '?').join(',')})`,
      userId,
      ...limited,
    );
    allowedSpaces = rows.map((row) => row.id);
  }

  const spaceClause = [
    full.length ? `workspace_id in (${full.map(() => '?').join(',')})` : null,
    allowedSpaces.length ? `id in (${allowedSpaces.map(() => '?').join(',')})` : null,
  ]
    .filter(Boolean)
    .join(' or ');
  const spaceParams = [...full, ...allowedSpaces];

  if (!spaceClause) {
    return { cursor: await currentSeq(db), changes: [] as Change[], me };
  }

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
    await dbAll<Record<string, unknown>>(
      db,
      `select * from workspaces where id in (${workspaceIds.map(() => '?').join(',')})
          and server_seq > ? order by server_seq limit ?`,
      ...workspaceIds,
      cursor,
      limit,
    ),
  );

  push(
    'space',
    await dbAll<Record<string, unknown>>(
      db,
      `select * from spaces where (${spaceClause}) and server_seq > ?
        order by server_seq limit ?`,
      ...spaceParams,
      cursor,
      limit,
    ),
  );

  push(
    'list',
    await dbAll<Record<string, unknown>>(
      db,
      `select l.* from lists l join spaces s on s.id = l.space_id
        where (${childClause}) and l.server_seq > ?
        order by l.server_seq limit ?`,
      ...spaceParams,
      cursor,
      limit,
    ),
  );

  push(
    'card',
    await dbAll<Record<string, unknown>>(
      db,
      `select c.* from cards c join spaces s on s.id = c.space_id
        where (${childClause}) and c.server_seq > ?
        order by c.server_seq limit ?`,
      ...spaceParams,
      cursor,
      limit,
    ),
  );

  push(
    'note',
    await dbAll<Record<string, unknown>>(
      db,
      `select n.* from notes n join spaces s on s.id = n.space_id
        where (${childClause}) and n.server_seq > ?
        order by n.server_seq limit ?`,
      ...spaceParams,
      cursor,
      limit,
    ),
  );

  push(
    'label',
    await dbAll<Record<string, unknown>>(
      db,
      `select * from labels
        where workspace_id in (${workspaceIds.map(() => '?').join(',')})
          and owner_id = ? and server_seq > ?
        order by server_seq limit ?`,
      ...workspaceIds,
      userId,
      cursor,
      limit,
    ),
  );

  let hidden: string[] = [];
  if (limited.length > 0) {
    const rows = await dbAll<{ id: string }>(
      db,
      `select id from spaces
        where workspace_id in (${limited.map(() => '?').join(',')})
        ${allowedSpaces.length ? `and id not in (${allowedSpaces.map(() => '?').join(',')})` : ''}`,
      ...limited,
      ...allowedSpaces,
    );
    hidden = rows.map((row) => row.id);
  }

  const exhausted = changes.length < limit;
  return {
    cursor: exhausted ? Math.max(maxSeq, cursor) : maxSeq,
    changes,
    me,
    hidden,
  };
}

export interface PushRecord {
  entity: EntityKind;
  id: string;
  ok: boolean;
  reason?: 'no-access' | 'viewer' | 'missing-id' | 'older' | 'unknown-entity' | 'error';
  message?: string;
}

export interface PushResult {
  cursor: number;
  applied: number;
  rejected: number;
  details: PushRecord[];
}

interface QueuedOp {
  detailIndex: number;
  kind: EntityKind;
  id: string;
  values: unknown[];
  seqIndex: number;
  claimMembership?: { workspaceId: string; userId: string; now: number };
}

function normalize(column: string, value: unknown): unknown {
  if (value === undefined || value === null) return null;
  if (column === 'label_ids') return JSON.stringify(value);
  if (typeof value === 'boolean') return value ? 1 : 0;
  return value;
}

async function loadExisting(
  db: D1Database,
  kind: EntityKind,
  ids: string[],
): Promise<Map<string, { updated_at: number; rev: string }>> {
  const map = new Map<string, { updated_at: number; rev: string }>();
  const unique = [...new Set(ids)];
  for (let i = 0; i < unique.length; i += 50) {
    const chunk = unique.slice(i, i + 50);
    const rows = await dbAll<{ id: string; updated_at: number; rev: string }>(
      db,
      `select id, updated_at, rev from ${TABLES[kind]}
        where id in (${chunk.map(() => '?').join(',')})`,
      ...chunk,
    );
    for (const row of rows) map.set(row.id, { updated_at: row.updated_at, rev: row.rev });
  }
  return map;
}

export async function pushChanges(
  db: D1Database,
  userId: string,
  incoming: Change[],
): Promise<PushResult> {
  const ordered = [...incoming].sort(
    (a, b) => ORDER.indexOf(a.entity) - ORDER.indexOf(b.entity),
  );
  const details: PushRecord[] = [];
  const ops: QueuedOp[] = [];

  // Carga única de permisos, espacios y filas existentes.
  const membershipRows = await dbAll<{
    workspace_id: string;
    role: Role;
    restricted: number;
  }>(db, 'select workspace_id, role, restricted from memberships where user_id = ?', userId);
  const memberships = new Map<string, Membership>();
  for (const row of membershipRows) {
    memberships.set(row.workspace_id, { role: row.role, restricted: row.restricted });
  }

  const allowedSpaceRows = await dbAll<{ space_id: string }>(
    db,
    'select space_id from space_members where user_id = ?',
    userId,
  );
  const allowedSpaces = new Set(allowedSpaceRows.map((row) => row.space_id));

  const idsByKind: Record<EntityKind, string[]> = {
    workspace: [],
    space: [],
    list: [],
    card: [],
    note: [],
    label: [],
  };
  for (const change of ordered) {
    const id = String(change.data?.id ?? '');
    if (id && TABLES[change.entity]) idsByKind[change.entity]!.push(id);
  }

  const existingByKind: Record<EntityKind, Map<string, { updated_at: number; rev: string }>> = {
    workspace: await loadExisting(db, 'workspace', idsByKind.workspace),
    space: await loadExisting(db, 'space', idsByKind.space),
    list: await loadExisting(db, 'list', idsByKind.list),
    card: await loadExisting(db, 'card', idsByKind.card),
    note: await loadExisting(db, 'note', idsByKind.note),
    label: await loadExisting(db, 'label', idsByKind.label),
  };

  // Dueños actuales de las mesas que vienen en el lote.
  const workspaceOwners = new Map<string, string>();
  const wsIds = [...new Set(idsByKind.workspace)];
  for (let i = 0; i < wsIds.length; i += 50) {
    const chunk = wsIds.slice(i, i + 50);
    const rows = await dbAll<{ id: string; owner_id: string }>(
      db,
      `select id, owner_id from workspaces where id in (${chunk.map(() => '?').join(',')})`,
      ...chunk,
    );
    for (const row of rows) workspaceOwners.set(row.id, row.owner_id);
  }

  // Mesa de cada espacio (existentes y los que se creen en este mismo lote).
  const spaceWorkspace = new Map<string, string>();
  const spaceIds = new Set<string>();
  for (const change of ordered) {
    const data = change.data ?? {};
    if (change.entity === 'space' && data.id) spaceIds.add(String(data.id));
    if (data.space_id) spaceIds.add(String(data.space_id));
  }
  const spaceArray = [...spaceIds];
  for (let i = 0; i < spaceArray.length; i += 50) {
    const chunk = spaceArray.slice(i, i + 50);
    const rows = await dbAll<{ id: string; workspace_id: string }>(
      db,
      `select id, workspace_id from spaces where id in (${chunk.map(() => '?').join(',')})`,
      ...chunk,
    );
    for (const row of rows) spaceWorkspace.set(row.id, row.workspace_id);
  }

  const workspaceOf = (change: Change): string | null => {
    const data = change.data ?? {};
    if (change.entity === 'workspace') return String(data.id ?? '') || null;
    if (change.entity === 'space') return String(data.workspace_id ?? '') || null;
    if (change.entity === 'label') return String(data.workspace_id ?? '') || null;
    const spaceId = String(data.space_id ?? '');
    return spaceId ? spaceWorkspace.get(spaceId) ?? null : null;
  };

  const spaceAllowed = (spaceId: string): boolean => {
    const workspaceId = spaceWorkspace.get(spaceId);
    if (!workspaceId) return false;
    const access = memberships.get(workspaceId);
    if (!access) return false;
    if (access.role !== 'member' || access.restricted === 0) return true;
    return allowedSpaces.has(spaceId);
  };

  for (const change of ordered) {
    const data = change.data ?? {};
    const id = String(data.id ?? '');
    const entity = change.entity;
    const table = TABLES[entity];
    const columns = COLUMNS[entity];

    const reject = (
      reason: PushRecord['reason'],
      message?: string,
    ): void => {
      details.push({
        entity,
        id,
        ok: false,
        reason,
        ...(message ? { message: message.slice(0, 200) } : {}),
      });
    };

    if (!table || !columns) {
      reject('unknown-entity');
      continue;
    }
    if (!id) {
      reject('missing-id');
      continue;
    }

    const workspaceId = workspaceOf(change);
    let membership = workspaceId ? memberships.get(workspaceId) : undefined;

    // Mesa nueva creada desde un cliente: se registra y queda de dueño.
    if (!membership && entity === 'workspace' && !workspaceOwners.has(id)) {
      const now = Date.now();
      const detailIndex = details.length;
      details.push({ entity, id, ok: false });
      const seqIndex = ops.length;

      const claimData: Record<string, unknown> = {
        ...data,
        id,
        name: String(data.name ?? 'Mesa'),
        owner_id: userId,
        position: Number(data.position ?? now),
        created_at: Number(data.created_at ?? now),
        updated_at: Number(data.updated_at ?? now),
        rev: String(data.rev ?? crypto.randomUUID()),
        color: data.color ?? null,
        logo: data.logo ?? null,
        deleted_at: data.deleted_at ?? null,
      };
      const values = columns.map((column) => normalize(column, claimData[column]));

      ops.push({
        detailIndex,
        kind: entity,
        id,
        values,
        seqIndex,
        claimMembership: { workspaceId: id, userId, now },
      });
      workspaceOwners.set(id, userId);
      memberships.set(id, { role: 'owner', restricted: 0 });
      continue;
    }

    if (!membership) {
      reject('no-access');
      continue;
    }

    const spaceId = String(data.space_id ?? '');
    if (spaceId && !spaceAllowed(spaceId)) {
      reject('no-access');
      continue;
    }

    if (entity === 'label') data.owner_id = userId;
    if (entity === 'workspace') {
      data.owner_id = workspaceOwners.get(id) ?? userId;
    }

    const existing = existingByKind[entity].get(id);
    const incomingUpdated = Number(data.updated_at ?? 0);
    const incomingRev = String(data.rev ?? '');
    if (existing) {
      const wins =
        incomingUpdated > existing.updated_at ||
        (incomingUpdated === existing.updated_at && incomingRev > existing.rev);
      if (!wins) {
        reject('older');
        continue;
      }
    }

    const detailIndex = details.length;
    details.push({ entity, id, ok: false });
    const seqIndex = ops.length;
    ops.push({
      detailIndex,
      kind: entity,
      id,
      values: columns.map((column) => normalize(column, data[column])),
      seqIndex,
    });

    // Reflejar el cambio aceptado en los mapas para el resto del lote.
    existingByKind[entity].set(id, { updated_at: incomingUpdated, rev: incomingRev });
    if (entity === 'space' && workspaceId) spaceWorkspace.set(id, workspaceId);
    if (entity === 'workspace') workspaceOwners.set(id, String(data.owner_id));
  }

  const startSeq = await nextSeqBlock(db, ops.length);
  let applied = 0;

  const statementsFor = (op: QueuedOp, seq: number): D1PreparedStatement[] => {
    const table = TABLES[op.kind];
    const columns = COLUMNS[op.kind];
    const stmts: D1PreparedStatement[] = [];

    stmts.push(
      db
        .prepare(
          `insert into ${table} (${columns.join(', ')}, server_seq)
           values (${columns.map(() => '?').join(', ')}, ?)
           on conflict(id) do update set
             ${columns.map((column) => `${column} = excluded.${column}`).join(', ')},
             server_seq = excluded.server_seq`,
        )
        .bind(...op.values, seq),
    );

    if (op.claimMembership) {
      stmts.push(
        db
          .prepare(
            `insert or ignore into memberships (workspace_id, user_id, role, created_at)
             values (?, ?, 'owner', ?)`,
          )
          .bind(op.claimMembership.workspaceId, op.claimMembership.userId, op.claimMembership.now),
      );
    }

    return stmts;
  };

  // Se ejecuta en lotes pequeños; si un lote falla, se aísla la fila mala.
  const CHUNK = 40;
  for (let i = 0; i < ops.length; i += CHUNK) {
    const chunk = ops.slice(i, i + CHUNK);
    const pairs = chunk.map((op) => ({ op, stmts: statementsFor(op, startSeq + op.seqIndex) }));
    const flat = pairs.flatMap((pair) => pair.stmts);

    try {
      await db.batch(flat);
      for (const pair of pairs) {
        details[pair.op.detailIndex]!.ok = true;
        applied += 1;
      }
    } catch {
      // Un fallo aislado (por ejemplo una relación inexistente) no tumba el lote.
      for (const pair of pairs) {
        try {
          await db.batch(pair.stmts);
          details[pair.op.detailIndex]!.ok = true;
          applied += 1;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          const record = details[pair.op.detailIndex]!;
          record.ok = false;
          record.reason = 'error';
          record.message = message.slice(0, 200);
          console.error('[push] rechazada', pair.op.kind, pair.op.id, message);
        }
      }
    }
  }

  const rejected = details.length - applied;
  return {
    cursor: await currentSeq(db),
    applied,
    rejected,
    details,
  };
}
