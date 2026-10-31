/**
 * Arrastrar y soltar pestañas abiertas sobre una colección.
 *
 * El `dataTransfer` lleva un JSON propio bajo un MIME propio, así que un
 * drop accidental de texto desde otra app no guarda basura. `text/plain` va
 * como respaldo para que el gesto se vea correcto.
 */

import type { DragEvent } from 'react';

export const TAB_MIME = 'application/x-tabbitat-tab';

export interface DragTab {
  url: string;
  title: string;
  favIconUrl: string | null;
}

export function setDragTab(event: DragEvent, tab: DragTab): void {
  event.dataTransfer.setData(TAB_MIME, JSON.stringify(tab));
  event.dataTransfer.setData('text/plain', tab.url);
  event.dataTransfer.effectAllowed = 'copy';
}

/**
 * En `dragover` no se puede leer el contenido, solo los tipos. Eso basta para
 * saber si vale la pena resaltar la zona de destino.
 */
export function hasDragTab(event: DragEvent): boolean {
  return Array.from(event.dataTransfer.types).includes(TAB_MIME);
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
