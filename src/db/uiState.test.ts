import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import { createList, ensureDefaultSpace } from './repo';
import { DEFAULT_PREFS, loadExpandedLists, loadPrefs, saveExpandedLists, savePrefs } from './uiState';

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

describe('preferencias del tablero', () => {
  it('usa los valores por defecto cuando no hay nada guardado', async () => {
    expect(await loadPrefs()).toEqual(DEFAULT_PREFS);
  });

  it('guarda y recupera orden, vista y filtro', async () => {
    await savePrefs({
      order: 'alpha',
      view: 'list',
      colorFilter: '#3ba55d',
      theme: 'dark',
      openInBackground: false,
      railTabTop: 20,
      panelTabTop: 80,
    });
    expect(await loadPrefs()).toEqual({
      order: 'alpha',
      view: 'list',
      colorFilter: '#3ba55d',
      theme: 'dark',
      openInBackground: false,
      railTabTop: 20,
      panelTabTop: 80,
    });
  });

  it('deja las pestañas laterales dentro de la pantalla', async () => {
    await db.meta.put({
      key: 'ui.prefs',
      value: { railTabTop: 99, panelTabTop: -5 },
    });
    const prefs = await loadPrefs();
    expect(prefs.railTabTop).toBe(94);
    expect(prefs.panelTabTop).toBe(6);
  });

  it('descarta valores inválidos sin romper', async () => {
    await db.meta.put({ key: 'ui.prefs', value: { order: 'inventado', view: 7, colorFilter: 3 } });
    expect(await loadPrefs()).toEqual(DEFAULT_PREFS);
  });

  it('ignora un valor que no es objeto', async () => {
    await db.meta.put({ key: 'ui.prefs', value: 'basura' });
    expect(await loadPrefs()).toEqual(DEFAULT_PREFS);
  });
});
