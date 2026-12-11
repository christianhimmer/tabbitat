/**
 * Traducción entre el modelo local (camelCase, IndexedDB) y el del servidor
 * (snake_case, SQLite). Todo en un solo sitio para que no se desincronicen.
 */

import type { Card, Label, Note, Space, TabList, Workspace } from '@/db/types';
import type { ServerChange } from './client';

type Row = Record<string, unknown>;

const str = (value: unknown, fallback = ''): string => (typeof value === 'string' ? value : fallback);
const strOrNull = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const num = (value: unknown, fallback = 0): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const numOrNull = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

// ---------------------------------------------------------------------------
// Local → servidor
// ---------------------------------------------------------------------------

export function workspaceToServer(row: Workspace): Row {
  return {
    id: row.id,
    name: row.name,
    color: row.color ?? null,
    logo: row.logo ?? null,
    position: row.position,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    rev: row.rev,
    deleted_at: row.deletedAt,
  };
}

export function spaceToServer(row: Space): Row {
  return {
    id: row.id,
    workspace_id: row.workspaceId,
    name: row.name,
    kind: row.kind,
    color: row.color ?? null,
    position: row.position,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    rev: row.rev,
    deleted_at: row.deletedAt,
  };
}

export function listToServer(row: TabList): Row {
  return {
    id: row.id,
    space_id: row.spaceId,
    kind: row.kind,
    name: row.name,
    icon: row.icon ?? null,
    color: row.color ?? null,
    position: row.position,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    rev: row.rev,
    deleted_at: row.deletedAt,
  };
}

export function cardToServer(row: Card): Row {
  return {
    id: row.id,
    space_id: row.spaceId,
    list_id: row.listId,
    url: row.url,
    title: row.title,
    custom_title: row.customTitle ?? null,
    favicon_url: row.favIconUrl ?? null,
    note: row.note ?? null,
    label_ids: row.labelIds,
    position: row.position,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    rev: row.rev,
    deleted_at: row.deletedAt,
  };
}

export function noteToServer(row: Note): Row {
  return {
    id: row.id,
    space_id: row.spaceId,
    list_id: row.listId,
    title: row.title,
    body: row.body,
    position: row.position,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    rev: row.rev,
    deleted_at: row.deletedAt,
  };
}

export function labelToServer(row: Label): Row {  return {
    id: row.id,
    workspace_id: row.workspaceId,
    name: row.name,
    color: row.color ?? null,
    position: row.position,
    created_at: row.createdAt,
    updated_at: row.updatedAt,
    rev: row.rev,
    deleted_at: row.deletedAt,
  };
}

// ---------------------------------------------------------------------------
// Servidor → local
// ---------------------------------------------------------------------------

function base(data: Row) {
  return {
    id: str(data.id),
    createdAt: num(data.created_at),
    updatedAt: num(data.updated_at),
    rev: str(data.rev),
    deletedAt: numOrNull(data.deleted_at),
    dirty: false,
  };
}

export function workspaceFromServer(data: Row, connectionId: string): Workspace {
  return {
    ...base(data),
    connectionId,
    name: str(data.name, 'Mesa de trabajo'),
    color: strOrNull(data.color),
    logo: strOrNull(data.logo),
    position: num(data.position),
  };
}

export function spaceFromServer(data: Row): Space {
  return {
    ...base(data),
    workspaceId: str(data.workspace_id),
    name: str(data.name, 'Espacio'),
    kind: data.kind === 'shared' ? 'shared' : 'personal',
    color: strOrNull(data.color),
    ownerId: null,
    serverUrl: null,
    serverSpaceId: null,
    position: num(data.position),
  };
}

export function listFromServer(data: Row): TabList {
  return {
    ...base(data),
    spaceId: str(data.space_id),
    kind: data.kind === 'session' ? 'session' : 'collection',
    name: str(data.name, 'Sin título'),
    icon: strOrNull(data.icon),
    color: strOrNull(data.color),
    position: num(data.position),
  };
}

export function cardFromServer(data: Row): Card {
  const labels = data.label_ids;

  return {
    ...base(data),
    spaceId: str(data.space_id),
    listId: str(data.list_id),
    url: str(data.url),
    title: str(data.title),
    customTitle: strOrNull(data.custom_title),
    favIconUrl: strOrNull(data.favicon_url),
    note: strOrNull(data.note),
    labelIds: Array.isArray(labels)
      ? labels.filter((id): id is string => typeof id === 'string')
      : typeof labels === 'string' && labels.startsWith('[')
        ? (JSON.parse(labels) as unknown[]).filter((id): id is string => typeof id === 'string')
        : [],
    position: num(data.position),
  };
}

export function noteFromServer(data: Row): Note {
  return {
    ...base(data),
    spaceId: str(data.space_id),
    listId: str(data.list_id),
    title: str(data.title),
    body: str(data.body),
    position: num(data.position),
  };
}

export function labelFromServer(data: Row): Label {  return {
    ...base(data),
    workspaceId: str(data.workspace_id, str(data.space_id)),
    ownerId: strOrNull(data.owner_id),
    name: str(data.name, 'Etiqueta'),
    color: strOrNull(data.color),
    position: num(data.position),
  };
}

/** Convierte un cambio del servidor a la entidad local, si la conocemos. */
export function changeToLocal(
  change: ServerChange,
  connectionId: string,
): { table: string; row: Workspace | Space | TabList | Card | Note | Label } | null {
  switch (change.entity) {
    case 'workspace':
      return { table: 'workspaces', row: workspaceFromServer(change.data, connectionId) };
    case 'space':
      return { table: 'spaces', row: spaceFromServer(change.data) };
    case 'list':
      return { table: 'lists', row: listFromServer(change.data) };
    case 'card':
      return { table: 'cards', row: cardFromServer(change.data) };
    case 'note':
      return { table: 'notes', row: noteFromServer(change.data) };
    case 'label':
      return { table: 'labels', row: labelFromServer(change.data) };
    default:
      return null;
  }
}
