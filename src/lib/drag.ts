/**
 * Arrastrar y soltar pestañas abiertas sobre una colección.
 *
 * El `dataTransfer` lleva un JSON propio bajo un MIME propio, así que un
 * drop accidental de texto desde otra app no guarda basura. `text/plain` va
 * como respaldo para que el gesto se vea correcto.
 */

import type { DragEvent } from 'react';

export const TAB_MIME = 'application/x-tabbitat-tab';
export const CARD_MIME = 'application/x-tabbitat-card';
export const LIST_MIME = 'application/x-tabbitat-list';

export interface DragTab {
  url: string;
  title: string;
  favIconUrl: string | null;
}

/** Pestaña ya guardada que se mueve entre colecciones. */
export interface DragCard {
  id: string;
  listId: string;
}

/** Colección que se reordena o se fusiona con otra. */
export interface DragList {
  id: string;
}

export function setDragList(event: DragEvent, list: DragList): void {
  event.dataTransfer.setData(LIST_MIME, JSON.stringify(list));
  event.dataTransfer.effectAllowed = 'move';
}

export function hasDragList(event: DragEvent): boolean {
  return Array.from(event.dataTransfer.types).includes(LIST_MIME);
}

export function getDragList(event: DragEvent): DragList | null {
  const raw = event.dataTransfer.getData(LIST_MIME);
  if (!raw) return null;

  try {
    const data = JSON.parse(raw) as Partial<DragList>;
    if (typeof data.id !== 'string' || data.id === '') return null;
    return { id: data.id };
  } catch {
    return null;
  }
}

export function setDragTab(event: DragEvent, tab: DragTab): void {
  event.dataTransfer.setData(TAB_MIME, JSON.stringify(tab));
  event.dataTransfer.setData('text/plain', tab.url);
  event.dataTransfer.effectAllowed = 'copy';
}

export function setDragCard(event: DragEvent, card: DragCard): void {
  event.dataTransfer.setData(CARD_MIME, JSON.stringify(card));
  event.dataTransfer.effectAllowed = 'move';
}

/**
 * En `dragover` no se puede leer el contenido, solo los tipos. Eso basta para
 * saber si vale la pena resaltar la zona de destino.
 */
export function hasDragTab(event: DragEvent): boolean {
  return Array.from(event.dataTransfer.types).includes(TAB_MIME);
}

export function hasDragCard(event: DragEvent): boolean {
  return Array.from(event.dataTransfer.types).includes(CARD_MIME);
}

export function getDragTab(event: DragEvent): DragTab | null {
  const raw = event.dataTransfer.getData(TAB_MIME);
  if (!raw) return null;

  try {
    const data = JSON.parse(raw) as Partial<DragTab>;
    if (typeof data.url !== 'string' || data.url === '') return null;
    return {
      url: data.url,
      title: typeof data.title === 'string' ? data.title : data.url,
      favIconUrl: typeof data.favIconUrl === 'string' ? data.favIconUrl : null,
    };
  } catch {
    return null;
  }
}

export function getDragCard(event: DragEvent): DragCard | null {
  const raw = event.dataTransfer.getData(CARD_MIME);
  if (!raw) return null;

  try {
    const data = JSON.parse(raw) as Partial<DragCard>;
    if (typeof data.id !== 'string' || typeof data.listId !== 'string') return null;
    return { id: data.id, listId: data.listId };
  } catch {
    return null;
  }
}
