/**
 * Conexiones a servidores de sincronización.
 *
 * El token es un secreto: vive en IndexedDB (`meta`), nunca en el código ni en
 * la bóveda. Se puede desconectar y borrar en cualquier momento.
 */

import { db } from '@/db/db';

export interface Connection {
  id: string;
  /** URL sin barra final, tal como la escribió el usuario. */
  serverUrl: string;
  /** Nombre que reporta el servidor (`/server`). */
  serverName: string;
  token: string;
  userId: string;
  email: string;
  isAdmin: boolean;
  /** Cursor de sincronización. */
  cursor: number;
  lastSyncAt: number | null;
  createdAt: number;
}

const KEY = 'sync.connections';

export async function loadConnections(): Promise<Connection[]> {
  const row = await db.meta.get(KEY);
  if (!row || !Array.isArray(row.value)) return [];

  return (row.value as unknown[]).flatMap((item) => {
    if (typeof item !== 'object' || item === null) return [];
    const raw = item as Record<string, unknown>;
    if (typeof raw.id !== 'string' || typeof raw.serverUrl !== 'string') return [];
    if (typeof raw.token !== 'string' || typeof raw.userId !== 'string') return [];

    return [
      {
        id: raw.id,
        serverUrl: raw.serverUrl,
        serverName: typeof raw.serverName === 'string' ? raw.serverName : raw.serverUrl,
        token: raw.token,
        userId: raw.userId,
        email: typeof raw.email === 'string' ? raw.email : '',
        isAdmin: raw.isAdmin === true,
        cursor: typeof raw.cursor === 'number' ? raw.cursor : 0,
        lastSyncAt: typeof raw.lastSyncAt === 'number' ? raw.lastSyncAt : null,
        createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : Date.now(),
      },
    ];
  });
}

export async function saveConnections(connections: Connection[]): Promise<void> {
  await db.meta.put({ key: KEY, value: connections });
}

export async function upsertConnection(connection: Connection): Promise<void> {
  const all = await loadConnections();
  const next = all.filter((item) => item.id !== connection.id);
  next.push(connection);
  await saveConnections(next);
}

export async function removeConnection(id: string): Promise<void> {
  const all = await loadConnections();
  await saveConnections(all.filter((item) => item.id !== id));
}
