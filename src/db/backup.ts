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
import { base, POSITION_STEP } from './repo';
import type { Card, Label, ListKind, SpaceKind, TabList } from './types';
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
  listsCreated: number;
  listsMerged: number;
  cardsAdded: number;
  cardsSkipped: number;
  labelsCreated: number;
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

  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    generator: 'Tabbitat',
    exportedAt: Date.now(),
    spaces: byPosition(spaces.filter(isAlive)).map((space) => ({
      name: space.name,
      kind: space.kind,
      labels: byPosition(labels.filter((l) => l.spaceId === space.id && isAlive(l))).map((l) => ({
        name: l.name,
        color: l.color,
      })),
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringOr(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is string => typeof v === 'string' && v.trim() !== '');
}

/**
 * Lee y valida un respaldo. Lanza `Error` con mensaje en español cuando el
 * archivo no es de Tabbitat; las entradas sueltas inválidas se descartan.
 */
export function parseExport(text: string): ExportFile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('El archivo no es un JSON válido.');
  }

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
 * Fusiona un respaldo dentro de un espacio existente.
 *
 * - Listas: se reutiliza la que tenga el mismo nombre y tipo; si no, se crea.
 * - Tarjetas: se saltan las URLs que ya estén en la lista destino. En sesiones
 *   se conservan las repetidas del propio archivo (una ventana puede tener dos
 *   pestañas iguales).
 * - Etiquetas: se crean por nombre si faltan.
 */
export async function importExport(spaceId: string, file: ExportFile): Promise<ImportResult> {
  const result: ImportResult = {
    listsCreated: 0,
    listsMerged: 0,
    cardsAdded: 0,
    cardsSkipped: 0,
    labelsCreated: 0,
  };

  const space = await db.spaces.get(spaceId);
  if (!space) throw new Error('El espacio de destino no existe.');

  await db.transaction('rw', db.lists, db.cards, db.labels, async () => {
    const existingLabels = (await db.labels.where('spaceId').equals(spaceId).toArray()).filter(isAlive);
    const labelId = new Map<string, string>();
    for (const label of existingLabels) labelId.set(label.name.trim().toLowerCase(), label.id);
    let nextLabelPosition = maxPosition(existingLabels) + POSITION_STEP;

    const existingLists = (await db.lists.where('spaceId').equals(spaceId).toArray()).filter(isAlive);
    const listByIdentity = new Map<string, TabList>();
    for (const list of existingLists) listByIdentity.set(listKey(list.kind, list.name), list);
    let nextListPosition = maxPosition(existingLists) + POSITION_STEP;

    for (const importSpace of file.spaces) {
      for (const label of importSpace.labels) {
        const labelKey = label.name.trim().toLowerCase();
        if (labelId.has(labelKey)) continue;
        const row: Label = {
          ...base(),
          spaceId,
          name: label.name.trim(),
          color: label.color,
          position: nextLabelPosition,
        };
        nextLabelPosition += POSITION_STEP;
        await db.labels.add(row);
        labelId.set(labelKey, row.id);
        result.labelsCreated += 1;
      }

      for (const importList of importSpace.lists) {
        const identity = listKey(importList.kind, importList.name);
        let target = listByIdentity.get(identity);

        if (!target) {
          target = {
            ...base(),
            spaceId,
            kind: importList.kind,
            name: importList.name.trim() || 'Sin título',
            icon: importList.icon,
            color: importList.color,
            position: nextListPosition,
          };
          nextListPosition += POSITION_STEP;
          await db.lists.add(target);
          listByIdentity.set(identity, target);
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
  });

  return result;
}
