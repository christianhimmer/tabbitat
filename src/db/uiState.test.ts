import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import { createList, ensureDefaultSpace } from './repo';
import { loadExpandedLists, saveExpandedLists } from './uiState';

beforeEach(async () => {
  await db.delete();
  await db.open();
});

describe('estado de interfaz', () => {
  it('arranca sin colecciones expandidas', async () => {
    expect(await loadExpandedLists()).toEqual([]);
  });

  it('guarda y recupera las colecciones abiertas', async () => {
    const space = await ensureDefaultSpace();
    const a = await createList(space.id, 'A');
    const b = await createList(space.id, 'B');

    await saveExpandedLists([a.id, b.id]);
    expect(await loadExpandedLists()).toEqual([a.id, b.id]);

    await saveExpandedLists([b.id]);
    expect(await loadExpandedLists()).toEqual([b.id]);
  });

  it('ignora valores corruptos en meta', async () => {
    await db.meta.put({ key: 'ui.expandedLists', value: 'no-es-una-lista' });
    expect(await loadExpandedLists()).toEqual([]);

    await db.meta.put({ key: 'ui.expandedLists', value: [1, 'x', null] });
    expect(await loadExpandedLists()).toEqual(['x']);
  });
});
