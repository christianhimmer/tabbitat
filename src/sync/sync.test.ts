import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/db/db';
import { addCards, createList, createSpace, ensureDefaultSpace, touch } from '@/db/repo';
import { applyRemote, collectLocal, markPushed } from './engine';
import { cardFromServer, cardToServer, listToServer, spaceToServer } from './map';

beforeEach(async () => {
  await db.delete();
  await db.open();
});

async function seedConnection() {
  const space = await ensureDefaultSpace();
  const workspace = (await db.spaces.get(space.id))!;
  await db.workspaces.update(workspace.workspaceId, { connectionId: 'conn-1' });
  return { space, workspaceId: workspace.workspaceId };
}

describe('traducción local ↔ servidor', () => {
  it('una tarjeta va y vuelve sin perder datos', () => {
    const card = {
      id: 'c1',
      spaceId: 's1',
      listId: 'l1',
      url: 'https://uno.com',
      title: 'Uno',
      customTitle: 'Mi título',
      favIconUrl: 'https://uno.com/f.ico',
      note: 'nota',
      labelIds: ['t1'],
      position: 1000,
      createdAt: 1,
      updatedAt: 2,
      rev: 'r1',
      deletedAt: null,
    };

    const back = cardFromServer(cardToServer(card));
    expect(back.customTitle).toBe('Mi título');
    expect(back.labelIds).toEqual(['t1']);
    expect(back.favIconUrl).toBe('https://uno.com/f.ico');
    expect(back.updatedAt).toBe(2);
    expect(back.dirty).toBe(false);
  });

  it('acepta label_ids como JSON en texto', () => {
    const back = cardFromServer({
      id: 'c1',
      space_id: 's1',
      list_id: 'l1',
      url: 'https://uno.com',
      title: 'Uno',
      label_ids: '["a","b"]',
      updated_at: 5,
      rev: 'r',
    });

    expect(back.labelIds).toEqual(['a', 'b']);
  });

  it('espacio y lista usan snake_case en el servidor', () => {
    const space = spaceToServer({
      id: 's1',
      workspaceId: 'w1',
      name: 'Personal',
      kind: 'personal',
      color: null,
      ownerId: null,
      serverUrl: null,
      serverSpaceId: null,
      position: 1000,
      createdAt: 1,
      updatedAt: 2,
      rev: 'r',
      deletedAt: null,
    });
    expect(space.workspace_id).toBe('w1');

    const list = listToServer({
      id: 'l1',
      spaceId: 's1',
      kind: 'collection',
      name: 'IA',
      icon: null,
      color: null,
      position: 1000,
      createdAt: 1,
      updatedAt: 2,
      rev: 'r',
      deletedAt: null,
    });
    expect(list.space_id).toBe('s1');
  });
});

describe('motor de sincronización', () => {
  it('solo recoge lo pendiente de esta conexión', async () => {
    const { space, workspaceId } = await seedConnection();
    const list = await createList(space.id, 'IA');
    await addCards(list.id, [{ url: 'https://uno.com' }]);

    const { changes } = await collectLocal('conn-1');
    const entities = changes.map((change) => change.entity);

    expect(changes.length).toBeGreaterThan(0);
    expect(entities).toContain('space');
    expect(entities).toContain('list');
    expect(entities).toContain('card');

    const others = await collectLocal('otra-conexion');
    expect(others.changes).toEqual([]);
    void workspaceId;
  });

  it('no vuelve a subir lo ya marcado como sincronizado', async () => {
    const { space } = await seedConnection();
    const list = await createList(space.id, 'IA');

    const first = await collectLocal('conn-1');
    await markPushed(first.pushed);

    const second = await collectLocal('conn-1');
    expect(second.changes).toEqual([]);

    // Un cambio nuevo sí entra.
    await addCards(list.id, [{ url: 'https://dos.com' }]);
    const third = await collectLocal('conn-1');
    expect(third.changes.map((change) => change.entity)).toEqual(['card']);
  });

  it('aplica cambios del servidor y respeta el más nuevo', async () => {
    const { space } = await seedConnection();
    const list = await createList(space.id, 'Local');
    const local = (await db.lists.get(list.id))!;

    // Llega una versión más vieja: no debe pisar.
    const older = await applyRemote('conn-1', [
      {
        entity: 'list',
        data: {
          id: list.id,
          space_id: space.id,
          kind: 'collection',
          name: 'Vieja',
          position: 1,
          created_at: 1,
          updated_at: local.updatedAt - 1000,
          rev: 'old',
          deleted_at: null,
        },
      },
    ]);
    expect(older).toBe(0);
    expect((await db.lists.get(list.id))?.name).toBe('Local');

    // Llega una más nueva: se aplica.
    const newer = await applyRemote('conn-1', [
      {
        entity: 'list',
        data: {
          id: list.id,
          space_id: space.id,
          kind: 'collection',
          name: 'Remota',
          position: 1,
          created_at: 1,
          updated_at: local.updatedAt + 1000,
          rev: 'new',
          deleted_at: null,
        },
      },
    ]);
    expect(newer).toBe(1);
    expect((await db.lists.get(list.id))?.name).toBe('Remota');
  });

  it('crea lo que llega del servidor con connectionId', async () => {
    await seedConnection();

    await applyRemote('conn-1', [
      {
        entity: 'workspace',
        data: {
          id: 'w-remota',
          name: 'Casa de Juan',
          position: 1000,
          created_at: 1,
          updated_at: 2,
          rev: 'r1',
          deleted_at: null,
        },
      },
    ]);

    const saved = await db.workspaces.get('w-remota');
    expect(saved?.name).toBe('Casa de Juan');
    expect(saved?.connectionId).toBe('conn-1');
    expect(saved?.dirty).toBe(false);
  });

  it('el borrado remoto llega como tombstone', async () => {
    const { space } = await seedConnection();
    const list = await createList(space.id, 'IA');

    await applyRemote('conn-1', [
      {
        entity: 'list',
        data: {
          id: list.id,
          space_id: space.id,
          kind: 'collection',
          name: 'IA',
          position: 1,
          created_at: 1,
          updated_at: Date.now() + 5000,
          rev: 'del',
          deleted_at: Date.now(),
        },
      },
    ]);

    const saved = await db.lists.get(list.id);
    expect(saved?.deletedAt).toBeTypeOf('number');
    expect(saved?.dirty).toBe(false);
  });
});

describe('touch', () => {
  it('marca la fila como pendiente de subir', async () => {
    const space = await ensureDefaultSpace();
    expect(touch().dirty).toBe(true);
    expect(space.dirty).toBe(true);
    void createSpace;
  });
});
