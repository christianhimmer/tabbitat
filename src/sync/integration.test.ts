/**
 * Prueba de integración del cliente contra un servidor real.
 *
 * Se salta sola salvo que exista `TABBITAT_TEST_SERVER`, para no depender de
 * una red en la suite normal:
 *
 *   TABBITAT_TEST_SERVER=http://127.0.0.1:8796 \
 *   TABBITAT_TEST_EMAIL=admin@test.com \
 *   TABBITAT_TEST_PASSWORD=clave12345 \
 *   npx vitest run src/sync/integration.test.ts
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/db/db';
import { addCards, createList, createSpace, listCards, listLists, listSpaces } from '@/db/repo';
import { server } from './client';
import { syncConnection } from './engine';
import type { Connection } from './connections';

const BASE = process.env.TABBITAT_TEST_SERVER;
const EMAIL = process.env.TABBITAT_TEST_EMAIL ?? '';
const PASSWORD = process.env.TABBITAT_TEST_PASSWORD ?? '';

beforeEach(async () => {
  await db.delete();
  await db.open();
});

describe.skipIf(!BASE)('cliente contra un servidor real', () => {
  it('conecta, baja, sube y vuelve a bajar', async () => {
    const info = await server.info(BASE!);
    expect(info.name).toBeTruthy();

    const auth = await server.login(BASE!, EMAIL, PASSWORD);
    expect(auth.token).toBeTruthy();

    const connection: Connection = {
      id: 'test-conn',
      serverUrl: BASE!,
      serverName: info.name,
      token: auth.token,
      userId: auth.user.id,
      email: auth.user.email,
      isAdmin: true,
      cursor: 0,
      lastSyncAt: null,
      createdAt: Date.now(),
    };

    // 1. Primera bajada: debe traer la mesa que crea el servidor.
    const first = await syncConnection(connection);
    expect(first.pulled).toBeGreaterThan(0);

    const workspaces = await db.workspaces.toArray();
    expect(workspaces.length).toBeGreaterThan(0);
    const workspace = workspaces.find((row) => row.connectionId === 'test-conn');
    expect(workspace).toBeTruthy();

    // 2. Crear datos locales dentro de esa mesa y subirlos.
    const space = await createSpace('Prueba integración', workspace!.id);
    const list = await createList(space.id, 'Colección de prueba');
    await addCards(list.id, [{ url: 'https://ejemplo.com/integracion', title: 'Integración' }]);

    const pushed = await syncConnection({ ...connection, cursor: first.cursor });
    expect(pushed.pushed).toBeGreaterThanOrEqual(3);

    // 3. Base nueva desde cero: lo subido tiene que volver.
    await db.delete();
    await db.open();

    const restored = await syncConnection({ ...connection, cursor: 0 });
    expect(restored.pulled).toBeGreaterThan(0);

    const localSpaces = await listSpaces();
    expect(localSpaces.map((row) => row.name)).toContain('Prueba integración');

    const localList = (await listLists(localSpaces[0]!.id)).find(
      (row) => row.name === 'Colección de prueba',
    );
    expect(localList).toBeTruthy();

    const cards = await listCards(localList!.id);
    expect(cards.map((card) => card.url)).toContain('https://ejemplo.com/integracion');
  });

  it('sube muchos cambios por lotes sin cortarse', async () => {
    const info = await server.info(BASE!);
    const auth = await server.login(BASE!, EMAIL, PASSWORD);

    const connection: Connection = {
      id: 'test-lote',
      serverUrl: BASE!,
      serverName: info.name,
      token: auth.token,
      userId: auth.user.id,
      email: auth.user.email,
      isAdmin: true,
      cursor: 0,
      lastSyncAt: null,
      createdAt: Date.now(),
    };

    await syncConnection(connection);

    const workspaces = (await db.workspaces.toArray()).filter(
      (row) => row.connectionId === 'test-lote',
    );
    expect(workspaces.length).toBeGreaterThan(0);

    // Una colección con 400 tarjetas: son varios lotes de 150.
    const space = await createSpace('Lote', workspaces[0]!.id);
    const list = await createList(space.id, 'Muchas');

    const inputs = Array.from({ length: 400 }, (_, index) => ({
      url: `https://ejemplo.com/pagina-${index}`,
      title: `Página ${index}`,
    }));

    for (let index = 0; index < inputs.length; index += 100) {
      await addCards(list.id, inputs.slice(index, index + 100));
    }

    const outcome = await syncConnection({ ...connection, cursor: 0 });
    expect(outcome.pushed).toBeGreaterThanOrEqual(400);
    expect(outcome.rejected).toBe(0);
  });
});
