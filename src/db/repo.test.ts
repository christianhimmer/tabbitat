import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import {
  POSITION_STEP,
  createWorkspace,
  deleteWorkspace,
  listSpaces,
  listWorkspaces,
  addCards,
  cardsByList,
  countCardsByList,
  createList,
  createNote,
  createSession,
  createSpace,
  deleteCard,
  deleteList,
  ensureDefaultSpace,
  ensureLabel,
  listCards,
  listLabels,
  listLists,
  listWorkspaceCards,
  listWorkspaceLists,
  listSessions,
  mergeLists,
  moveCard,
  moveList,
  moveListToSpace,
  searchCards,
  searchCardsInWorkspace,
  searchNotesInWorkspace,
  sessionUrls,
  setCardLabelsByNames,
  setListColor,
  sortListByTitle,
  updateCard,
  updateSpace,
} from './repo';

beforeEach(async () => {
  await db.delete();
  await db.open();
});

describe('mesas de trabajo', () => {
  it('crear el espacio personal crea antes una mesa', async () => {
    const space = await ensureDefaultSpace();
    expect(space.workspaceId).toBeTruthy();

    const workspaces = await listWorkspaces();
    expect(workspaces).toHaveLength(1);
    expect(space.workspaceId).toBe(workspaces[0]?.id);
  });

  it('separa los espacios por mesa', async () => {
    const space = await ensureDefaultSpace();
    const other = await createWorkspace('Casa');

    expect((await listSpaces(space.workspaceId)).map((s) => s.name)).toEqual(['Personal']);
    expect(await listSpaces(other.id)).toEqual([]);
  });

  it('borra la mesa con sus espacios, sin dejar cero mesas', async () => {
    const space = await ensureDefaultSpace();
    const other = await createWorkspace('Casa');

    expect(await deleteWorkspace(space.workspaceId)).toBe(true);
    expect((await listWorkspaces()).map((w) => w.id)).toEqual([other.id]);
    expect(await listSpaces()).toHaveLength(0);

    // La única mesa que queda no se puede borrar.
    expect(await deleteWorkspace(other.id)).toBe(false);
  });
});

describe('espacios', () => {
  it('crea el espacio personal una sola vez', async () => {
    const first = await ensureDefaultSpace();
    const second = await ensureDefaultSpace();

    expect(first.id).toBe(second.id);
    expect(first.kind).toBe('personal');
    expect(first.name).toBe('Personal');
    expect(await db.spaces.count()).toBe(1);
  });

  it('actualiza nombre y color', async () => {
    const space = await ensureDefaultSpace();
    await updateSpace(space.id, { name: 'Web Design', color: '#3ba55d' });

    const updated = await db.spaces.get(space.id);
    expect(updated?.name).toBe('Web Design');
    expect(updated?.color).toBe('#3ba55d');
  });
});

describe('colecciones', () => {
  it('la más nueva entra arriba', async () => {
    const space = await ensureDefaultSpace();
    const first = await createList(space.id, 'Trabajo');
    const second = await createList(space.id, 'Lectura');

    const collections = await listLists(space.id);
    expect(collections.map((l) => l.name)).toEqual(['Lectura', 'Trabajo']);
    expect(second.position).toBeLessThan(first.position);
    expect(await listSessions(space.id)).toEqual([]);
  });

  it('ignora nombres vacíos y usa "Sin título"', async () => {
    const space = await ensureDefaultSpace();
    const list = await createList(space.id, '   ');
    expect(list.name).toBe('Sin título');
  });
});

describe('tarjetas', () => {
  it('deduplica por URL normalizada (hash y barra final)', async () => {
    const space = await ensureDefaultSpace();
    const list = await createList(space.id, 'Dev');

    const first = await addCards(list.id, [{ url: 'https://example.com/a/' }]);
    const second = await addCards(list.id, [
      { url: 'https://example.com/a#seccion' },
      { url: 'https://example.com/a' },
      { url: 'https://example.com/b' },
    ]);

    expect(first).toEqual({ added: 1, skipped: 0 });
    expect(second).toEqual({ added: 1, skipped: 2 });
    expect(await listCards(list.id)).toHaveLength(2);
  });

  it('conserva repetidas cuando se pide explícitamente (sesiones)', async () => {
    const space = await ensureDefaultSpace();
    const list = await createList(space.id, 'Snapshot', 'session');

    const { added } = await addCards(
      list.id,
      [{ url: 'https://example.com' }, { url: 'https://example.com' }],
      { allowDuplicates: true },
    );

    expect(added).toBe(2);
    expect(await listCards(list.id)).toHaveLength(2);
  });

  it('usa la URL como título de respaldo y guarda el favicon', async () => {
    const space = await ensureDefaultSpace();
    const list = await createList(space.id, 'Dev');
    await addCards(list.id, [{ url: 'https://example.com', favIconUrl: 'https://example.com/f.ico' }]);

    const [card] = await listCards(list.id);
    expect(card?.title).toBe('https://example.com');
    expect(card?.favIconUrl).toBe('https://example.com/f.ico');
  });

  it('borra con tombstone, sin eliminar la fila', async () => {
    const space = await ensureDefaultSpace();
    const list = await createList(space.id, 'Dev');
    await addCards(list.id, [{ url: 'https://example.com' }]);

    const [card] = await listCards(list.id);
    await deleteCard(card!.id);

    expect(await listCards(list.id)).toHaveLength(0);
    const raw = await db.cards.get(card!.id);
    expect(raw?.deletedAt).toBeTypeOf('number');
  });

  it('actualiza título propio y nota', async () => {
    const space = await ensureDefaultSpace();
    const list = await createList(space.id, 'Dev');
    await addCards(list.id, [{ url: 'https://example.com', title: 'Original' }]);

    const [card] = await listCards(list.id);
    await updateCard(card!.id, { customTitle: 'Mío', note: 'leer luego' });

    const [updated] = await listCards(list.id);
    expect(updated?.customTitle).toBe('Mío');
    expect(updated?.title).toBe('Original');
    expect(updated?.note).toBe('leer luego');
  });

  it('cuenta solo tarjetas vivas por lista', async () => {
    const space = await ensureDefaultSpace();
    const a = await createList(space.id, 'A');
    const b = await createList(space.id, 'B');
    await addCards(a.id, [{ url: 'https://a.com' }, { url: 'https://b.com' }]);
    await addCards(b.id, [{ url: 'https://c.com' }]);

    const [card] = await listCards(a.id);
    await deleteCard(card!.id);

    expect(await countCardsByList(space.id)).toEqual({ [a.id]: 1, [b.id]: 1 });
  });
});

describe('borrado de colección', () => {
  it('marca en cascada la lista y sus tarjetas', async () => {
    const space = await ensureDefaultSpace();
    const list = await createList(space.id, 'Dev');
    await addCards(list.id, [{ url: 'https://a.com' }, { url: 'https://b.com' }]);
    const ids = (await listCards(list.id)).map((c) => c.id);

    await deleteList(list.id);

    expect(await listLists(space.id)).toHaveLength(0);
    for (const id of ids) {
      const raw = await db.cards.get(id);
      expect(raw?.deletedAt).toBeTypeOf('number');
    }
  });
});

describe('sesiones', () => {
  it('guarda la ventana en orden y con repetidas', async () => {
    const space = await ensureDefaultSpace();
    const inputs = [
      { url: 'https://uno.com', title: 'Uno' },
      { url: 'https://dos.com', title: 'Dos' },
      { url: 'https://uno.com', title: 'Uno otra vez' },
    ];

    const { list, added } = await createSession(space.id, 'Ventana · prueba', inputs);

    expect(list.kind).toBe('session');
    expect(added).toBe(3);
    expect(await listSessions(space.id)).toHaveLength(1);
    expect(await listLists(space.id)).toHaveLength(0);
    expect(await sessionUrls(list.id)).toEqual([
      'https://uno.com',
      'https://dos.com',
      'https://uno.com',
    ]);
  });
});

describe('agrupación y orden', () => {
  it('agrupa las tarjetas por lista y excluye las borradas', async () => {
    const space = await ensureDefaultSpace();
    const a = await createList(space.id, 'A');
    const b = await createList(space.id, 'B');
    await addCards(a.id, [{ url: 'https://a1.com' }, { url: 'https://a2.com' }]);
    await addCards(b.id, [{ url: 'https://b1.com' }]);

    const [first] = await listCards(a.id);
    await deleteCard(first!.id);

    const grouped = await cardsByList(space.id);
    expect(grouped[a.id]).toHaveLength(1);
    expect(grouped[b.id]).toHaveLength(1);
  });

  it('ordena alfabéticamente por el título visible', async () => {    const space = await ensureDefaultSpace();
    const list = await createList(space.id, 'Desordenada');
    await addCards(list.id, [
      { url: 'https://c.com', title: 'Charlie' },
      { url: 'https://a.com', title: 'Alfa' },
      { url: 'https://b.com', title: 'Bravo' },
    ]);

    await sortListByTitle(list.id);

    const rows = await listCards(list.id);
    expect(rows.map((card) => card.title)).toEqual(['Alfa', 'Bravo', 'Charlie']);
    expect(rows.map((card) => card.position)).toEqual([POSITION_STEP, POSITION_STEP * 2, POSITION_STEP * 3]);
  });
});

describe('mover y reordenar tarjetas', () => {
  it('mueve una tarjeta al final de otra colección', async () => {
    const space = await ensureDefaultSpace();
    const a = await createList(space.id, 'A');
    const b = await createList(space.id, 'B');
    await addCards(a.id, [{ url: 'https://a1.com' }, { url: 'https://a2.com' }]);
    await addCards(b.id, [{ url: 'https://b1.com' }]);

    const [first] = await listCards(a.id);
    await moveCard(first!.id, b.id, 1);

    expect((await listCards(a.id)).map((card) => card.url)).toEqual(['https://a2.com']);
    expect((await listCards(b.id)).map((card) => card.url)).toEqual(['https://b1.com', 'https://a1.com']);
  });

  it('reordena dentro de la misma colección', async () => {
    const space = await ensureDefaultSpace();
    const list = await createList(space.id, 'A');
    await addCards(list.id, [
      { url: 'https://1.com' },
      { url: 'https://2.com' },
      { url: 'https://3.com' },
    ]);

    const cards = await listCards(list.id);
    await moveCard(cards[0]!.id, list.id, 2);

    expect((await listCards(list.id)).map((card) => card.url)).toEqual([
      'https://2.com',
      'https://3.com',
      'https://1.com',
    ]);
  });

  it('inserta al principio y renumera posiciones sin huecos', async () => {
    const space = await ensureDefaultSpace();
    const list = await createList(space.id, 'A');
    await addCards(list.id, [{ url: 'https://1.com' }, { url: 'https://2.com' }]);

    const cards = await listCards(list.id);
    await moveCard(cards[1]!.id, list.id, 0);

    const rows = await listCards(list.id);
    expect(rows.map((card) => card.url)).toEqual(['https://2.com', 'https://1.com']);
    expect(rows.map((card) => card.position)).toEqual([POSITION_STEP, POSITION_STEP * 2]);
  });

  it('ignora una tarjeta inexistente sin romper el orden', async () => {
    const space = await ensureDefaultSpace();
    const list = await createList(space.id, 'A');
    await addCards(list.id, [{ url: 'https://1.com' }]);

    await moveCard('no-existe', list.id, 0);

    expect(await listCards(list.id)).toHaveLength(1);
  });
});

describe('orden, color y fusión de listas', () => {
  it('reordena moviendo una lista antes o después de otra', async () => {
    const space = await ensureDefaultSpace();
    const a = await createList(space.id, 'A');
    const b = await createList(space.id, 'B');
    const c = await createList(space.id, 'C');

    // Las nuevas entran arriba: C, B, A.
    expect((await listLists(space.id)).map((l) => l.name)).toEqual(['C', 'B', 'A']);

    await moveList(a.id, c.id, 'before');
    expect((await listLists(space.id)).map((l) => l.name)).toEqual(['A', 'C', 'B']);

    await moveList(a.id, b.id, 'after');
    expect((await listLists(space.id)).map((l) => l.name)).toEqual(['C', 'B', 'A']);

    const positions = (await listLists(space.id)).map((l) => l.position);
    expect(positions).toEqual([POSITION_STEP, POSITION_STEP * 2, POSITION_STEP * 3]);
  });

  it('no mueve entre tipos distintos', async () => {
    const space = await ensureDefaultSpace();
    const collection = await createList(space.id, 'Cole');
    const session = await createList(space.id, 'Sesión', 'session');

    await moveList(collection.id, session.id, 'before');

    expect((await listLists(space.id)).map((l) => l.name)).toEqual(['Cole']);
    expect((await listSessions(space.id)).map((l) => l.name)).toEqual(['Sesión']);
  });

  it('fusiona dos colecciones sin duplicar y borra la de origen', async () => {
    const space = await ensureDefaultSpace();
    const a = await createList(space.id, 'Origen');
    const b = await createList(space.id, 'Destino');
    await addCards(a.id, [{ url: 'https://uno.com' }, { url: 'https://dos.com' }]);
    await addCards(b.id, [{ url: 'https://dos.com' }, { url: 'https://tres.com' }]);

    const moved = await mergeLists(a.id, b.id);

    expect(moved).toBe(1);
    expect((await listCards(b.id)).map((card) => card.url)).toEqual([
      'https://dos.com',
      'https://tres.com',
      'https://uno.com',
    ]);
    expect((await listLists(space.id)).map((l) => l.name)).toEqual(['Destino']);
  });

  it('aplica color a una colección', async () => {
    const space = await ensureDefaultSpace();
    const list = await createList(space.id, 'Con color');

    await setListColor(list.id, '#f06292');
    expect((await listLists(space.id))[0]?.color).toBe('#f06292');

    await setListColor(list.id, null);
    expect((await listLists(space.id))[0]?.color).toBeNull();
  });
});

describe('etiquetas', () => {
  it('crea la etiqueta una sola vez y reutiliza por nombre', async () => {
    const space = await ensureDefaultSpace();
    const first = await ensureLabel(space.workspaceId, 'Cliente');
    const again = await ensureLabel(space.workspaceId, ' cliente ');

    expect(first?.id).toBe(again?.id);
    expect(await listLabels(space.workspaceId)).toHaveLength(1);
  });

  it('asigna etiquetas a una tarjeta creando las que faltan', async () => {
    const space = await ensureDefaultSpace();
    const list = await createList(space.id, 'Links');
    await addCards(list.id, [{ url: 'https://uno.com' }]);
    const [card] = await listCards(list.id);

    await setCardLabelsByNames(space.workspaceId, card!.id, ['Cliente', 'Diseño']);

    const [updated] = await listCards(list.id);
    expect(updated?.labelIds).toHaveLength(2);
    expect((await listLabels(space.workspaceId)).map((label) => label.name).sort()).toEqual([
      'Cliente',
      'Diseño',
    ]);
  });

  it('quita etiquetas al guardar una lista vacía', async () => {
    const space = await ensureDefaultSpace();
    const list = await createList(space.id, 'Links');
    await addCards(list.id, [{ url: 'https://uno.com' }]);
    const [card] = await listCards(list.id);

    await setCardLabelsByNames(space.workspaceId, card!.id, ['Cliente']);
    await setCardLabelsByNames(space.workspaceId, card!.id, []);

    const [updated] = await listCards(list.id);
    expect(updated?.labelIds).toEqual([]);
  });
});

describe('mover colecciones de espacio', () => {
  it('cambia la colección y sus pestañas de espacio', async () => {
    const a = await ensureDefaultSpace();
    const b = await createSpace('Trabajo');
    const list = await createList(a.id, 'Mía');
    await addCards(list.id, [{ url: 'https://uno.com' }]);

    await moveListToSpace(list.id, b.id);

    expect(await listLists(a.id)).toHaveLength(0);
    expect((await listLists(b.id)).map((l) => l.name)).toEqual(['Mía']);
    const [card] = await listCards(list.id);
    expect(card?.spaceId).toBe(b.id);
  });
});

describe('búsqueda', () => {  it('exige todos los tokens y mira título, URL y nota', async () => {
    const space = await ensureDefaultSpace();
    const list = await createList(space.id, 'Dev');
    await addCards(list.id, [
      { url: 'https://react.dev/learn', title: 'React docs' },
      { url: 'https://vite.dev', title: 'Vite' },
    ]);

    const cards = await listCards(list.id);
    const vite = cards.find((c) => c.url.includes('vite'));
    await updateCard(vite!.id, { note: 'comparar con webpack' });

    expect((await searchCards(space.id, 'react')).map((c) => c.title)).toEqual(['React docs']);
    expect((await searchCards(space.id, 'REACT learn')).map((c) => c.title)).toEqual(['React docs']);
    expect((await searchCards(space.id, 'webpack')).map((c) => c.title)).toEqual(['Vite']);
    expect(await searchCards(space.id, 'react webpack')).toEqual([]);
    expect(await searchCards(space.id, '   ')).toEqual([]);
  });
});

describe('búsqueda en toda la mesa', () => {
  it('busca pestañas y notas en todos los espacios, pero no en otra mesa', async () => {
    const a = await ensureDefaultSpace();
    const b = await createSpace('Trabajo');
    const other = await createWorkspace('Casa');
    const fuera = await createSpace('Fuera', other.id);

    const listA = await createList(a.id, 'Uno');
    const listB = await createList(b.id, 'Dos');
    const listC = await createList(fuera.id, 'Tres');

    await addCards(listA.id, [{ url: 'https://react.dev', title: 'React docs' }]);
    await addCards(listB.id, [{ url: 'https://vite.dev', title: 'Vite' }]);
    await addCards(listC.id, [{ url: 'https://ajeno.com', title: 'React fuera' }]);
    await createNote(listB.id, { title: 'Nota React', body: 'contenido' });
    await createNote(listC.id, { title: 'Nota React', body: 'fuera' });

    expect((await searchCardsInWorkspace(a.workspaceId, 'react')).map((c) => c.title)).toEqual([
      'React docs',
    ]);
    expect((await searchNotesInWorkspace(a.workspaceId, 'react')).map((n) => n.title)).toEqual([
      'Nota React',
    ]);
    expect((await listWorkspaceLists(a.workspaceId)).map((l) => l.name).sort()).toEqual([
      'Dos',
      'Uno',
    ]);
    expect((await listWorkspaceCards(a.workspaceId)).map((c) => c.title).sort()).toEqual([
      'React docs',
      'Vite',
    ]);

    const vite = (await listCards(listB.id))[0]!;
    await deleteCard(vite.id);
    expect((await listWorkspaceCards(a.workspaceId)).map((c) => c.title)).toEqual(['React docs']);
  });
});
