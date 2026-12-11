/**
 * Prueba de integración del cliente contra un servidor real.
 *
 * Se salta sola salvo que exista `TABBITAT_TEST_SERVER`, para no depender de
 * una red en la suite normal:
 *
 *   TABBITAT_TEST_SERVER=http://127.0.0.1:8796 \
 *   TABBITAT_TEST_EMAIL=admin@test.com \
 *   TABBITAT_TEST_PASSWORD=clave12345 \
 *   npx vitest run src/sync/integration.test.ts --testTimeout=30000
 *
 * Usar un servidor **recién creado**: las pruebas van acumulando datos y
 * asumen una base limpia.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '@/db/db';
import {
  addCards,
  createList,
  createNote,
  createSpace,
  createWorkspaceFromServer,
  listCards,
  listLists,
  listNotes,
  listSpaces,
  listWorkspaces,
  updateWorkspace,
} from '@/db/repo';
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

  it('sube y baja las notas de una colección', async () => {
    const info = await server.info(BASE!);
    const auth = await server.login(BASE!, EMAIL, PASSWORD);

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

    const first = await syncConnection(connection);
    const workspace = (await db.workspaces.toArray()).find(
      (row) => row.connectionId === 'test-conn',
    );
    expect(workspace).toBeTruthy();

    const space = await createSpace('Espacio con notas', workspace!.id);
    const list = await createList(space.id, 'Notas de prueba');
    await createNote(list.id, { title: 'Receta', body: '## Ingredientes\n- harina\n- agua' });

    const pushed = await syncConnection({ ...connection, cursor: first.cursor });
    expect(pushed.rejected).toBe(0);

    // Base nueva desde cero: la nota tiene que volver con su cuerpo.
    await db.delete();
    await db.open();
    await syncConnection({ ...connection, cursor: 0 });

    const localSpace = (await listSpaces()).find((row) => row.name === 'Espacio con notas');
    expect(localSpace).toBeTruthy();
    const localList = (await listLists(localSpace!.id)).find(
      (row) => row.name === 'Notas de prueba',
    );
    expect(localList).toBeTruthy();

    const notes = await listNotes(localList!.id);
    expect(notes.map((note) => note.title)).toEqual(['Receta']);
    expect(notes[0]?.body).toContain('harina');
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

  it('se recupera si el servidor no tiene la mesa que existe en local', async () => {
    const info = await server.info(BASE!);
    const auth = await server.login(BASE!, EMAIL, PASSWORD);

    const connection: Connection = {
      id: 'test-huerfana',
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

    // Mesa que vive solo en este navegador: el servidor no la conoce (es el
    // caso del servidor vaciado o recreado sin la base de datos).
    const orphanId = 'mesa-solo-local-0001';
    await createWorkspaceFromServer(orphanId, 'Mesa huérfana', connection.id);

    const space = await createSpace('Espacio huérfano', orphanId);
    const list = await createList(space.id, 'Colección huérfana');
    await addCards(list.id, [{ url: 'https://ejemplo.com/huerfana', title: 'Huérfana' }]);

    // Todas las filas están pendientes y la mesa no existe en el servidor.
    const outcome = await syncConnection(connection);

    expect(outcome.rejected, `motivo: ${outcome.reason}`).toBe(0);
    expect(outcome.pushed).toBeGreaterThanOrEqual(4);

    // El servidor ya la conoce y la baja: la mesa local queda confirmada.
    const remote = await server.workspaces(BASE!, auth.token);
    expect(remote.workspaces.map((row) => row.id)).toContain(orphanId);

    const local = await listWorkspaces();
    expect(local.find((row) => row.id === orphanId)?.dirty).toBe(false);

    const again = await syncConnection({ ...connection, cursor: 0 });
    expect(again.rejected).toBe(0);
  });

  it('vuelve a subir una mesa entera aunque ya se diera por sincronizada', async () => {
    const info = await server.info(BASE!);
    const auth = await server.login(BASE!, EMAIL, PASSWORD);

    const connection: Connection = {
      id: 'test-recuperar',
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

    // Mesa con datos que ya constan como sincronizados (el caso típico: se
    // vació el servidor y aquí todo está marcado como enviado).
    const orphanId = 'mesa-solo-local-0002';
    await createWorkspaceFromServer(orphanId, 'Mesa recuperada', connection.id);
    const space = await createSpace('Espacio recuperado', orphanId);
    const list = await createList(space.id, 'Colección recuperada');
    await addCards(list.id, [{ url: 'https://ejemplo.com/recuperada', title: 'Recuperada' }]);

    await db.workspaces.update(orphanId, { dirty: false });
    await db.spaces.update(space.id, { dirty: false });
    await db.lists.update(list.id, { dirty: false });
    const [card] = await listCards(list.id);
    await db.cards.update(card!.id, { dirty: false });

    const outcome = await syncConnection(connection);
    expect(outcome.rejected, `motivo: ${outcome.reason}`).toBe(0);
    expect(outcome.pushed).toBeGreaterThanOrEqual(4);

    // El servidor ya tiene la tarjeta: se comprueba desde un cliente limpio.
    await db.delete();
    await db.open();
    const restored = await syncConnection(connection);
    expect(restored.pulled).toBeGreaterThan(0);

    const cards = await listCards(list.id);
    expect(cards.map((row) => row.url)).toContain('https://ejemplo.com/recuperada');
  });

  it('renombrar una mesa se guarda en el servidor', async () => {
    const info = await server.info(BASE!);
    const auth = await server.login(BASE!, EMAIL, PASSWORD);

    const connection: Connection = {
      id: 'test-renombrar',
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
    const [workspace] = (await db.workspaces.toArray()).filter(
      (row) => row.connectionId === 'test-renombrar',
    );
    expect(workspace).toBeTruthy();

    await updateWorkspace(workspace!.id, { name: 'Mesa renombrada' });

    const outcome = await syncConnection(connection);
    expect(outcome.rejected, `motivo: ${outcome.reason} ${outcome.rejectMessage ?? ''}`).toBe(0);
    expect(outcome.pushed).toBeGreaterThanOrEqual(1);

    // El servidor ya tiene el nombre nuevo.
    const remote = await server.workspaces(BASE!, auth.token);
    expect(remote.workspaces.map((row) => row.name)).toContain('Mesa renombrada');
  });

  it('el perfil (nombre y color) viaja con la cuenta', async () => {
    const auth = await server.login(BASE!, EMAIL, PASSWORD);

    await server.updateProfile(BASE!, auth.token, {
      name: 'Chakaleitor',
      avatarColor: '#4c8bf5',
      avatarImage: null,
    });

    // Un navegador nuevo: base vacía y conexión desde cero.
    await db.delete();
    await db.open();

    const connection: Connection = {
      id: 'test-perfil',
      serverUrl: BASE!,
      serverName: 'Test',
      token: auth.token,
      userId: auth.user.id,
      email: auth.user.email,
      isAdmin: true,
      cursor: 0,
      lastSyncAt: null,
      createdAt: Date.now(),
    };

    const outcome = await syncConnection(connection);
    expect(outcome.me?.name).toBe('Chakaleitor');
    expect(outcome.me?.avatarColor).toBe('#4c8bf5');
    expect(outcome.me?.profileUpdatedAt).toBeGreaterThan(0);

    // Y el perfil completo (con la foto) se puede pedir aparte.
    const me = await server.me(BASE!, auth.token);
    expect(me.user.name).toBe('Chakaleitor');
    expect(me.user.avatar_color).toBe('#4c8bf5');
  });

  it('no reintenta eternamente una fila que el servidor ya tiene mejor', async () => {
    const info = await server.info(BASE!);
    const auth = await server.login(BASE!, EMAIL, PASSWORD);

    const connection: Connection = {
      id: 'test-vieja',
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
    const [workspace] = (await db.workspaces.toArray()).filter(
      (row) => row.connectionId === 'test-vieja',
    );
    const space = await createSpace('Espacio viejo', workspace!.id);
    const list = await createList(space.id, 'Colección vieja');
    await addCards(list.id, [{ url: 'https://ejemplo.com/vieja', title: 'Vieja' }]);

    await syncConnection(connection);

    // La misma fila vuelve a marcarse pendiente sin cambiar de versión: el
    // servidor la rechaza por "más vieja" (o igual) y no debe reintentarse.
    const [card] = await listCards(list.id);
    await db.cards.update(card!.id, { dirty: true });

    const second = await syncConnection(connection);
    expect(second.reason).toBe('older');

    const local = await db.cards.get(card!.id);
    expect(local?.dirty).toBe(false);

    const third = await syncConnection(connection);
    expect(third.pushed).toBe(0);
  });
});
