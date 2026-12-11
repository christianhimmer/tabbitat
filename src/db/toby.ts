/**
 * Importación del export JSON de **Toby** (formato `version: 4`).
 *
 * Formato observado (31-oct-2026), verificado sobre un export real:
 *
 * ```json
 * {
 *   "version": 4,
 *   "groups": [
 *     { "name": "My Collections", "type": "personal",
 *       "lists": [
 *         { "title": "…", "labelIds": [],
 *           "cards": [
 *             { "title": "…", "url": "https://…", "favIconUrl": "https://…",
 *               "customTitle": "", "customDescription": "", "description": "" }
 *           ] } ] } ],
 *   "labels": {}
 * }
 * ```
 *
 * Traducción:
 *
 * | Toby                  | Tabbitat                                  |
 * |-----------------------|-------------------------------------------|
 * | `groups[]`            | `space` (uno por grupo)                   |
 * | `lists[].title`       | `list.name`, `kind: 'collection'`         |
 * | `cards[].url/title`   | `card.url` / `card.title`                 |
 * | `cards[].customTitle` | `card.customTitle` (solo si cambia)       |
 * | `cards[].customDescription` | `card.note` (lo escribió el usuario) |
 * | `cards[].description` | se descarta: es la meta de la página      |
 * | `cards[].url = /note.html` | `note` (título y cuerpo), no una tarjeta |
 *
 * Nada de esto toca la API de Toby: se trabaja sobre el archivo que el propio
 * usuario descarga. Ver ADR-011.
 */

import { EXPORT_FORMAT, EXPORT_VERSION, importFile, parseExport, type ExportFile, type ImportResult } from './backup';
import { POSITION_STEP } from './repo';
import { isRecord, numberOr, parseJson, stringOr } from '@/lib/json';
import { nameKey, uniqueName } from '@/lib/names';
import { isSavableUrl } from '@/lib/url';

/** Versiones del export de Toby que este importador entiende. */
export const TOBY_MIN_VERSION = 1;
export const TOBY_MAX_VERSION = 4;

export interface TobyCard {
  url: string;
  title: string;
  customTitle: string | null;
  note: string | null;
  favIconUrl: string | null;
}

export interface TobyNote {
  title: string;
  body: string;
}

export interface TobyList {
  title: string;
  cards: TobyCard[];
  notes: TobyNote[];
}

export interface TobyGroup {
  name: string;
  type: string;
  lists: TobyList[];
}

export interface ParsedToby {
  version: number;
  groups: TobyGroup[];
  /** Entradas sin URL web (notas de Toby y enlaces rotos). */
  skipped: number;
}

export interface TobyImportResult extends ImportResult {
  skipped: number;
}

function isTobyExport(value: unknown): value is { version: number; groups: unknown[] } {
  return isRecord(value) && typeof value.version === 'number' && Array.isArray(value.groups);
}

/** Toby guarda las notas como tarjetas con esta URL falsa. */
function isNoteUrl(url: string): boolean {
  return /(^|\/)note\.html$/i.test(url.trim());
}

/** Toby guarda las notas como HTML de `contenteditable`; aquí se vuelven texto. */
function htmlToText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(div|p|h[1-6]|blockquote)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<\/(ul|ol)>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function toNote(raw: Record<string, unknown>): TobyNote | null {
  const title = stringOr(raw.customTitle, '').trim() || stringOr(raw.title, '').trim();
  const body = htmlToText(
    stringOr(raw.customDescription, '').trim() || stringOr(raw.description, '').trim(),
  );
  if (!title && !body) return null;
  // El título de relleno de Toby no aporta nada.
  return { title: title === 'New note' ? '' : title, body };
}

function toCard(raw: Record<string, unknown>): TobyCard | null {
  const url = stringOr(raw.url, '').trim();
  if (!isSavableUrl(url)) return null;

  const title = stringOr(raw.title, '').trim() || url;
  const custom = stringOr(raw.customTitle, '').trim();
  const note = stringOr(raw.customDescription, '').trim();

  return {
    url,
    title,
    // Toby guarda `customTitle` aunque sea idéntico al título detectado.
    customTitle: custom && custom !== title ? custom : null,
    note: note || null,
    favIconUrl: stringOr(raw.favIconUrl, '').trim() || null,
  };
}

/** Lee y normaliza un export de Toby. Lanza `Error` si no lo es. */
export function parseTobyExport(text: string): ParsedToby {
  const data = parseJson(text);
  if (!isTobyExport(data)) throw new Error('Este archivo no parece un export de Toby.');

  const version = numberOr(data.version, 0);
  if (version < TOBY_MIN_VERSION || version > TOBY_MAX_VERSION) {
    throw new Error(
      `Export de Toby en versión ${version}; esta versión de Tabbitat entiende hasta la ${TOBY_MAX_VERSION}.`,
    );
  }

  const groups: TobyGroup[] = [];
  let skipped = 0;

  for (const rawGroup of data.groups) {
    if (!isRecord(rawGroup)) continue;

    const lists: TobyList[] = [];
    for (const rawList of Array.isArray(rawGroup.lists) ? rawGroup.lists : []) {
      if (!isRecord(rawList)) continue;

      const cards: TobyCard[] = [];
      const notes: TobyNote[] = [];
      for (const rawCard of Array.isArray(rawList.cards) ? rawList.cards : []) {
        if (!isRecord(rawCard)) continue;

        if (isNoteUrl(stringOr(rawCard.url, ''))) {
          const note = toNote(rawCard);
          if (note) notes.push(note);
          else skipped += 1;
          continue;
        }

        const card = toCard(rawCard);
        if (!card) {
          skipped += 1;
          continue;
        }
        cards.push(card);
      }

      // Las listas vacías se conservan: el usuario las creó a propósito.
      lists.push({ title: stringOr(rawList.title, '').trim() || 'Sin título', cards, notes });
    }

    groups.push({
      name: stringOr(rawGroup.name, '').trim() || 'Importado',
      type: stringOr(rawGroup.type, 'personal'),
      lists,
    });
  }

  if (groups.length === 0) throw new Error('El export de Toby no contiene grupos.');

  return { version, groups, skipped };
}

/** Convierte el export de Toby al formato de respaldo propio, sin tocar la base. */
export function tobyToExportFile(parsed: ParsedToby): ExportFile {
  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    generator: `Toby ${parsed.version}`,
    exportedAt: Date.now(),
    spaces: parsed.groups.map((group) => {
      // Toby permite dos listas con el mismo título en un grupo. Se desambigua
      // aquí, en el archivo, para que reimportar el mismo export sea idempotente.
      const taken = new Set<string>();

      return {
        name: group.name,
        // Toby distingue personal/private/public, pero aquí todo entra local:
        // un espacio compartido necesita servidor (fase 3).
        kind: 'personal' as const,
        labels: [],
        lists: group.lists.map((list, listIndex) => {
          const name = uniqueName(list.title, taken);
          taken.add(nameKey(name));

          return {
            name,
            kind: 'collection' as const,
            icon: null,
            color: null,
            position: (listIndex + 1) * POSITION_STEP,
            notes: list.notes.map((note, noteIndex) => ({
              title: note.title,
              body: note.body,
              position: (noteIndex + 1) * POSITION_STEP,
            })),
            cards: list.cards.map((card, cardIndex) => ({
              url: card.url,
              title: card.title,
              customTitle: card.customTitle,
              favIconUrl: card.favIconUrl,
              note: card.note,
              labels: [],
              position: (cardIndex + 1) * POSITION_STEP,
            })),
          };
        }),
      };
    }),
  };
}

export interface AnyImportResult {
  source: 'tabbitat' | 'toby';
  result: ImportResult;
  /** Entradas omitidas por no ser pestañas (solo aplica a Toby). */
  skipped: number;
}

/**
 * Importa lo que sea que el usuario haya elegido: un respaldo de Tabbitat o un
 * export de Toby. Se detecta por el contenido, no por el nombre del archivo.
 */
export async function importAnyFile(text: string, workspaceId?: string): Promise<AnyImportResult> {
  const data = parseJson(text);

  if (isRecord(data) && data.format === EXPORT_FORMAT) {
    return { source: 'tabbitat', result: await importFile(parseExport(text), { workspaceId }), skipped: 0 };
  }

  if (isTobyExport(data)) {
    const parsed = parseTobyExport(text);
    return {
      source: 'toby',
      result: await importFile(tobyToExportFile(parsed), { adoptEmptySpace: true, workspaceId }),
      skipped: parsed.skipped,
    };
  }

  throw new Error('El archivo no es un respaldo de Tabbitat ni un export de Toby.');
}
