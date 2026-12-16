/**
 * Acceso a datos. Toda la lógica de escritura pasa por aquí para que
 * `updatedAt`, `rev`, `position` y los tombstones se mantengan consistentes.
 */

import { db } from './db';
import {
  cardTitle,
  noteTitle,
  type Card,
  type Label,
  type ListKind,
  type Note,
  type Space,
  type TabList,
  type Workspace,
} from './types';
import { newId } from '@/lib/ids';
import { nameKey, uniqueName } from '@/lib/names';
import { urlKey } from '@/lib/url';

/** Las posiciones se espacian para poder insertar en medio sin renumerar. */
export const POSITION_STEP = 1000;

const DEFAULT_SPACE_NAME = 'Personal';

/** Campos base de una entidad nueva. */
export function base() {
  const now = Date.now();
  return { id: newId(), createdAt: now, updatedAt: now, rev: newId(), deletedAt: null, dirty: true };
}

/** Marca de escritura para una entidad existente. */
export function touch(): { updatedAt: number; rev: string; dirty: boolean } {
  return { updatedAt: Date.now(), rev: newId(), dirty: true };
}

function maxPosition(rows: ReadonlyArray<{ position: number }>): number {
  return rows.reduce((max, r) => Math.max(max, r.position), 0);
}

/** Posición para una lista nueva: entra arriba, no al final. */
function topPosition(rows: ReadonlyArray<{ position: number }>): number {
  if (rows.length === 0) return POSITION_STEP;
  return rows.reduce((min, row) => Math.min(min, row.position), rows[0]!.position) - POSITION_STEP;
}

function alive<T extends { deletedAt: number | null; position: number }>(rows: T[]): T[] {
  return rows.filter((r) => r.deletedAt === null).sort((a, b) => a.position - b.position);
}

// ---------------------------------------------------------------------------
// Mesas de trabajo
// ---------------------------------------------------------------------------

/** Devuelve la mesa de trabajo por defecto, creándola la primera vez. */
export async function ensureDefaultWorkspace(): Promise<Workspace> {
  const all = alive(await db.workspaces.toArray());
  const existing = all[0];
  if (existing) return existing;

  const workspace: Workspace = {
    ...base(),
    name: 'Mi mesa de trabajo',
    color: null,
    logo: null,
    position: POSITION_STEP,
  };
  await db.workspaces.add(workspace);
  return workspace;
}

export async function listWorkspaces(): Promise<Workspace[]> {
  return alive(await db.workspaces.toArray());
}

/**
 * Pasa las mesas locales a esta conexión.
 *
 * La caché local es de este navegador, no de una sesión concreta: al volver a
 * conectar con el mismo servidor, las mesas de una conexión anterior deben
 * seguir sirviendo en vez de quedar huérfanas.
 *
 * No se marca nada como pendiente: si el servidor ya las tiene, no hay nada que
 * subir; y si no las tiene, la reconciliación lo detecta sola.
 */
export async function adoptWorkspaces(connectionId: string): Promise<number> {
  const rows = alive(await db.workspaces.toArray()).filter(
    (row) => row.connectionId !== connectionId,
  );

  for (const row of rows) await db.workspaces.update(row.id, { connectionId });
  return rows.length;
}

export async function createWorkspace(name: string): Promise<Workspace> {
  const all = alive(await db.workspaces.toArray());
  const used = new Set(all.map((workspace) => nameKey(workspace.name)));
  const workspace: Workspace = {
    ...base(),
    name: uniqueName(name.trim() || 'Mesa de trabajo', used),
    color: null,
    logo: null,
    position: maxPosition(all) + POSITION_STEP,
  };
  await db.workspaces.add(workspace);
  return workspace;
}

/**
 * Guarda una mesa que ya existe en el servidor, con su mismo id.
 * No se marca `dirty`: no hay nada que subir, viene de allí.
 */
export async function createWorkspaceFromServer(
  id: string,
  name: string,
  connectionId: string,
): Promise<Workspace> {
  const all = alive(await db.workspaces.toArray());
  const workspace: Workspace = {
    ...base(),
    id,
    connectionId,
    name,
    color: null,
    logo: null,
    position: maxPosition(all) + POSITION_STEP,
    dirty: false,
  };
  await db.workspaces.put(workspace);
  return workspace;
}

/** Elimina las mesas que solo existen en este navegador. Devuelve cuántas. */
export async function deleteLocalWorkspaces(): Promise<number> {
  const local = alive(await db.workspaces.toArray()).filter((row) => !row.connectionId);
  let removed = 0;

  for (const workspace of local) {
    // `deleteWorkspace` protege la última; si es la única, se salta.
    if (await deleteWorkspace(workspace.id)) removed += 1;
  }

  return removed;
}

export async function updateWorkspace(
  id: string,
  changes: { name?: string; color?: string | null; logo?: string | null },
): Promise<void> {
  const patch: Partial<Workspace> = { ...touch() };
  const name = changes.name?.trim();
  if (name) patch.name = name;
  if (changes.color !== undefined) patch.color = changes.color;
  if (changes.logo !== undefined) patch.logo = changes.logo;
  await db.workspaces.update(id, patch);
}

/** Borra la mesa con sus espacios. Nunca deja cero mesas. */
export async function deleteWorkspace(id: string): Promise<boolean> {
  const all = alive(await db.workspaces.toArray());
  if (all.length <= 1) return false;

  const now = touch();
  await db.transaction(
    'rw',
    [db.workspaces, db.spaces, db.lists, db.cards, db.notes, db.labels],
    async () => {
      const spaces = (await db.spaces.where('workspaceId').equals(id).toArray()).filter(
        (space) => space.deletedAt === null,
      );

      for (const space of spaces) {
        const cards = await db.cards.where('spaceId').equals(space.id).toArray();
        for (const card of cards) {
          if (card.deletedAt === null) await db.cards.update(card.id, { deletedAt: now.updatedAt, ...touch() });
        }
        const notes = await db.notes.where('spaceId').equals(space.id).toArray();
        for (const note of notes) {
          if (note.deletedAt === null) await db.notes.update(note.id, { deletedAt: now.updatedAt, ...touch() });
        }
        const lists = await db.lists.where('spaceId').equals(space.id).toArray();
        for (const list of lists) {
          if (list.deletedAt === null) await db.lists.update(list.id, { deletedAt: now.updatedAt, ...touch() });
        }
        await db.spaces.update(space.id, { deletedAt: now.updatedAt, ...touch() });
      }

      // Las etiquetas son de la mesa: se borran una vez, no por espacio.
      const labels = await db.labels.where('workspaceId').equals(id).toArray();
      for (const label of labels) {
        if (label.deletedAt === null) await db.labels.update(label.id, { deletedAt: now.updatedAt, ...touch() });
      }

      await db.workspaces.update(id, { deletedAt: now.updatedAt, ...now });
    },
  );

  return true;
}

// ---------------------------------------------------------------------------
// Espacios
// ---------------------------------------------------------------------------

/** Devuelve un espacio de la mesa por defecto, creándolo la primera vez. */
export async function ensureDefaultSpace(workspaceId?: string): Promise<Space> {
  const workspace = workspaceId ?? (await ensureDefaultWorkspace()).id;

  const existing = alive(await db.spaces.toArray()).find(
    (space) => space.workspaceId === workspace,
  );
  if (existing) return existing;

  return createSpace(DEFAULT_SPACE_NAME, workspace);
}

export async function listSpaces(workspaceId?: string): Promise<Space[]> {
  const all = alive(await db.spaces.toArray());
  return workspaceId ? all.filter((space) => space.workspaceId === workspaceId) : all;
}

export async function createSpace(name: string, workspaceId?: string): Promise<Space> {
  const workspace = workspaceId ?? (await ensureDefaultWorkspace()).id;
  const all = alive(await db.spaces.toArray()).filter((space) => space.workspaceId === workspace);
  const used = new Set(all.map((space) => nameKey(space.name)));
  const space: Space = {
    ...base(),
    workspaceId: workspace,
    name: uniqueName(name.trim() || 'Espacio', used),
    kind: 'personal',
    ownerId: null,
    serverUrl: null,
    serverSpaceId: null,
    position: maxPosition(all) + POSITION_STEP,
  };
  await db.spaces.add(space);
  return space;
}

export async function renameSpace(id: string, name: string): Promise<void> {
  const trimmed = name.trim();
  if (!trimmed) return;
  await db.spaces.update(id, { name: trimmed, ...touch() });
}

/** Cambia nombre y/o color del espacio en una sola escritura. */
export async function updateSpace(
  id: string,
  changes: { name?: string; color?: string | null },
): Promise<void> {
  const patch: Partial<Space> = { ...touch() };
  const name = changes.name?.trim();
  if (name) patch.name = name;
  if (changes.color !== undefined) patch.color = changes.color;
  await db.spaces.update(id, patch);
}

// ---------------------------------------------------------------------------
// Colecciones y sesiones
// ---------------------------------------------------------------------------

export async function createList(
  spaceId: string,
  name: string,
  kind: ListKind = 'collection',
  color: string | null = null,
): Promise<TabList> {
  const siblings = await db.lists.where('spaceId').equals(spaceId).toArray();
  const used = new Set(alive(siblings).filter((l) => l.kind === kind).map((l) => nameKey(l.name)));
  const list: TabList = {
    ...base(),
    spaceId,
    kind,
    name: uniqueName(name.trim() || 'Sin título', used),
    icon: null,
    color,
    position: topPosition(alive(siblings)),
  };
  await db.lists.add(list);
  return list;
}

export async function listLists(spaceId: string, kind: ListKind = 'collection'): Promise<TabList[]> {
  const rows = await db.lists.where('[spaceId+kind]').equals([spaceId, kind]).toArray();
  return alive(rows);
}

export async function renameList(id: string, name: string): Promise<void> {
  const trimmed = name.trim();
  if (!trimmed) return;
  await db.lists.update(id, { name: trimmed, ...touch() });
}

/** Borra la colección y sus tarjetas (tombstones en cascada). */
export async function deleteList(id: string): Promise<void> {
  const now = touch();
  await db.transaction('rw', db.lists, db.cards, db.notes, async () => {
    const cards = await db.cards.where('listId').equals(id).toArray();
    for (const card of cards) {
      if (card.deletedAt === null) {
        await db.cards.update(card.id, { deletedAt: now.updatedAt, ...touch() });
      }
    }
    const notes = await db.notes.where('listId').equals(id).toArray();
    for (const note of notes) {
      if (note.deletedAt === null) {
        await db.notes.update(note.id, { deletedAt: now.updatedAt, ...touch() });
      }
    }
    await db.lists.update(id, { deletedAt: now.updatedAt, ...now });
  });
}

// ---------------------------------------------------------------------------
// Orden, color y fusión de listas
// ---------------------------------------------------------------------------

/** Color de la colección (null = sin color). */
export async function setListColor(id: string, color: string | null): Promise<void> {
  await db.lists.update(id, { color, ...touch() });
}

/**
 * Mueve una lista antes o después de otra, dentro del mismo espacio y tipo.
 * Renumera posiciones del grupo afectado, sin huecos.
 */
export async function moveList(
  sourceId: string,
  targetId: string,
  position: 'before' | 'after',
): Promise<void> {
  if (sourceId === targetId) return;

  await db.transaction('rw', db.lists, async () => {
    const source = await db.lists.get(sourceId);
    const target = await db.lists.get(targetId);
    if (!source || !target) return;
    if (source.spaceId !== target.spaceId || source.kind !== target.kind) return;

    const rows = (await db.lists.where('spaceId').equals(source.spaceId).toArray())
      .filter((list) => list.deletedAt === null && list.kind === target.kind && list.id !== sourceId)
      .sort((a, b) => a.position - b.position);

    const index = rows.findIndex((list) => list.id === targetId);
    if (index === -1) return;

    rows.splice(position === 'before' ? index : index + 1, 0, source);

    let next = POSITION_STEP;
    for (const row of rows) {
      if (row.position !== next) await db.lists.update(row.id, { position: next, ...touch() });
      next += POSITION_STEP;
    }
  });
}

/**
 * Mueve una colección a otro espacio, arrastrando sus pestañas.
 * Se usa en el diálogo "Mover" de la selección de colecciones.
 */
export async function moveListToSpace(listId: string, spaceId: string): Promise<void> {
  const list = await db.lists.get(listId);
  if (!list || list.spaceId === spaceId) return;

  const siblings = alive(await db.lists.where('spaceId').equals(spaceId).toArray());

  await db.transaction('rw', db.lists, db.cards, db.notes, async () => {
    await db.lists.update(listId, {
      spaceId,
      position: maxPosition(siblings) + POSITION_STEP,
      ...touch(),
    });

    const cards = await db.cards.where('listId').equals(listId).toArray();
    for (const card of cards) {
      if (card.deletedAt === null) await db.cards.update(card.id, { spaceId, ...touch() });
    }

    const notes = await db.notes.where('listId').equals(listId).toArray();
    for (const note of notes) {
      if (note.deletedAt === null) await db.notes.update(note.id, { spaceId, ...touch() });
    }
  });
}

/**
 * Fusiona dos colecciones: las pestañas de `sourceId` pasan a `targetId`
 * (saltando URLs repetidas) y la de origen queda borrada. Devuelve cuántas se
 * movieron.
 */export async function mergeLists(sourceId: string, targetId: string): Promise<number> {
  if (sourceId === targetId) return 0;

  return db.transaction('rw', db.lists, db.cards, db.notes, async () => {
    const source = await db.lists.get(sourceId);
    const target = await db.lists.get(targetId);
    if (!source || !target || source.spaceId !== target.spaceId) return 0;

    const targetCards = (await db.cards.where('listId').equals(targetId).toArray()).filter(
      (card) => card.deletedAt === null,
    );
    const seen = new Set(targetCards.map((card) => urlKey(card.url)));
    let position = maxPosition(targetCards);
    let moved = 0;

    const sourceCards = (await db.cards.where('listId').equals(sourceId).toArray()).filter(
      (card) => card.deletedAt === null,
    );

    for (const card of sourceCards) {
      const key = urlKey(card.url);
      const now = touch();

      if (seen.has(key)) {
        // Repetida: se marca borrada para no dejarla huérfana ni duplicar.
        await db.cards.update(card.id, { deletedAt: now.updatedAt, ...now });
        continue;
      }

      seen.add(key);
      position += POSITION_STEP;
      await db.cards.update(card.id, { listId: targetId, position, ...now });
      moved += 1;
    }

    // Las notas viajan con la colección: no hay duplicado posible que saltar.
    const targetNotes = (await db.notes.where('listId').equals(targetId).toArray()).filter(
      (note) => note.deletedAt === null,
    );
    let notePosition = maxPosition(targetNotes);
    const sourceNotes = (await db.notes.where('listId').equals(sourceId).toArray()).filter(
      (note) => note.deletedAt === null,
    );
    for (const note of sourceNotes) {
      notePosition += POSITION_STEP;
      await db.notes.update(note.id, { listId: targetId, position: notePosition, ...touch() });
    }

    const gone = touch();
    await db.lists.update(sourceId, { deletedAt: gone.updatedAt, ...gone });
    return moved;
  });
}

// ---------------------------------------------------------------------------
// Etiquetas
// ---------------------------------------------------------------------------

/**
 * Etiquetas del usuario en ese espacio. `meId` es el id de la cuenta en el
 * servidor (null si aún no está conectado). Las de otras personas no se listan.
 */
/**
 * Etiquetas del espacio que hay en este navegador.
 *
 * No se filtra por dueño: el servidor solo envía las del usuario (ADR-020), y
 * lo que se crea aquí es suyo. Filtrar otra vez en el cliente hacía que una
 * etiqueta con `ownerId` inesperado desapareciera de la vista.
 */
export async function listLabels(workspaceId: string, meId: string | null = null): Promise<Label[]> {
  void meId;
  const rows = await db.labels.where('workspaceId').equals(workspaceId).toArray();
  return alive(rows);
}

/** Una etiqueta es mía si no tiene dueño local o si el dueño soy yo. */
function isMine(label: Label, meId: string | null): boolean {
  const owner = label.ownerId ?? null;
  return owner === null || owner === meId;
}

/** Devuelve la etiqueta con ese nombre, creándola si no existe. */
export async function ensureLabel(
  workspaceId: string,
  name: string,
  meId: string | null = null,
): Promise<Label | null> {
  const trimmed = name.trim();
  if (!trimmed) return null;

  const rows = alive(await db.labels.where('workspaceId').equals(workspaceId).toArray()).filter(
    (label) => isMine(label, meId),
  );
  const existing = rows.find((label) => nameKey(label.name) === nameKey(trimmed));
  if (existing) return existing;

  const label: Label = {
    ...base(),
    workspaceId,
    ownerId: meId,
    name: trimmed,
    color: null,
    position: maxPosition(rows) + POSITION_STEP,
  };
  await db.labels.add(label);
  return label;
}

/** Fija las etiquetas de una tarjeta a partir de nombres (crea las que falten). */
export async function setCardLabelsByNames(
  workspaceId: string,
  cardId: string,
  names: string[],
  meId: string | null = null,
): Promise<void> {
  const ids: string[] = [];
  for (const name of names) {
    const label = await ensureLabel(workspaceId, name, meId);
    if (label) ids.push(label.id);
  }
  await db.cards.update(cardId, { labelIds: ids, ...touch() });
}


// ---------------------------------------------------------------------------
// Etiquetas: edición y borrado
// ---------------------------------------------------------------------------

export async function renameLabel(id: string, name: string): Promise<void> {
  const trimmed = name.trim();
  if (!trimmed) return;
  await db.labels.update(id, { name: trimmed, ...touch() });
}

export async function setLabelColor(id: string, color: string | null): Promise<void> {
  await db.labels.update(id, { color, ...touch() });
}

/** Borra la etiqueta y la quita de todas las tarjetas. */
export async function deleteLabel(id: string): Promise<void> {
  const now = touch();
  await db.transaction('rw', db.labels, db.cards, async () => {
    const cards = await db.cards.toArray();
    for (const card of cards) {
      if (card.deletedAt !== null || !card.labelIds.includes(id)) continue;
      await db.cards.update(card.id, {
        labelIds: card.labelIds.filter((labelId) => labelId !== id),
        ...touch(),
      });
    }
    await db.labels.update(id, { deletedAt: now.updatedAt, ...now });
  });
}

/** Mueve un espacio antes o después de otro, dentro de su mesa. */
export async function moveSpace(
  sourceId: string,
  targetId: string,
  position: 'before' | 'after',
): Promise<void> {
  if (sourceId === targetId) return;

  await db.transaction('rw', db.spaces, async () => {
    const source = await db.spaces.get(sourceId);
    const target = await db.spaces.get(targetId);
    if (!source || !target || source.workspaceId !== target.workspaceId) return;

    const rows = alive(await db.spaces.where('workspaceId').equals(source.workspaceId).toArray())
      .filter((row) => row.id !== sourceId)
      .sort((a, b) => a.position - b.position);

    const index = rows.findIndex((row) => row.id === targetId);
    if (index === -1) return;

    rows.splice(position === 'before' ? index : index + 1, 0, source);

    let next = POSITION_STEP;
    for (const row of rows) {
      if (row.position !== next) await db.spaces.update(row.id, { position: next, ...touch() });
      next += POSITION_STEP;
    }
  });
}

/** Ordena los espacios alfabéticamente. */
export async function sortSpacesByName(): Promise<void> {
  const rows = alive(await db.spaces.toArray()).sort((a, b) =>
    a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }),
  );
  await db.transaction('rw', db.spaces, async () => {
    let position = POSITION_STEP;
    for (const row of rows) {
      if (row.position !== position) await db.spaces.update(row.id, { position, ...touch() });
      position += POSITION_STEP;
    }
  });
}

/** Borra un espacio con sus listas, tarjetas y etiquetas. Nunca deja cero. */
export async function deleteSpace(id: string): Promise<boolean> {
  const spaces = alive(await db.spaces.toArray());
  if (spaces.length <= 1) return false;

  const now = touch();
  await db.transaction('rw', db.spaces, db.lists, db.cards, db.notes, db.labels, async () => {
    const cards = await db.cards.where('spaceId').equals(id).toArray();
    for (const card of cards) {
      if (card.deletedAt === null) await db.cards.update(card.id, { deletedAt: now.updatedAt, ...touch() });
    }

    const notes = await db.notes.where('spaceId').equals(id).toArray();
    for (const note of notes) {
      if (note.deletedAt === null) await db.notes.update(note.id, { deletedAt: now.updatedAt, ...touch() });
    }

    const lists = await db.lists.where('spaceId').equals(id).toArray();
    for (const list of lists) {
      if (list.deletedAt === null) await db.lists.update(list.id, { deletedAt: now.updatedAt, ...touch() });
    }

    // Las etiquetas no se tocan: son de la mesa, no del espacio.
    await db.spaces.update(id, { deletedAt: now.updatedAt, ...now });
  });

  return true;
}

// ---------------------------------------------------------------------------
// Sesiones (fotos de una ventana)
// ---------------------------------------------------------------------------

/**
 * Guarda la ventana actual como sesión: una lista `kind: 'session'` con las
 * pestañas en el mismo orden en que estaban. Las URLs repetidas se conservan.
 */
export async function createSession(
  spaceId: string,
  name: string,
  inputs: ReadonlyArray<CardInput>,
): Promise<{ list: TabList; added: number }> {
  const list = await createList(spaceId, name, 'session');
  const { added } = await addCards(list.id, inputs, { allowDuplicates: true });
  return { list, added };
}

export async function listSessions(spaceId: string): Promise<TabList[]> {
  return listLists(spaceId, 'session');
}

/** URLs de una sesión, en orden, listas para `browser.windows.create`. */
export async function sessionUrls(listId: string): Promise<string[]> {
  const rows = await listCards(listId);
  return rows.map((card) => card.url);
}

// ---------------------------------------------------------------------------
// Tarjetas
// ---------------------------------------------------------------------------

export interface CardInput {
  url: string;
  title?: string;
  favIconUrl?: string | null;
  /** Nota inicial (Markdown), para importaciones. */
  note?: string | null;
  /** Etiquetas ya resueltas a id, para importaciones. */
  labelIds?: string[];
}

export interface AddCardsOptions {
  /**
   * Las sesiones son fotos de una ventana: dos pestañas con la misma URL son
   * dos pestañas reales y deben conservarse. Las colecciones sí deduplican.
   */
  allowDuplicates?: boolean;
}

/** Agrega tarjetas saltando duplicados exactos dentro de la misma colección. */
export async function addCards(
  listId: string,
  inputs: ReadonlyArray<CardInput>,
  options: AddCardsOptions = {},
): Promise<{ added: number; skipped: number }> {
  const list = await db.lists.get(listId);
  if (!list) return { added: 0, skipped: 0 };

  const existing = await db.cards.where('listId').equals(listId).toArray();
  const seen = new Set(
    options.allowDuplicates
      ? []
      : existing.filter((c) => c.deletedAt === null).map((c) => urlKey(c.url)),
  );

  const rows: Card[] = [];
  let position = maxPosition(alive(existing));
  let skipped = 0;

  for (const input of inputs) {
    const key = urlKey(input.url);
    if (seen.has(key)) {
      skipped += 1;
      continue;
    }
    if (!options.allowDuplicates) seen.add(key);
    position += POSITION_STEP;
    rows.push({
      ...base(),
      spaceId: list.spaceId,
      listId,
      url: input.url,
      title: input.title?.trim() || input.url,
      customTitle: null,
      favIconUrl: input.favIconUrl ?? null,
      note: input.note ?? null,
      labelIds: input.labelIds ?? [],
      position,
    });
  }

  if (rows.length > 0) await db.cards.bulkAdd(rows);
  return { added: rows.length, skipped };
}

export async function listCards(listId: string): Promise<Card[]> {
  const rows = await db.cards.where('listId').equals(listId).toArray();
  return alive(rows);
}

export async function deleteCard(id: string): Promise<void> {
  const now = touch();
  await db.cards.update(id, { deletedAt: now.updatedAt, ...now });
}

export async function updateCard(
  id: string,
  changes: Partial<Pick<Card, 'url' | 'favIconUrl' | 'customTitle' | 'note' | 'labelIds'>>,
): Promise<void> {
  await db.cards.update(id, { ...changes, ...touch() });
}

/**
 * Mueve una tarjeta a otra lista, o la reordena dentro de la misma.
 * `targetIndex` es la posición entre las tarjetas vivas del destino.
 */
export async function moveCard(
  cardId: string,
  targetListId: string,
  targetIndex: number,
): Promise<void> {
  await db.transaction('rw', db.cards, db.lists, async () => {
    const card = await db.cards.get(cardId);
    const list = await db.lists.get(targetListId);
    if (!card || !list || card.deletedAt !== null) return;

    const siblings = (await db.cards.where('listId').equals(targetListId).toArray())
      .filter((row) => row.deletedAt === null && row.id !== cardId)
      .sort((a, b) => a.position - b.position);

    const index = Math.max(0, Math.min(targetIndex, siblings.length));
    siblings.splice(index, 0, card);

    let position = POSITION_STEP;
    for (const row of siblings) {
      const changes: Partial<Card> = {};
      if (row.position !== position) changes.position = position;
      if (row.id === cardId) {
        changes.listId = targetListId;
        changes.spaceId = list.spaceId;
      }

      if (Object.keys(changes).length > 0) {
        await db.cards.update(row.id, { ...changes, ...touch() });
      }
      position += POSITION_STEP;
    }
  });
}

/** Cantidad de tarjetas vivas por colección, para los contadores del sidebar. */
export async function countCardsByList(spaceId: string): Promise<Record<string, number>> {
  const rows = await db.cards.where('spaceId').equals(spaceId).toArray();
  const counts: Record<string, number> = {};
  for (const row of rows) {
    if (row.deletedAt !== null) continue;
    counts[row.listId] = (counts[row.listId] ?? 0) + 1;
  }
  return counts;
}

/**
 * Tarjetas vivas de un espacio, agrupadas por lista y en orden.
 * Una sola consulta: el tablero entero se alimenta de aquí.
 */
export async function cardsByList(spaceId: string): Promise<Record<string, Card[]>> {
  const rows = await db.cards.where('spaceId').equals(spaceId).toArray();
  const grouped: Record<string, Card[]> = {};

  for (const card of rows) {
    if (card.deletedAt !== null) continue;
    (grouped[card.listId] ??= []).push(card);
  }

  for (const list of Object.values(grouped)) list.sort((a, b) => a.position - b.position);
  return grouped;
}

/** Reordena una lista alfabéticamente por el título visible. */
export async function sortListByTitle(listId: string): Promise<void> {
  const rows = (await db.cards.where('listId').equals(listId).toArray()).filter(
    (card) => card.deletedAt === null,
  );

  const sorted = [...rows].sort((a, b) =>
    cardTitle(a).localeCompare(cardTitle(b), 'es', { sensitivity: 'base' }),
  );

  await db.transaction('rw', db.cards, async () => {
    let position = POSITION_STEP;
    for (const card of sorted) {
      await db.cards.update(card.id, { position, ...touch() });
      position += POSITION_STEP;
    }
  });
}

/** Espacios vivos de una mesa (base para las vistas que cruzan espacios). */
async function aliveSpaceIds(workspaceId: string): Promise<string[]> {
  const rows = await db.spaces.where('workspaceId').equals(workspaceId).toArray();
  return rows.filter((space) => space.deletedAt === null).map((space) => space.id);
}

/** Colecciones y sesiones vivas de todos los espacios de una mesa. */
export async function listWorkspaceLists(workspaceId: string): Promise<TabList[]> {
  const spaceIds = await aliveSpaceIds(workspaceId);
  if (spaceIds.length === 0) return [];
  const rows = await db.lists.where('spaceId').anyOf(spaceIds).toArray();
  return rows.filter((list) => list.deletedAt === null);
}

/** Todas las pestañas vivas de una mesa, sin importar el espacio. */
export async function listWorkspaceCards(workspaceId: string): Promise<Card[]> {
  const spaceIds = await aliveSpaceIds(workspaceId);
  if (spaceIds.length === 0) return [];
  const rows = await db.cards.where('spaceId').anyOf(spaceIds).toArray();
  return rows.filter((card) => card.deletedAt === null);
}

function matchesCard(card: Card, tokens: string[]): boolean {
  const haystack = `${card.customTitle ?? ''} ${card.title} ${card.url} ${card.note ?? ''}`.toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

function matchesNote(note: Note, tokens: string[]): boolean {
  const haystack = `${noteTitle(note)} ${note.body}`.toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

/** Busca pestañas en todos los espacios vivos de la mesa. */
export async function searchCardsInWorkspace(workspaceId: string, query: string): Promise<Card[]> {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const tokens = q.split(/\s+/);
  const spaceIds = await aliveSpaceIds(workspaceId);
  if (spaceIds.length === 0) return [];
  const rows = await db.cards.where('spaceId').anyOf(spaceIds).toArray();

  return rows
    .filter((card) => card.deletedAt === null && matchesCard(card, tokens))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 200);
}

/** Busca notas en todos los espacios vivos de la mesa. */
export async function searchNotesInWorkspace(workspaceId: string, query: string): Promise<Note[]> {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const tokens = q.split(/\s+/);
  const spaceIds = await aliveSpaceIds(workspaceId);
  if (spaceIds.length === 0) return [];
  const rows = await db.notes.where('spaceId').anyOf(spaceIds).toArray();

  return rows
    .filter((note) => note.deletedAt === null && matchesNote(note, tokens))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 200);
}

/** Búsqueda simple en título, URL y nota. Sin índice full-text todavía. */
export async function searchCards(spaceId: string, query: string): Promise<Card[]> {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const rows = await db.cards.where('spaceId').equals(spaceId).toArray();

  return rows
    .filter((c) => c.deletedAt === null)
    .filter((c) => {
      const haystack = `${c.customTitle ?? ''} ${c.title} ${c.url} ${c.note ?? ''}`.toLowerCase();
      return q.split(/\s+/).every((token) => haystack.includes(token));
    })
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 200);
}

// ---------------------------------------------------------------------------
// Notas
// ---------------------------------------------------------------------------

export interface NoteInput {
  title?: string;
  body?: string;
}

/** Crea una nota al final de la colección. */
export async function createNote(listId: string, input: NoteInput = {}): Promise<Note | null> {
  const list = await db.lists.get(listId);
  if (!list) return null;

  const siblings = alive(await db.notes.where('listId').equals(listId).toArray());
  const note: Note = {
    ...base(),
    spaceId: list.spaceId,
    listId,
    title: input.title?.trim() || '',
    body: input.body ?? '',
    position: maxPosition(siblings) + POSITION_STEP,
  };

  await db.notes.add(note);
  return note;
}

export async function listNotes(listId: string): Promise<Note[]> {
  const rows = await db.notes.where('listId').equals(listId).toArray();
  return alive(rows);
}

export async function updateNote(
  id: string,
  changes: Partial<Pick<Note, 'title' | 'body'>>,
): Promise<void> {
  await db.notes.update(id, { ...changes, ...touch() });
}

export async function deleteNote(id: string): Promise<void> {
  const now = touch();
  await db.notes.update(id, { deletedAt: now.updatedAt, ...now });
}

/** Notas vivas de un espacio, agrupadas por colección y en orden. */
export async function notesByList(spaceId: string): Promise<Record<string, Note[]>> {
  const rows = await db.notes.where('spaceId').equals(spaceId).toArray();
  const grouped: Record<string, Note[]> = {};

  for (const note of rows) {
    if (note.deletedAt !== null) continue;
    (grouped[note.listId] ??= []).push(note);
  }

  for (const list of Object.values(grouped)) list.sort((a, b) => a.position - b.position);
  return grouped;
}

/** Cantidad de notas vivas por colección, para los contadores. */
export async function countNotesByList(spaceId: string): Promise<Record<string, number>> {
  const rows = await db.notes.where('spaceId').equals(spaceId).toArray();
  const counts: Record<string, number> = {};
  for (const row of rows) {
    if (row.deletedAt !== null) continue;
    counts[row.listId] = (counts[row.listId] ?? 0) + 1;
  }
  return counts;
}

/** Busca en el título y el cuerpo de las notas. */
export async function searchNotes(spaceId: string, query: string): Promise<Note[]> {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const rows = await db.notes.where('spaceId').equals(spaceId).toArray();

  return rows
    .filter((note) => note.deletedAt === null)
    .filter((note) => {
      const haystack = `${noteTitle(note)} ${note.body}`.toLowerCase();
      return q.split(/\s+/).every((token) => haystack.includes(token));
    })
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 200);
}
