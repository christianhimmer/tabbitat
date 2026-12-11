import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db';
import {
  createList,
  createNote,
  createSpace,
  deleteList,
  deleteNote,
  deleteSpace,
  ensureDefaultSpace,
  listNotes,
  mergeLists,
  moveListToSpace,
  notesByList,
  searchNotes,
  updateNote,
} from './repo';
import type { Space } from './types';

beforeEach(async () => {
  await db.delete();
  await db.open();
});

async function setup(): Promise<{ space: Space; listId: string }> {
  const space = await ensureDefaultSpace();
  const list = await createList(space.id, 'Notas');
  return { space, listId: list.id };
}

describe('notas', () => {
  it('crea una nota al final de la colección y la lista', async () => {
    const { listId } = await setup();
    const first = await createNote(listId, { title: 'Primera', body: '# Hola' });
    const second = await createNote(listId);

    expect(first?.title).toBe('Primera');
    expect(first?.body).toBe('# Hola');
    expect(second!.position).toBeGreaterThan(first!.position);

    const notes = await listNotes(listId);
    expect(notes.map((note) => note.id)).toEqual([first!.id, second!.id]);
  });

  it('no crea notas en una colección que no existe', async () => {
    expect(await createNote('no-existe')).toBeNull();
  });

  it('edita título y cuerpo y mueve la marca de tiempo', async () => {
    const { listId } = await setup();
    const note = await createNote(listId, { title: 'Antes' });

    await updateNote(note!.id, { title: 'Después', body: 'contenido' });

    const [row] = await listNotes(listId);
    expect(row?.title).toBe('Después');
    expect(row?.body).toBe('contenido');
    expect(row!.updatedAt).toBeGreaterThanOrEqual(note!.updatedAt);
  });

  it('borra con tombstone, sin dejar rastro visible', async () => {
    const { listId } = await setup();
    const note = await createNote(listId, { title: 'Fuera' });

    await deleteNote(note!.id);

    expect(await listNotes(listId)).toHaveLength(0);
    const raw = await db.notes.get(note!.id);
    expect(raw?.deletedAt).toBeTypeOf('number');
  });

  it('agrupa por colección dentro del espacio', async () => {
    const { space, listId } = await setup();
    const other = await createList(space.id, 'Otra');
    await createNote(listId, { title: 'A' });
    await createNote(other.id, { title: 'B' });

    const grouped = await notesByList(space.id);
    expect(grouped[listId]).toHaveLength(1);
    expect(grouped[other.id]).toHaveLength(1);
  });

  it('borra las notas al borrar su colección', async () => {
    const { listId } = await setup();
    const note = await createNote(listId, { title: 'Se va' });

    await deleteList(listId);

    expect(await listNotes(listId)).toHaveLength(0);
    const raw = await db.notes.get(note!.id);
    expect(raw?.deletedAt).toBeTypeOf('number');
  });

  it('borra las notas al borrar su espacio', async () => {
    const { space, listId } = await setup();
    const note = await createNote(listId, { title: 'Se va' });

    // Hace falta otro espacio en la mesa para poder borrar este.
    await createSpace('Otro', space.workspaceId);
    expect(await deleteSpace(space.id)).toBe(true);

    const raw = await db.notes.get(note!.id);
    expect(raw?.deletedAt).toBeTypeOf('number');
  });

  it('las notas acompañan a la colección al cambiar de espacio', async () => {
    const { space, listId } = await setup();
    const note = await createNote(listId);
    const target = await createSpace('Destino', space.workspaceId);

    await moveListToSpace(listId, target.id);

    const moved = await db.notes.get(note!.id);
    expect(moved?.spaceId).toBe(target.id);
  });

  it('fusiona las notas al fusionar colecciones', async () => {
    const { space, listId } = await setup();
    const target = await createList(space.id, 'Destino');
    const note = await createNote(listId, { title: 'Viajera' });

    await mergeLists(listId, target.id);

    const [merged] = await listNotes(target.id);
    expect(merged?.id).toBe(note!.id);
  });

  it('busca en el título y el cuerpo', async () => {
    const { space, listId } = await setup();
    await createNote(listId, { title: 'Receta', body: 'harina y agua' });
    await createNote(listId, { title: 'Otra', body: 'nada que ver' });

    const byTitle = await searchNotes(space.id, 'receta');
    expect(byTitle).toHaveLength(1);

    const byBody = await searchNotes(space.id, 'harina');
    expect(byBody).toHaveLength(1);
    expect(byBody[0]?.title).toBe('Receta');
  });
});
