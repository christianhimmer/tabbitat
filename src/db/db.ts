import Dexie, { type EntityTable } from 'dexie';
import type { Card, Label, Note, Space, TabList, Workspace } from './types';

/** Fila de la tabla `meta`: ajustes simples y cursores de sync. */
export interface MetaRow {
  key: string;
  value: unknown;
}

class TabbitatDB extends Dexie {
  workspaces!: EntityTable<Workspace, 'id'>;
  spaces!: EntityTable<Space, 'id'>;
  lists!: EntityTable<TabList, 'id'>;
  cards!: EntityTable<Card, 'id'>;
  labels!: EntityTable<Label, 'id'>;
  notes!: EntityTable<Note, 'id'>;
  meta!: EntityTable<MetaRow, 'key'>;

  constructor() {
    super('tabbitat');

    // v1 — fase 1. Los índices con `spaceId` como primera columna son
    // obligatorios: toda consulta se filtra por espacio (ADR-003).
    this.version(1).stores({
      spaces: 'id, kind, serverSpaceId, position',
      lists: 'id, spaceId, position, [spaceId+kind], [spaceId+position]',
      cards: 'id, spaceId, listId, position, [listId+position], [spaceId+updatedAt]',
      labels: 'id, spaceId, [spaceId+name]',
      meta: 'key',
    });

    // v2 — mesas de trabajo por encima de los espacios, y etiquetas con dueño.
    this.version(2)
      .stores({
        workspaces: 'id, position',
        spaces: 'id, kind, serverSpaceId, position, workspaceId',
        lists: 'id, spaceId, position, [spaceId+kind], [spaceId+position]',
        cards: 'id, spaceId, listId, position, [listId+position], [spaceId+updatedAt]',
        labels: 'id, spaceId, ownerId, [spaceId+name]',
        meta: 'key',
      })
      .upgrade(async (tx) => {
        const now = Date.now();
        const workspaces = tx.table('workspaces');
        const spaces = tx.table('spaces');
        const labels = tx.table('labels');

        const existingSpaces = await spaces.toArray();
        const existingWorkspaces = await workspaces.count();

        let workspaceId: string | null = null;

        if (existingWorkspaces === 0) {
          workspaceId = crypto.randomUUID();
          await workspaces.add({
            id: workspaceId,
            name: existingSpaces.length > 0 ? 'Mi mesa de trabajo' : 'Mi mesa de trabajo',
            color: null,
            logo: null,
            position: 1000,
            createdAt: now,
            updatedAt: now,
            rev: crypto.randomUUID(),
            deletedAt: null,
          });
        } else {
          const [first] = await workspaces.toArray();
          workspaceId = first?.id ?? null;
        }

        if (workspaceId) {
          for (const space of existingSpaces) {
            if (!space.workspaceId) await spaces.update(space.id, { workspaceId });
          }
        }

        for (const label of await labels.toArray()) {
          if (label.ownerId === undefined) await labels.update(label.id, { ownerId: null });
        }
      });

    // v3 — las etiquetas dejan de pertenecer a un espacio y pasan a la mesa.
    // Ver ADR-060: la misma etiqueta sirve en cualquier espacio.
    this.version(3)
      .stores({
        workspaces: 'id, position',
        spaces: 'id, kind, serverSpaceId, position, workspaceId',
        lists: 'id, spaceId, position, [spaceId+kind], [spaceId+position]',
        cards: 'id, spaceId, listId, position, [listId+position], [spaceId+updatedAt]',
        labels: 'id, workspaceId, ownerId, [workspaceId+name]',
        meta: 'key',
      })
      .upgrade(async (tx) => {
        const labels = tx.table('labels');
        const spaces = tx.table('spaces');

        const workspaceOfSpace = new Map<string, string>();
        for (const space of await spaces.toArray()) {
          if (space.id && space.workspaceId) workspaceOfSpace.set(space.id, space.workspaceId);
        }

        for (const label of await labels.toArray()) {
          if (label.workspaceId) continue;

          const workspaceId = workspaceOfSpace.get(label.spaceId) ?? null;
          if (workspaceId) await labels.update(label.id, { workspaceId });
          else await labels.delete(label.id);
        }
      });

    // v4 — notas dentro de las colecciones. Tabla nueva, sin migrar datos.
    this.version(4).stores({
      workspaces: 'id, position',
      spaces: 'id, kind, serverSpaceId, position, workspaceId',
      lists: 'id, spaceId, position, [spaceId+kind], [spaceId+position]',
      cards: 'id, spaceId, listId, position, [listId+position], [spaceId+updatedAt]',
      labels: 'id, workspaceId, ownerId, [workspaceId+name]',
      notes: 'id, spaceId, listId, position, [listId+position], [spaceId+updatedAt]',
      meta: 'key',
    });
  }
}

export const db = new TabbitatDB();

// ---------------------------------------------------------------------------
// Aviso de escritura
//
// La sincronización no espera al reloj: se dispara cuando algo cambia de
// verdad. Se engancha en la capa `dbcore` para cubrir todas las escrituras
// (una sola vez, sea cual sea el repositorio que la haga).
// ---------------------------------------------------------------------------

const writeListeners = new Set<() => void>();
let middlewareInstalled = false;

function installWriteMiddleware(): void {
  if (middlewareInstalled) return;
  middlewareInstalled = true;

  db.use({
    stack: 'dbcore',
    name: 'tabbitat-aviso-escritura',
    create: (down) => ({
      ...down,
      table: (name: string) => {
        const table = down.table(name);

        // `meta` son preferencias y cursores de este navegador: no se suben a
        // ningún sitio, así que no tiene sentido avisar de que cambiaron.
        if (name === 'meta') return table;

        return {
          ...table,
          mutate: (request) => {
            const result = table.mutate(request);
            // El aviso va después de escribir; si falla la escritura, no hay
            // nada que sincronizar.
            void Promise.resolve(result).then(
              () => {
                for (const listener of writeListeners) listener();
              },
              () => undefined,
            );
            return result;
          },
        };
      },
    }),
  });
}

/** Avisa cada vez que se escribe en la base local. Devuelve la baja. */
export function onLocalWrite(listener: () => void): () => void {
  writeListeners.add(listener);
  return () => {
    writeListeners.delete(listener);
  };
}

// Se instala al cargar el módulo: Dexie solo tiene en cuenta el middleware que
// ya existe antes de abrir la base.
installWriteMiddleware();

export type { TabbitatDB };
