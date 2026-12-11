/**
 * Motor de sincronización.
 *
 * Estrategia simple y explícita:
 *
 * 1. **push**: se suben las filas marcadas `dirty` de las mesas de esa conexión.
 * 2. **pull**: se bajan los cambios desde el cursor guardado, en páginas.
 * 3. Se guarda el cursor y se limpia `dirty` solo de lo que el servidor aceptó.
 *
 * Local gana si su `updatedAt` es mayor que el que llega (last-write-wins), así
 * una edición hecha mientras se sincronizaba no se pierde.
 */

import { db } from '@/db/db';
import type { Card, Label, Note, Space, TabList, Workspace } from '@/db/types';
import { server, type ServerChange, type PushResult, type ServerProfile } from './client';
import {
  cardToServer,
  changeToLocal,
  labelToServer,
  listToServer,
  noteToServer,
  spaceToServer,
  workspaceToServer,
} from './map';
import type { Connection } from './connections';

export interface SyncOutcome {
  pushed: number;
  rejected: number;
  pulled: number;
  cursor: number;
  /** Motivo del último rechazo, para poder explicarlo en la interfaz. */
  reason?: string;
  /** Texto del fallo cuando el motivo es `error` (datos incompletos). */
  rejectMessage?: string;
  /** Entidad de la fila que falló (para decir "1 tarjeta" y no "1 fila"). */
  rejectEntity?: string;
  /** Perfil del usuario según el servidor (sin la foto). */
  me?: ServerProfile;
}

interface PushedRow {
  entity: ServerChange['entity'];
  table: string;
  id: string;
  rev: string;
}

/** Filas locales con cambios pendientes dentro de una conexión. */
export async function collectLocal(connectionId: string): Promise<{
  changes: ServerChange[];
  pushed: PushedRow[];
}> {
  const myWorkspaces = (await db.workspaces.toArray()).filter(
    (row) => row.deletedAt === null && row.connectionId === connectionId,
  );
  const workspaceIds = new Set(myWorkspaces.map((row) => row.id));

  const spaces = (await db.spaces.toArray()).filter((row) => workspaceIds.has(row.workspaceId));
  const spaceIds = new Set(spaces.map((row) => row.id));

  const lists = (await db.lists.toArray()).filter((row) => spaceIds.has(row.spaceId));
  const cards = (await db.cards.toArray()).filter((row) => spaceIds.has(row.spaceId));
  const notes = (await db.notes.toArray()).filter((row) => spaceIds.has(row.spaceId));
  // Las etiquetas son de la mesa, no del espacio (ADR-060).
  const labels = (await db.labels.toArray()).filter((row) => workspaceIds.has(row.workspaceId));

  const changes: ServerChange[] = [];
  const pushed: PushedRow[] = [];

  const add = <T extends { id: string; rev: string; dirty?: boolean }>(
    table: string,
    rows: T[],
    toServer: (row: T) => Record<string, unknown>,
    entity: ServerChange['entity'],
  ) => {
    for (const row of rows) {
      if (row.dirty !== true) continue;
      changes.push({ entity, data: toServer(row) });
      pushed.push({ entity, table, id: row.id, rev: row.rev });
    }
  };

  // Orden padre → hijo, que es el que espera el servidor.
  add('workspaces', myWorkspaces, workspaceToServer, 'workspace');
  add('spaces', spaces, spaceToServer, 'space');
  add('lists', lists, listToServer, 'list');
  add('cards', cards, cardToServer, 'card');
  add('notes', notes, noteToServer, 'note');
  add('labels', labels, labelToServer, 'label');

  return { changes, pushed };
}

/**
 * Marca como sincronizadas las filas que el servidor aceptó, y solo esas.
 *
 * Antes se marcaba el lote entero cuando el servidor aceptaba alguna fila; si
 * una se rechazaba (por ejemplo una tarjeta cuyo permiso no cuadraba), perdía
 * el aviso de "pendiente" y no se volvía a intentar nunca. Con el detalle por
 * fila eso ya no pasa.
 */
export async function markPushed(pushed: PushedRow[], accepted?: Set<string>): Promise<void> {
  await db.transaction(
    'rw',
    [db.workspaces, db.spaces, db.lists, db.cards, db.notes, db.labels],
    async () => {
      for (const item of pushed) {
        if (accepted && !accepted.has(`${item.entity}:${item.id}`)) continue;

        const table = (db as unknown as Record<string, { get: (id: string) => Promise<unknown>; update: (id: string, changes: object) => Promise<unknown> }>)[
          item.table
        ];
        if (!table) continue;

        const current = (await table.get(item.id)) as { rev?: string } | undefined;
        if (!current || current.rev !== item.rev) continue;
        await table.update(item.id, { dirty: false });
      }
    },
  );
}

/** Aplica los cambios del servidor respetando el last-write-wins. */
export async function applyRemote(
  connectionId: string,
  changes: ServerChange[],
): Promise<number> {
  let applied = 0;

  await db.transaction(
    'rw',
    [db.workspaces, db.spaces, db.lists, db.cards, db.notes, db.labels],
    async () => {
      for (const change of changes) {
        const local = changeToLocal(change, connectionId);
        if (!local) continue;

        const row = local.row as unknown as {
          id: string;
          updatedAt: number;
          rev: string;
          deletedAt: number | null;
        };

        const table = (db as unknown as Record<string, {
          get: (id: string) => Promise<{ updatedAt?: number } | undefined>;
          put: (row: unknown) => Promise<unknown>;
        }>)[local.table];
        if (!table) continue;

        const existing = await table.get(row.id);
        if (existing && typeof existing.updatedAt === 'number' && existing.updatedAt > row.updatedAt) {
          continue; // lo local es más nuevo: se subirá en el próximo push
        }

        // Una mesa borrada en el servidor se respeta igual.
        await table.put(row);
        applied += 1;
      }
    },
  );

  return applied;
}

/** Tamaño de cada envío. Un POST con miles de filas se corta por el camino. */
const PUSH_CHUNK = 150;

/** Sube todo lo pendiente. Devuelve cuántas filas entraron y cuántas no. */
async function pushAll(connection: Connection): Promise<{
  pushed: number;
  rejected: number;
  reason?: string;
  rejectMessage?: string;
  rejectEntity?: string;
}> {
  const { changes, pushed: rows } = await collectLocal(connection.id);

  let pushed = 0;
  let rejected = 0;
  let reason: string | undefined;
  let rejectMessage: string | undefined;
  let rejectEntity: string | undefined;

  // Se envía por lotes: si uno falla, los anteriores ya quedaron guardados y
  // las filas de este lote siguen marcadas para el próximo intento.
  for (let index = 0; index < changes.length; index += PUSH_CHUNK) {
    const chunk = changes.slice(index, index + PUSH_CHUNK);
    const chunkRows = rows.slice(index, index + PUSH_CHUNK);

    const result: PushResult = await server.push(
      connection.serverUrl,
      connection.token,
      chunk,
    );

    pushed += result.applied;
    rejected += result.rejected;
    const failure = result.details?.find((item) => !item.ok);
    if (failure) {
      reason = failure.reason ?? reason;
      rejectMessage = failure.message ?? rejectMessage;
      rejectEntity = failure.entity ?? rejectEntity;
    }

    // `older` también cuenta como resuelto: el servidor ya tiene esa versión o
    // una más nueva y el pull traerá la suya. Si no se marcara, la fila se
    // reintentaría en cada vuelta para siempre.
    const accepted = result.details
      ? new Set(
          result.details
            .filter((item) => item.ok || item.reason === 'older')
            .map((item) => `${item.entity}:${item.id}`),
        )
      : undefined;

    if (result.applied > 0) await markPushed(chunkRows, accepted);
  }

  return { pushed, rejected, reason, rejectMessage, rejectEntity };
}

/**
 * Marca para subir las mesas que existen en este navegador pero no en el
 * servidor.
 *
 * Ocurre cuando el servidor se vació o se recreó sin la base de datos: el
 * cliente conserva sus mesas en la caché, no las considera pendientes (ya se
 * subieron en su día) y, como el servidor no las tiene, rechaza todo lo que
 * cuelga de ellas. Con esto la mesa se vuelve a crear y el resto entra.
 */
export async function reconcileWorkspaces(connection: Connection): Promise<number> {
  // Se piden también las borradas: una mesa eliminada en otro navegador no
  // debe volver a crearse aquí, solo desaparecer cuando llegue el cambio.
  const remote = await server.workspaces(connection.serverUrl, connection.token, true);
  const known = new Set(remote.workspaces.map((row) => row.id));

  const local = (await db.workspaces.toArray()).filter(
    (row) => row.connectionId === connection.id && row.deletedAt === null && !known.has(row.id),
  );

  for (const workspace of local) {
    await db.workspaces.update(workspace.id, { dirty: true });

    // Si el servidor no tiene la mesa, tampoco tiene nada de dentro: se marca
    // todo para subir, aunque aquí ya constara como sincronizado.
    const spaces = (await db.spaces.toArray()).filter((row) => row.workspaceId === workspace.id);
    for (const space of spaces) {
      await db.spaces.update(space.id, { dirty: true });

      const lists = (await db.lists.toArray()).filter((row) => row.spaceId === space.id);
      const cards = (await db.cards.toArray()).filter((row) => row.spaceId === space.id);
      const notes = (await db.notes.toArray()).filter((row) => row.spaceId === space.id);

      for (const row of lists) await db.lists.update(row.id, { dirty: true });
      for (const row of cards) await db.cards.update(row.id, { dirty: true });
      for (const row of notes) await db.notes.update(row.id, { dirty: true });
    }

    // Las etiquetas se marcan una vez por mesa, no por espacio.
    const labels = (await db.labels.toArray()).filter((row) => row.workspaceId === workspace.id);
    for (const row of labels) await db.labels.update(row.id, { dirty: true });
  }

  return local.length;
}

/** Sincroniza una conexión completa: sube lo pendiente y baja lo nuevo. */
export async function syncConnection(connection: Connection): Promise<SyncOutcome> {
  // Antes de subir nada: si el servidor no conoce alguna mesa de este
  // navegador, se marca para crearla (con todo lo que tiene dentro).
  const claimed = await reconcileWorkspaces(connection).catch(() => 0);

  const { pushed, rejected, reason, rejectMessage, rejectEntity } = await pushAll(connection);

  if (claimed > 0 && pushed === 0) {
    // La mesa no se pudo subir: no insistas con el resto en cada vuelta.
    return {
      pushed,
      rejected,
      pulled: 0,
      cursor: connection.cursor,
      reason,
      rejectMessage,
      rejectEntity,
    };
  }

  let cursor = connection.cursor;
  let pulled = 0;
  let me: ServerProfile | undefined;
  const hidden: string[] = [];

  // Varias páginas, con tope por si el servidor devolviera siempre lo mismo.
  for (let page = 0; page < 20; page += 1) {
    const result = await server.pull(connection.serverUrl, connection.token, cursor);
    me = result.me ?? me;
    if (result.hidden) hidden.push(...result.hidden);
    if (result.changes.length === 0) {
      cursor = result.cursor;
      break;
    }

    pulled += await applyRemote(connection.id, result.changes);

    if (result.cursor <= cursor) break;
    cursor = result.cursor;
  }

  // Si el servidor dice que ya no tiene acceso a un espacio, se borra aquí.
  if (hidden.length > 0) await purgeSpaces(hidden);

  return { pushed, rejected, pulled, cursor, reason, rejectMessage, rejectEntity, me };
}

/**
 * Borra de esta copia los espacios que el servidor ya no le da a esta persona.
 * Sin esto seguiría viendo lo que vio antes de quitarle el acceso.
 */
async function purgeSpaces(spaceIds: string[]): Promise<void> {
  await db.transaction('rw', [db.spaces, db.lists, db.cards, db.notes, db.labels], async () => {
    for (const spaceId of spaceIds) {
      await db.cards.where('spaceId').equals(spaceId).delete();
      await db.notes.where('spaceId').equals(spaceId).delete();
      await db.lists.where('spaceId').equals(spaceId).delete();
      // Las etiquetas no: son de la mesa y siguen sirviendo en otros espacios.
      await db.spaces.delete(spaceId);
    }
  });
}

/** ¿Hay algo pendiente de subir en esta conexión? */
export async function hasPendingChanges(connectionId: string): Promise<boolean> {
  const { changes } = await collectLocal(connectionId);
  return changes.length > 0;
}

export type { Connection };
