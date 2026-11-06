/**
 * Modelo de datos de Tabbitat.
 *
 * Regla de oro: toda entidad sincronizable lleva `updatedAt` + `rev` y se borra
 * con tombstone (`deletedAt`), nunca con un DELETE físico. Ver ADR-003.
 */

export type SpaceKind = 'personal' | 'shared';
export type ListKind = 'collection' | 'session';
export type MemberRole = 'owner' | 'editor' | 'viewer';

/** Campos comunes a toda entidad sincronizable. */
export interface Syncable {
  id: string;
  /** ms desde epoch. Base del merge last-write-wins. */
  updatedAt: number;
  /** uuid de la última escritura. Desempata cuando `updatedAt` coincide. */
  rev: string;
  /** Tombstone: null = viva, número = borrada en ese instante. */
  deletedAt: number | null;
}

/**
 * Espacio: contenedor raíz. `personal` vive solo en el navegador;
 * `shared` siempre tiene servidor (fase 3).
 */
export interface Space extends Syncable {
  name: string;
  kind: SpaceKind;
  /** Color elegido a mano; si es null se deriva del nombre. */
  color?: string | null;
  /** null mientras el espacio no esté ligado a una cuenta. */
  ownerId: string | null;
  /** null = no sincroniza. */
  serverUrl: string | null;
  serverSpaceId: string | null;
  position: number;
  createdAt: number;
}

/** Colección o sesión guardada. */
export interface TabList extends Syncable {
  spaceId: string;
  kind: ListKind;
  name: string;
  icon: string | null;
  color: string | null;
  position: number;
  createdAt: number;
}

/** Pestaña guardada. */
export interface Card extends Syncable {
  spaceId: string;
  listId: string;
  url: string;
  /** Título detectado al guardar. */
  title: string;
  /** Título puesto a mano por el usuario. Manda sobre `title`. */
  customTitle: string | null;
  favIconUrl: string | null;
  note: string | null;
  labelIds: string[];
  position: number;
  createdAt: number;
}

export interface Label extends Syncable {
  spaceId: string;
  name: string;
  color: string | null;
  position: number;
}

/** Título visible de una tarjeta. */
export function cardTitle(card: Card): string {
  return card.customTitle?.trim() || card.title?.trim() || card.url;
}
