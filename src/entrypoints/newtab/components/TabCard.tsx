import { cardTitle, type Card } from '@/db/types';
import { hostOf } from '@/lib/url';
import type { DragEvent } from 'react';
import { Favicon } from './Favicon';

interface Props {
  card: Card;
  /** Nombre de la colección donde vive, para los resultados de búsqueda. */
  listName?: string;
  /** Si se pasa, la tarjeta se puede arrastrar a otra colección. */
  onDragStart?: (event: DragEvent, card: Card) => void;
  onOpen: (card: Card) => void;
  onDelete: (card: Card) => void;
  onEdit: (card: Card) => void;
}

/** Tarjeta de una pestaña guardada: título arriba, dominio o nota abajo. */
export function TabCard({ card, listName, onDragStart, onOpen, onDelete, onEdit }: Props) {
  const host = hostOf(card.url);
  const foot = card.note ?? host;

  return (
    <article
      className="tab-card"
      role="link"
      tabIndex={0}
      draggable={onDragStart !== undefined}
      onDragStart={
        onDragStart
          ? (event) => {
              event.dataTransfer.effectAllowed = 'move';
              onDragStart(event, card);
            }
          : undefined
      }
      onClick={() => onOpen(card)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpen(card);
        }
      }}
    >
      <div className="tab-card-top">
        <Favicon url={card.url} favIconUrl={card.favIconUrl} size={20} />
        <span className="tab-card-title">{cardTitle(card)}</span>
        <button
          type="button"
          className="ghost-icon"
          title="Editar título y nota"
          onClick={(event) => {
            event.stopPropagation();
            onEdit(card);
          }}
        >
          ✎
        </button>
        <button
          type="button"
          className="ghost-icon"
          title="Quitar de la colección"
          onClick={(event) => {
            event.stopPropagation();
            onDelete(card);
          }}
        >
          ×
        </button>
      </div>

      <div className="tab-card-foot">
        <span className={`tab-card-sub${card.note ? ' is-note' : ''}`}>{foot}</span>
        {listName && <span className="tab-card-list">{listName}</span>}
      </div>
    </article>
  );
}
