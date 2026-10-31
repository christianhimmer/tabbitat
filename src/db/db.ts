import Dexie, { type EntityTable } from 'dexie';
import type { Card, Label, Space, TabList } from './types';

/** Fila de la tabla `meta`: ajustes simples y cursores de sync. */
export interface MetaRow {
  key: string;
  value: unknown;
}

class TabbitatDB extends Dexie {
  spaces!: EntityTable<Space, 'id'>;
  lists!: EntityTable<TabList, 'id'>;
  cards!: EntityTable<Card, 'id'>;
  labels!: EntityTable<Label, 'id'>;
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
  }
}

export const db = new TabbitatDB();

export type { TabbitatDB };
