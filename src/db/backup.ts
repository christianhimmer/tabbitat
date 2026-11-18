/**
 * Respaldo: exportación e importación en JSON.
 *
 * El formato es **abierto y legible**: las etiquetas se guardan por nombre, no
 * por id, y los ids locales no viajan. Así un respaldo sirve entre equipos,
 * sobrevive a un borrado de la base y se puede leer a mano (ADR-008).
 *
 * La importación es **aditiva** (merge), nunca destructiva: no borra nada.
 */

import { db } from './db';
import { base, ensureDefaultWorkspace, POSITION_STEP, touch } from './repo';
import type { Card, Label, ListKind, Space, SpaceKind, TabList } from './types';
import { isRecord, numberOr, parseJson, stringList, stringOr, stringOrNull } from '@/lib/json';
import { nameKey, uniqueName } from '@/lib/names';
import { isSavableUrl, urlKey } from '@/lib/url';

export const EXPORT_FORMAT = 'tabbitat.export';
export const EXPORT_VERSION = 1;

export interface ExportLabel {
  name: string;
  color: string | null;
}

export interface ExportCard {
  url: string;
  title: string;
  customTitle: string | null;
  favIconUrl: string | null;
  note: string | null;
  /** Nombres de etiqueta, no ids. */
  labels: string[];
  position: number;
}

export interface ExportList {
  name: string;
  kind: ListKind;
  icon: string | null;
  color: string | null;
  position: number;
  cards: ExportCard[];
}

export interface ExportSpace {
  name: string;
  kind: SpaceKind;
  labels: ExportLabel[];
  lists: ExportList[];
}

export interface ExportFile {
  format: string;
  version: number;
  generator: string;
  exportedAt: number;
  spaces: ExportSpace[];
}

export interface ImportResult {
  spacesCreated: number;
  listsCreated: number;
  listsMerged: number;
  cardsAdded: number;
  cardsSkipped: number;
  labelsCreated: number;
}

function emptyResult(): ImportResult {
  return {
    spacesCreated: 0,
    listsCreated: 0,
    listsMerged: 0,
    cardsAdded: 0,
    cardsSkipped: 0,
    labelsCreated: 0,
  };
}

// ---------------------------------------------------------------------------
// Exportar
// ---------------------------------------------------------------------------

function isAlive(row: { deletedAt: number | null }): boolean {
  return row.deletedAt === null;
}

function byPosition<T extends { position: number }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => a.position - b.position);
}

function maxPosition(rows: ReadonlyArray<{ position: number }>): number {
  return rows.reduce((max, r) => Math.max(max, r.position), 0);
}

/** Arma el objeto de respaldo con todo lo vivo de la base. */
export async function buildExport(): Promise<ExportFile> {
  const [spaces, lists, cards, labels] = await Promise.all([
    db.spaces.toArray(),
    db.lists.toArray(),
    db.cards.toArray(),
    db.labels.toArray(),
  ]);

  const labelName = new Map<string, string>();
  for (const label of labels) {
    if (isAlive(label)) labelName.set(label.id, label.name);
  }

  // Las etiquetas son de la mesa: se escriben una sola vez, en su primer
  // espacio, para no repetirlas en cada uno.
  const firstSpaceOfWorkspace = new Map<string, string>();
  for (const space of byPosition(spaces.filter(isAlive))) {
    if (!firstSpaceOfWorkspace.has(space.workspaceId)) {
      firstSpaceOfWorkspace.set(space.workspaceId, space.id);
    }
  }

  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    generator: 'Tabbitat',
    exportedAt: Date.now(),
    spaces: byPosition(spaces.filter(isAlive)).map((space) => ({
      name: space.name,
      kind: space.kind,
      labels:
        firstSpaceOfWorkspace.get(space.workspaceId) === space.id
          ? byPosition(labels.filter((l) => l.workspaceId === space.workspaceId && isAlive(l))).map(
              (l) => ({ name: l.name, color: l.color }),
            )
          : [],
      lists: byPosition(lists.filter((l) => l.spaceId === space.id && isAlive(l))).map((list) => ({
        name: list.name,
        kind: list.kind,
        icon: list.icon,
        color: list.color,
        position: list.position,
        cards: byPosition(cards.filter((c) => c.listId === list.id && isAlive(c))).map((c) => ({
          url: c.url,
          title: c.title,
          customTitle: c.customTitle,
          favIconUrl: c.favIconUrl,
          note: c.note,
          labels: c.labelIds
            .map((id) => labelName.get(id))
            .filter((name): name is string => typeof name === 'string'),
          position: c.position,
        })),
      })),
    })),
  };
}

export async function exportToJson(): Promise<string> {
  return JSON.stringify(await buildExport(), null, 2);
}

/** `tabbitat-2026-10-31.json` */
export function exportFileName(date = new Date()): string {
  const iso = date.toISOString().slice(0, 10);
  return `tabbitat-${iso}.json`;
}

// ---------------------------------------------------------------------------
// Importar
// ---------------------------------------------------------------------------

/**
 * Lee y valida un respaldo. Lanza `Error` con mensaje en español cuando el
 * archivo no es de Tabbitat; las entradas sueltas inválidas se descartan.
 */
export function parseExport(text: string): ExportFile {
  const data = parseJson(text);

  if (!isRecord(data)) throw new Error('El archivo no tiene el formato esperado.');
  if (data.format !== EXPORT_FORMAT) {
    throw new Error('Este archivo no parece un respaldo de Tabbitat.');
  }

  const version = numberOr(data.version, 0);
  if (version < 1 || version > EXPORT_VERSION) {
    throw new Error(`Respaldo en versión ${version}, no soportada por esta versión de Tabbitat.`);
  }

  if (!Array.isArray(data.spaces)) throw new Error('El respaldo no contiene espacios.');

  const spaces: ExportSpace[] = [];
  for (const rawSpace of data.spaces) {
    if (!isRecord(rawSpace)) continue;

    const lists: ExportList[] = [];
    for (const rawList of Array.isArray(rawSpace.lists) ? rawSpace.lists : []) {
      if (!isRecord(rawList)) continue;

      const cards: ExportCard[] = [];
      for (const rawCard of Array.isArray(rawList.cards) ? rawList.cards : []) {
        if (!isRecord(rawCard)) continue;
        const url = stringOr(rawCard.url, '').trim();
        if (!isSavableUrl(url)) continue;
        cards.push({
          url,
          title: stringOr(rawCard.title, url),
          customTitle: stringOrNull(rawCard.customTitle),
          favIconUrl: stringOrNull(rawCard.favIconUrl),
          note: stringOrNull(rawCard.note),
          labels: stringList(rawCard.labels),
          position: numberOr(rawCard.position, (cards.length + 1) * POSITION_STEP),
        });
      }

      lists.push({
        name: stringOr(rawList.name, 'Sin título'),
        kind: rawList.kind === 'session' ? 'session' : 'collection',
        icon: stringOrNull(rawList.icon),
        color: stringOrNull(rawList.color),
        position: numberOr(rawList.position, (lists.length + 1) * POSITION_STEP),
        cards,
      });
    }

    const labels: ExportLabel[] = [];
    for (const rawLabel of Array.isArray(rawSpace.labels) ? rawSpace.labels : []) {
      if (!isRecord(rawLabel)) continue;
      const name = stringOr(rawLabel.name, '').trim();
      if (!name) continue;
      labels.push({ name, color: stringOrNull(rawLabel.color) });
    }

    spaces.push({
      name: stringOr(rawSpace.name, 'Importado'),
      kind: rawSpace.kind === 'shared' ? 'shared' : 'personal',
      labels,
      lists,
    });
  }

  if (spaces.length === 0) throw new Error('El respaldo no contiene espacios válidos.');

  return {
    format: EXPORT_FORMAT,
    version,
    generator: stringOr(data.generator, 'Tabbitat'),
    exportedAt: numberOr(data.exportedAt, Date.now()),
    spaces,
  };
}

function listKey(kind: ListKind, name: string): string {
  return `${kind}:${name.trim().toLowerCase()}`;
}

/**
 * Fusiona el contenido de un espacio de respaldo dentro de un espacio local.
 *
 * - Listas: se reutiliza la que tenga el mismo nombre y tipo; si no, se crea.
 * - Tarjetas: se saltan las URLs que ya estén en la lista destino. En sesiones
 *   se conservan las repetidas del propio archivo (una ventana puede tener dos
 *   pestañas iguales).
 * - Etiquetas: se crean por nombre si faltan.
 */
async function mergeSpace(spaceId: string, source: ExportSpace, result: ImportResult): Promise<void> {
  // Las etiquetas se crean en la mesa del espacio, no en el espacio.
  const space = await db.spaces.get(spaceId);
  const workspaceId = space?.workspaceId ?? '';
  const existingLabels = (await db.labels.where('workspaceId').equals(workspaceId).toArray()).filter(
    isAlive,
  );
  const labelId = new Map<string, string>();
  for (const label of existingLabels) labelId.set(label.name.trim().toLowerCase(), label.id);
  let nextLabelPosition = maxPosition(existingLabels) + POSITION_STEP;

  const existingLists = (await db.lists.where('spaceId').equals(spaceId).toArray()).filter(isAlive);
  const listByIdentity = new Map<string, TabList>();
  const namesByKind = new Map<ListKind, Set<string>>();
  for (const list of existingLists) {
    listByIdentity.set(listKey(list.kind, list.name), list);
    const names = namesByKind.get(list.kind) ?? new Set<string>();
    names.add(nameKey(list.name));
    namesByKind.set(list.kind, names);
  }
  let nextListPosition = maxPosition(existingLists) + POSITION_STEP;

  for (const label of source.labels) {
    const labelKey = label.name.trim().toLowerCase();
    if (labelId.has(labelKey)) continue;
    const row: Label = {
      ...base(),
      workspaceId,
      ownerId: null,
      name: label.name.trim(),
      color: label.color,
      position: nextLabelPosition,
    };
    nextLabelPosition += POSITION_STEP;
    await db.labels.add(row);
    labelId.set(labelKey, row.id);
    result.labelsCreated += 1;
  }

  for (const importList of source.lists) {
    const identity = listKey(importList.kind, importList.name);
    let target = listByIdentity.get(identity);

    if (!target) {
      const taken = namesByKind.get(importList.kind) ?? new Set<string>();
      const name = uniqueName(importList.name.trim() || 'Sin título', taken);
      taken.add(nameKey(name));
      namesByKind.set(importList.kind, taken);

      target = {
        ...base(),
        spaceId,
        kind: importList.kind,
        name,
        icon: importList.icon,
        color: importList.color,
        position: nextListPosition,
      };
      nextListPosition += POSITION_STEP;
      await db.lists.add(target);
      listByIdentity.set(listKey(importList.kind, name), target);
      result.listsCreated += 1;
    } else {
      result.listsMerged += 1;
    }

    const listId = target.id;
    const keepDuplicates = target.kind === 'session';
    const existingCards = (await db.cards.where('listId').equals(listId).toArray()).filter(isAlive);
    const seen = new Set(existingCards.map((card) => urlKey(card.url)));
    let position = maxPosition(existingCards);

    const rows: Card[] = [];
    for (const importCard of importList.cards) {
      const cardKey = urlKey(importCard.url);
      if (seen.has(cardKey)) {
        result.cardsSkipped += 1;
        continue;
      }
      if (!keepDuplicates) seen.add(cardKey);

      position += POSITION_STEP;
      rows.push({
        ...base(),
        spaceId,
        listId,
        url: importCard.url,
        title: importCard.title.trim() || importCard.url,
        customTitle: importCard.customTitle?.trim() || null,
        favIconUrl: importCard.favIconUrl,
        note: importCard.note,
        labelIds: importCard.labels
          .map((name) => labelId.get(name.trim().toLowerCase()))
          .filter((id): id is string => typeof id === 'string'),
        position,
      });
    }

    if (rows.length > 0) await db.cards.bulkAdd(rows);
    result.cardsAdded += rows.length;
  }
}

async function isEmptySpace(spaceId: string): Promise<boolean> {
  const lists = await db.lists.where('spaceId').equals(spaceId).count();
  const cards = await db.cards.where('spaceId').equals(spaceId).count();
  return lists === 0 && cards === 0;
}

/**
 * Encuentra o crea el espacio local que corresponde a un espacio del respaldo.
 *
 * Adopción (ADR-010): si el usuario solo tiene el espacio "Personal" recién
 * creado y **vacío**, se reutiliza y se renombra, en vez de dejar un espacio
 * fantasma al lado de los importados. Con datos dentro nunca se toca. Solo se
 * aplica al importar un export de Toby: un respaldo propio se fusiona por nombre.
 */
async function resolveSpace(
  source: ExportSpace,
  result: ImportResult,
  adoptEmptySpace: boolean,
  workspaceId: string,
): Promise<Space> {
  const spaces = (await db.spaces.toArray()).filter(isAlive);
  const wanted = source.name.trim();

  const named = spaces.find((space) => space.name.trim().toLowerCase() === wanted.toLowerCase());
  if (named) return named;

  const only = spaces[0];
  if (
    adoptEmptySpace &&
    spaces.length === 1 &&
    only &&
    only.name === 'Personal' &&
    (await isEmptySpace(only.id))
  ) {
    const renamed = wanted || only.name;
    await db.spaces.update(only.id, { name: renamed, ...touch() });
    return { ...only, name: renamed };
  }

  const space: Space = {
    ...base(),
    workspaceId,
    name: wanted || 'Importado',
    kind: source.kind,
    ownerId: null,
    serverUrl: null,
    serverSpaceId: null,
    position: maxPosition(spaces) + POSITION_STEP,
  };
  await db.spaces.add(space);
  result.spacesCreated += 1;
  return space;
}

/** Fusiona un respaldo dentro de **un** espacio concreto. */
export async function importExport(spaceId: string, file: ExportFile): Promise<ImportResult> {
  const result = emptyResult();

  const space = await db.spaces.get(spaceId);
  if (!space) throw new Error('El espacio de destino no existe.');

  await db.transaction('rw', db.spaces, db.lists, db.cards, db.labels, async () => {
    for (const source of file.spaces) await mergeSpace(spaceId, source, result);
  });

  return result;
}

export interface ImportFileOptions {
  /**
   * Reutiliza el espacio "Personal" vacío renombrándolo, en vez de crear uno
   * nuevo al lado. Lo usa el importador de Toby (ADR-010).
   */
  adoptEmptySpace?: boolean;
  /** Mesa de trabajo donde caen los espacios importados. */
  workspaceId?: string;
}

/**
 * Restaura un respaldo completo respetando sus espacios: cada uno se fusiona
 * con el espacio local del mismo nombre, o se crea si no existe.
 */
export async function importFile(file: ExportFile, options: ImportFileOptions = {}): Promise<ImportResult> {
  const result = emptyResult();
  const workspaceId = options.workspaceId ?? (await ensureDefaultWorkspace()).id;

  await db.transaction('rw', db.spaces, db.lists, db.cards, db.labels, async () => {
    for (const source of file.spaces) {
      const target = await resolveSpace(source, result, options.adoptEmptySpace === true, workspaceId);
      await mergeSpace(target.id, source, result);
    }
  });

  return result;
}
