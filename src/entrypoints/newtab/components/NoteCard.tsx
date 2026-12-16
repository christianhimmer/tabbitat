import type { DragEvent } from 'react';
import { noteTitle, type Note } from '@/db/types';
import { stripMarkdown } from '@/lib/markdown';
import { TrashIcon } from './icons';

interface Props {
  note: Note;
  /** Nombre de la colección, para los resultados de búsqueda. */
  listName?: string;
  /** Nombre del espacio, para los resultados de búsqueda. */
  spaceName?: string;
  onOpen: (note: Note) => void;
  onDelete: (note: Note) => void;
  /** Si se pasa, la nota se puede arrastrar (misma mecánica que las pestañas). */
  onDragStart?: (event: DragEvent, note: Note) => void;
}

/** Texto corto del cuerpo, para el pie de la tarjeta. */
function excerpt(body: string, max = 160): string {
  const flat = stripMarkdown(body).replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  return `${flat.slice(0, max).trimEnd()}…`;
}

/** Tarjeta de una nota: título y primeras palabras del cuerpo. */
export function NoteCard({ note, listName, spaceName, onOpen, onDelete, onDragStart }: Props) {
  const text = excerpt(note.body);

  return (
    <article
      className="tab-card note-card"
      role="button"
      tabIndex={0}
      draggable={onDragStart !== undefined}
      onDragStart={
        onDragStart
          ? (event) => {
              event.dataTransfer.effectAllowed = 'move';
              onDragStart(event, note);
            }
          : undefined
      }
      onClick={() => onOpen(note)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpen(note);
        }
      }}
    >
      <div className="tab-card-top">
        <span className="note-glyph" aria-hidden="true">
          📝
        </span>
        <span className="tab-card-title">{noteTitle(note)}</span>
        <button
          type="button"
          className="ghost-icon danger tab-trash"
          title="Quitar la nota"
          onClick={(event) => {
            event.stopPropagation();
            onDelete(note);
          }}
        >
          <TrashIcon />
        </button>
      </div>

      <div className="tab-card-foot">
        {text ? <span className="tab-card-sub note-excerpt">{text}</span> : <span className="tab-card-sub">Nota vacía</span>}
        {(spaceName || listName) && (
          <span className="tab-card-list">
            {[spaceName, listName].filter(Boolean).join(' · ')}
          </span>
        )}
      </div>
    </article>
  );
}
