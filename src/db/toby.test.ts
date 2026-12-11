import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import { createList, ensureDefaultSpace, listCards, listLists, listSpaces } from './repo';
import { exportToJson, importExport, importFile, parseExport } from './backup';
import { importAnyFile, parseTobyExport, tobyToExportFile } from './toby';

/** Export sintético con la forma real de Toby v4 (sin datos personales). */
const TOBY = {
  version: 4,
  groups: [
    {
      name: 'My Collections',
      type: 'personal',
      lists: [
        {
          title: 'Pagos',
          labelIds: [],
          cards: [
            {
              title: 'Wise',
              url: 'https://wise.com/login?autoLogout=true',
              favIconUrl: 'https://wise.com/f.ico',
              customTitle: '',
              customDescription: '',
              description: 'meta de la página',
            },
            {
              title: 'Banco',
              url: 'https://banco.cl',
              favIconUrl: '',
              customTitle: 'Banco Estado',
              customDescription: 'clave en el gestor',
              description: '',
            },
            {
              title: 'New note',
              url: '/note.html',
              favIconUrl: '',
              customTitle: 'Nota',
              customDescription: 'no es una pestaña',
              description: '',
            },
          ],
        },
        { title: 'Vacía', labelIds: [], cards: [] },
      ],
    },
    {
      name: 'XO Company',
      type: 'private',
      lists: [
        {
          title: 'Clientes',
          labelIds: [],
          cards: [
            {
              title: 'Wise',
              url: 'https://wise.com/login',
              favIconUrl: '',
              customTitle: 'Wise',
              customDescription: '',
              description: '',
            },
          ],
        },
      ],
    },
  ],
  labels: {},
};

const TOBY_TEXT = JSON.stringify(TOBY);

beforeEach(async () => {
  await db.delete();
  await db.open();
});

describe('parseTobyExport', () => {
  it('lee grupos, listas, tarjetas y separa las notas', () => {
    const parsed = parseTobyExport(TOBY_TEXT);

    expect(parsed.version).toBe(4);
    expect(parsed.groups.map((g) => g.name)).toEqual(['My Collections', 'XO Company']);
    expect(parsed.groups[0]?.lists.map((l) => l.title)).toEqual(['Pagos', 'Vacía']);
    expect(parsed.groups[0]?.lists[0]?.notes).toEqual([{ title: 'Nota', body: 'no es una pestaña' }]);
    expect(parsed.skipped).toBe(0);
  });

  it('mapea customTitle solo si cambia y customDescription a nota', () => {
    const [pagos] = parseTobyExport(TOBY_TEXT).groups[0]!.lists;

    expect(pagos?.cards[0]?.customTitle).toBeNull();
    expect(pagos?.cards[0]?.note).toBeNull();
    expect(pagos?.cards[1]?.customTitle).toBe('Banco Estado');
    expect(pagos?.cards[1]?.note).toBe('clave en el gestor');
    expect(pagos?.cards[1]?.favIconUrl).toBeNull();
  });

  it('rechaza archivos que no son de Toby y versiones futuras', () => {
    expect(() => parseTobyExport('{"hola":1}')).toThrow(/no parece un export de Toby/);
    expect(() => parseTobyExport('nada')).toThrow(/JSON válido/);
    expect(() =>
      parseTobyExport(JSON.stringify({ version: 99, groups: [{ name: 'X', lists: [] }] })),
    ).toThrow(/entiende hasta la/);
  });

  it('convierte al formato de respaldo propio sin tocar la base', async () => {
    const file = tobyToExportFile(parseTobyExport(TOBY_TEXT));

    expect(file.format).toBe('tabbitat.export');
    expect(file.generator).toBe('Toby 4');
    expect(file.spaces.map((s) => s.name)).toEqual(['My Collections', 'XO Company']);
    expect(file.spaces[0]?.lists[0]?.cards.map((c) => c.url)).toEqual([
      'https://wise.com/login?autoLogout=true',
      'https://banco.cl',
    ]);
    expect(await db.spaces.count()).toBe(0);
  });
});

describe('importar un export de Toby', () => {
  it('crea un espacio por grupo y adopta el espacio Personal vacío', async () => {
    const personal = await ensureDefaultSpace();
    expect(personal.name).toBe('Personal');

    const { source, result, skipped } = await importAnyFile(TOBY_TEXT);

    expect(source).toBe('toby');
    expect(skipped).toBe(0);
    expect(result).toMatchObject({
      spacesCreated: 1,
      listsCreated: 3,
      cardsAdded: 3,
      cardsSkipped: 0,
      notesAdded: 1,
    });

    const spaces = await listSpaces();
    expect(spaces.map((s) => s.name)).toEqual(['My Collections', 'XO Company']);
    // El espacio personal vacío se renombró, no se duplicó.
    expect(spaces[0]?.id).toBe(personal.id);
  });

  it('respeta listas vacías y el orden de las tarjetas', async () => {
    await ensureDefaultSpace();
    await importAnyFile(TOBY_TEXT);

    const [myCollections] = await listSpaces();
    const lists = await listLists(myCollections!.id);

    expect(lists.map((l) => l.name)).toEqual(['Pagos', 'Vacía']);
    expect(await listCards(lists[0]!.id)).toHaveLength(2);
    expect(await listCards(lists[1]!.id)).toHaveLength(0);
  });

  it('no duplica nada si se importa dos veces', async () => {
    await ensureDefaultSpace();
    await importAnyFile(TOBY_TEXT);
    const second = await importAnyFile(TOBY_TEXT);

    expect(second.result).toMatchObject({
      spacesCreated: 0,
      listsCreated: 0,
      listsMerged: 3,
      cardsAdded: 0,
      cardsSkipped: 3,
    });
    expect(await listSpaces()).toHaveLength(2);
    expect(await db.cards.count()).toBe(3);
  });

  it('no adopta un espacio Personal que ya tiene datos', async () => {
    const personal = await ensureDefaultSpace();
    await createList(personal.id, 'Mía');

    const { result } = await importAnyFile(TOBY_TEXT);

    expect(result.spacesCreated).toBe(2);
    const spaces = await listSpaces();
    expect(spaces.map((s) => s.name)).toEqual(['Personal', 'My Collections', 'XO Company']);
  });
});

describe('importAnyFile', () => {
  it('reconoce un respaldo propio y lo fusiona por nombre de espacio', async () => {
    const space = await ensureDefaultSpace();
    const list = await createList(space.id, 'Dev');
    const json = await exportToJson();

    const { source, result } = await importAnyFile(json);

    expect(source).toBe('tabbitat');
    expect(result.spacesCreated).toBe(0);
    expect(result.listsMerged).toBe(1);
    expect(await listSpaces()).toHaveLength(1);
    expect((await listLists(space.id)).map((l) => l.name)).toEqual([list.name]);
  });

  it('rechaza archivos que no son de nadie', async () => {
    await expect(importAnyFile('{"foo":"bar"}')).rejects.toThrow(/ni un export de Toby/);
  });
});

describe('importFile', () => {
  it('crea un espacio nuevo cuando el respaldo trae otro nombre', async () => {
    await ensureDefaultSpace();
    const file = parseExport(
      JSON.stringify({
        format: 'tabbitat.export',
        version: 1,
        spaces: [{ name: 'Trabajo', lists: [{ name: 'Docs', kind: 'collection', cards: [] }] }],
      }),
    );

    const result = await importFile(file);

    expect(result.spacesCreated).toBe(1);
    expect((await listSpaces()).map((s) => s.name)).toEqual(['Personal', 'Trabajo']);
  });

  it('mantiene el comportamiento de importExport sobre un espacio concreto', async () => {
    const space = await ensureDefaultSpace();
    const file = parseExport(
      JSON.stringify({
        format: 'tabbitat.export',
        version: 1,
        spaces: [{ name: 'Otro', lists: [{ name: 'Docs', kind: 'collection', cards: [] }] }],
      }),
    );

    const result = await importExport(space.id, file);

    expect(result.spacesCreated).toBe(0);
    expect((await listSpaces()).map((s) => s.name)).toEqual(['Personal']);
    expect((await listLists(space.id)).map((l) => l.name)).toEqual(['Docs']);
  });
});
