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
import type { Card, Label, Space, TabList, Workspace } from '@/db/types';
import { server, type ServerChange, type PushResult } from './client';
import {
  cardToServer,
  changeToLocal,
  labelToServer,
  listToServer,
  spaceToServer,
  workspaceToServer,
} from './map';
import type { Connection } from './connections';

export interface SyncOutcome {
  pushed: number;
  rejected: number;
  pulled: number;
  cursor: number;
}

interface PushedRow {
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
  const labels = (await db.labels.toArray()).filter((row) => spaceIds.has(row.spaceId));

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
      pushed.push({ table, id: row.id, rev: row.rev });
    }
  };

  // Orden padre → hijo, que es el que espera el servidor.
  add('workspaces', myWorkspaces, workspaceToServer, 'workspace');
  add('spaces', spaces, spaceToServer, 'space');
  add('lists', lists, listToServer, 'list');
  add('cards', cards, cardToServer, 'card');
  add('labels', labels, labelToServer, 'label');

  return { changes, pushed };
}

/** Marca como sincronizadas solo las filas cuya `rev` no cambió mientras tanto. */
export async function markPushed(pushed: PushedRow[]): Promise<void> {
  await db.transaction(
    'rw',
    db.workspaces,
    db.spaces,
    db.lists,
    db.cards,
    db.labels,
    async () => {
      for (const item of pushed) {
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
    db.workspaces,
    db.spaces,
    db.lists,
    db.cards,
    db.labels,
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

/** Sincroniza una conexión completa: sube lo pendiente y baja lo nuevo. */
export async function syncConnection(connection: Connection): Promise<SyncOutcome> {
  let pushed = 0;
  let rejected = 0;

  const { changes, pushed: rows } = await collectLocal(connection.id);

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
    if (result.applied > 0) await markPushed(chunkRows);
  }

  let cursor = connection.cursor;
  let pulled = 0;

  // Varias páginas, con tope por si el servidor devolviera siempre lo mismo.
  for (let page = 0; page < 20; page += 1) {
    const result = await server.pull(connection.serverUrl, connection.token, cursor);
    if (result.changes.length === 0) {
      cursor = result.cursor;
      break;
    }

    pulled += await applyRemote(connection.id, result.changes);

    if (result.cursor <= cursor) break;
    cursor = result.cursor;
  }

  return { pushed, rejected, pulled, cursor };
}

/** ¿Hay algo pendiente de subir en esta conexión? */
export async function hasPendingChanges(connectionId: string): Promise<boolean> {
  const { changes } = await collectLocal(connectionId);
  return changes.length > 0;
}

export type { Connection };
