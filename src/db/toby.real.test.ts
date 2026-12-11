/**
 * Verificación contra un export **real** de Toby, si está disponible.
 *
 * El archivo está en `.gitignore` (contiene datos personales), así que este test
 * se salta solo en cualquier equipo donde no exista. No imprime su contenido:
 * únicamente comprueba invariantes de la traducción.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import { ensureDefaultSpace, listCards, listLists, listSpaces } from './repo';
import { importAnyFile, parseTobyExport, tobyToExportFile } from './toby';

const DIR = join(process.cwd(), 'Export de Toby');

function findExport(): string | null {
  if (!existsSync(DIR)) return null;
  const file = readdirSync(DIR).find((name) => name.endsWith('.json'));
  return file ? join(DIR, file) : null;
}

const realFile = findExport();

beforeEach(async () => {
  await db.delete();
  await db.open();
});

describe.skipIf(realFile === null)('export real de Toby', () => {
  const read = (): string => readFileSync(realFile!, 'utf8');

  it('se lee sin perder pestañas por el camino', () => {
    const text = read();
    const raw = JSON.parse(text) as { groups: { lists: { cards: unknown[] }[] }[] };
    const rawCards = raw.groups.flatMap((g) => g.lists.flatMap((l) => l.cards)).length;

    const parsed = parseTobyExport(text);
    const converted = tobyToExportFile(parsed);
    const lists = converted.spaces.flatMap((s) => s.lists);
    const kept = lists.flatMap((l) => l.cards).length;
    const notes = lists.flatMap((l) => l.notes ?? []).length;

    expect(parsed.groups.length).toBeGreaterThan(0);
    expect(kept + notes + parsed.skipped).toBe(rawCards);
    for (const card of converted.spaces.flatMap((s) => s.lists.flatMap((l) => l.cards))) {
      expect(card.url).toMatch(/^https?:\/\//);
    }
  });

  it('importa a IndexedDB y el resultado cuadra con el archivo', async () => {
    const { result, skipped } = await importAnyFile(read());
    await ensureDefaultSpace();

    const spaces = await listSpaces();
    expect(spaces.length).toBeGreaterThan(0);

    let lists = 0;
    let cards = 0;
    for (const space of spaces) {
      const spaceLists = await listLists(space.id);
      lists += spaceLists.length;
      for (const list of spaceLists) cards += (await listCards(list.id)).length;
    }

    expect(lists).toBe(result.listsCreated + result.listsMerged);
    expect(cards).toBe(result.cardsAdded);
    expect(cards + skipped).toBeGreaterThan(0);
  });
});
