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
  /**
   * Hay cambios locales sin subir. Lo pone `touch()` y lo limpia el sync.
   * No se indexa ni viaja al servidor.
   */
  dirty?: boolean;
}

/**
 * Mesa de trabajo: el nivel más alto. Agrupa espacios y es lo que se comparte
 * con otras personas (familia, equipo) cuando exista el servidor.
 */
export interface Workspace extends Syncable {
  /** Conexión de la que vino, o null si es solo local. */
  connectionId?: string | null;
  name: string;
  /** Color del logo; si es null se deriva del nombre. */
  color?: string | null;
  /** Logo como data URL (256 px máx). */
  logo?: string | null;
  position: number;
  createdAt: number;
}

/**
 * Espacio: vive dentro de una mesa de trabajo. `personal` vive solo en el
 * navegador; `shared` siempre tiene servidor (fase 3).
 */
export interface Space extends Syncable {
  /** Mesa de trabajo a la que pertenece. */
  workspaceId: string;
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

/**
 * Nota libre dentro de una colección.
 *
 * No es una pestaña: no tiene URL ni se abre en el navegador, y se escribe en
 * su propio editor sin salir del tablero. El cuerpo va en Markdown.
 */
export interface Note extends Syncable {
  spaceId: string;
  listId: string;
  title: string;
  /** Cuerpo en Markdown. Puede quedar vacío. */
  body: string;
  position: number;
  createdAt: number;
}

/**
 * Etiqueta: **privada de quien la creó**. `ownerId` null = usuario local.
 * Cuando haya servidor, las etiquetas de otras personas no se listan.
 */
export interface Label extends Syncable {
  /**
   * La etiqueta es de la **mesa de trabajo**, no de un espacio: la misma
   * etiqueta sirve en cualquier espacio y se ve en todos (ADR-060).
   */
  workspaceId: string;
  ownerId: string | null;
  name: string;
  color: string | null;
  position: number;
  createdAt: number;
}

/** Título visible de una tarjeta. */
export function cardTitle(card: Card): string {
  return card.customTitle?.trim() || card.title?.trim() || card.url;
}

/** Título visible de una nota. */
export function noteTitle(note: Note): string {
  return note.title.trim() || 'Sin título';
}
