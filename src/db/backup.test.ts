import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import {
  addCards,
  base,
  createList,
  createNote,
  createSession,
  deleteCard,
  ensureDefaultSpace,
  listCards,
  listLists,
  listNotes,
  listSessions,
  updateCard,
} from './repo';
import {
  EXPORT_FORMAT,
  EXPORT_VERSION,
  buildExport,
  exportFileName,
  exportToJson,
  importExport,
  parseExport,
} from './backup';
import type { Label } from './types';

beforeEach(async () => {
  await db.delete();
  await db.open();
});

async function seed() {
  const space = await ensureDefaultSpace();
  const collection = await createList(space.id, 'Dev');
  await addCards(collection.id, [
    { url: 'https://react.dev', title: 'React' },
    { url: 'https://vite.dev', title: 'Vite' },
  ]);

  const session = await createSession(space.id, 'Ventana · prueba', [
    { url: 'https://uno.com', title: 'Uno' },
    { url: 'https://uno.com', title: 'Uno repetida' },
  ]);

  const label: Label = {
    ...base(),
    workspaceId: space.workspaceId,
    ownerId: null,
    name: 'Leer',
    color: '#f59e0b',
    position: 1000,
  };
  await db.labels.add(label);

  const [react] = await listCards(collection.id);
  await updateCard(react!.id, { note: 'leer con calma', labelIds: [label.id] });
  await createNote(collection.id, { title: 'Receta', body: '## Ingredientes\n- harina\n- agua' });

  return { space, collection, session, label };
}

describe('exportar', () => {
  it('produce un archivo con formato, versión y estructura', async () => {
    await seed();
    const file = await buildExport();

    expect(file.format).toBe(EXPORT_FORMAT);
    expect(file.version).toBe(EXPORT_VERSION);
    expect(file.spaces).toHaveLength(1);

    const [space] = file.spaces;
    expect(space?.labels.map((l) => l.name)).toEqual(['Leer']);
    // Las listas nuevas entran arriba: la sesión se creó después de la colección.
    expect(space?.lists.map((l) => `${l.kind}:${l.name}`)).toEqual([
      'session:Ventana · prueba',
      'collection:Dev',
    ]);

    const dev = space?.lists.find((l) => l.name === 'Dev');
    expect(dev?.cards.map((c) => c.url)).toEqual(['https://react.dev', 'https://vite.dev']);
    expect(dev?.cards[0]?.labels).toEqual(['Leer']);
    expect(dev?.notes?.map((n) => n.title)).toEqual(['Receta']);
  });

  it('no exporta entidades borradas', async () => {
    const { collection } = await seed();
    const [card] = await listCards(collection.id);
    await deleteCard(card!.id);

    const file = await buildExport();
    const dev = file.spaces[0]?.lists.find((l) => l.name === 'Dev');
    expect(dev?.cards.map((c) => c.url)).toEqual(['https://vite.dev']);
  });

  it('el nombre de archivo lleva la fecha', () => {
    expect(exportFileName(new Date('2026-10-31T12:00:00Z'))).toBe('tabbitat-2026-10-31.json');
  });
});

describe('leer respaldo', () => {
  it('rechaza JSON inválido y archivos ajenos', () => {
    expect(() => parseExport('no es json')).toThrow(/JSON válido/);
    expect(() => parseExport('{"format":"otra.cosa","version":1,"spaces":[]}')).toThrow(
      /no parece un respaldo/,
    );
    expect(() =>
      parseExport(`{"format":"${EXPORT_FORMAT}","version":99,"spaces":[]}`),
    ).toThrow(/no soportada/);
  });

  it('descarta tarjetas sin URL utilizable', () => {
    const file = parseExport(
      JSON.stringify({
        format: EXPORT_FORMAT,
        version: 1,
        spaces: [
          {
            name: 'X',
            lists: [
              {
                name: 'L',
                kind: 'collection',
                cards: [
                  { url: 'https://ok.com' },
                  { url: 'chrome://settings' },
                  { title: 'sin url' },
                ],
              },
            ],
          },
        ],
      }),
    );

    expect(file.spaces[0]?.lists[0]?.cards).toHaveLength(1);
  });
});

describe('importar', () => {
  it('restaura todo en una base vacía, incluida la sesión con repetidas', async () => {
    const { space } = await seed();
    const json = await exportToJson();

    // Simula un equipo nuevo: se borra todo y se reabre la base.
    await db.delete();
    await db.open();
    const fresh = await ensureDefaultSpace();
    expect(fresh.id).not.toBe(space.id);

    const result = await importExport(fresh.id, parseExport(json));

    expect(result).toMatchObject({
      listsCreated: 2,
      listsMerged: 0,
      cardsAdded: 4,
      cardsSkipped: 0,
      labelsCreated: 1,
    });

    const collections = await listLists(fresh.id);
    const sessions = await listSessions(fresh.id);
    expect(collections.map((l) => l.name)).toEqual(['Dev']);
    expect(sessions.map((l) => l.name)).toEqual(['Ventana · prueba']);

    const cards = await listCards(collections[0]!.id);
    expect(cards.map((c) => c.url)).toEqual(['https://react.dev', 'https://vite.dev']);
    expect(cards[0]?.note).toBe('leer con calma');
    expect(await listCards(sessions[0]!.id)).toHaveLength(2);

    const notes = await listNotes(collections[0]!.id);
    expect(notes.map((note) => note.title)).toEqual(['Receta']);
    expect(notes[0]?.body).toContain('harina');
    expect(result.notesAdded).toBe(1);
  });

  it('vuelve a enlazar etiquetas por nombre', async () => {
    await seed();
    const json = await exportToJson();

    await db.delete();
    await db.open();
    const fresh = await ensureDefaultSpace();
    await importExport(fresh.id, parseExport(json));

    const [list] = await listLists(fresh.id);
    const [card] = await listCards(list!.id);
    const labelIds = card!.labelIds;
    expect(labelIds).toHaveLength(1);

    const label = await db.labels.get(labelIds[0]!);
    expect(label?.name).toBe('Leer');
    expect(label?.color).toBe('#f59e0b');
  });

  it('fusiona sin duplicar cuando el respaldo ya estaba importado', async () => {
    const { space } = await seed();
    const json = await exportToJson();

    const result = await importExport(space.id, parseExport(json));

    expect(result).toMatchObject({
      listsCreated: 0,
      listsMerged: 2,
      cardsAdded: 0,
      cardsSkipped: 4,
      notesAdded: 0,
      notesSkipped: 1,
      labelsCreated: 0,
    });
    expect(await listLists(space.id)).toHaveLength(1);
    expect(await db.cards.count()).toBe(4);
    expect(await db.notes.count()).toBe(1);
  });

  it('falla si el espacio destino no existe', async () => {
    const file = parseExport(
      JSON.stringify({ format: EXPORT_FORMAT, version: 1, spaces: [{ name: 'X', lists: [] }] }),
    );
    await expect(importExport('no-existe', file)).rejects.toThrow(/espacio de destino/);
  });
});
