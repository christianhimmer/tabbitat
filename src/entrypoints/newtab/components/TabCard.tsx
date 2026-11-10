import { cardTitle, type Card } from '@/db/types';
import { hostOf } from '@/lib/url';
import { renderMarkdown } from '@/lib/markdown';
import type { DragEvent } from 'react';
import { PencilIcon } from './icons';
import { Favicon } from './Favicon';

interface Props {
  card: Card;
  /** Nombre de la colección donde vive, para los resultados de búsqueda. */
  listName?: string;
  /** Etiquetas de esta pestaña, con su color. */
  tags?: Array<{ name: string; color: string }>;
  selected: boolean;
  /** Si se pasa, la tarjeta se puede arrastrar a otra colección. */
  onDragStart?: (event: DragEvent, card: Card) => void;
  onSelect: (card: Card) => void;
  onOpen: (card: Card) => void;
  onDelete: (card: Card) => void;
  onEdit: (card: Card) => void;
}

/** Tarjeta de una pestaña guardada: título arriba, dominio o nota abajo. */
export function TabCard({
  card,
  listName,
  tags = [],
  selected,
  onDragStart,
  onSelect,
  onOpen,
  onDelete,
  onEdit,
}: Props) {
  const host = hostOf(card.url);
  const foot = card.note ?? host;

  return (
    <article
      className={`tab-card${selected ? ' is-selected' : ''}`}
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
        <span className="tab-check-wrap">
          <Favicon url={card.url} favIconUrl={card.favIconUrl} size={20} />
          <button
            type="button"
            className="tab-check"
            title={selected ? 'Quitar de la selección' : 'Seleccionar'}
            aria-pressed={selected}
            onClick={(event) => {
              event.stopPropagation();
              onSelect(card);
            }}
          />
        </span>

        <span className="tab-card-title">{cardTitle(card)}</span>

        <button
          type="button"
          className="ghost-icon danger tab-trash"
          title="Quitar de la colección"
          onClick={(event) => {
            event.stopPropagation();
            onDelete(card);
          }}
        >
          <TrashIcon />
        </button>
      </div>

      <div className="tab-card-foot">
        {card.note ? (
          <span
            className="tab-card-sub is-note is-markdown"
            dangerouslySetInnerHTML={{ __html: renderMarkdown(card.note) }}
          />
        ) : (
          <span className="tab-card-sub">{foot}</span>
        )}
        {listName && <span className="tab-card-list">{listName}</span>}

        {tags.length > 0 && (
          <span className="tab-card-tags">
            {tags.slice(0, 2).map((tag) => (
              <span
                key={tag.name}
                className="tag-pill"
                style={{ background: `${tag.color}26`, color: tag.color }}
              >
                {tag.name}
              </span>
            ))}
            {tags.length > 2 && (
              <span className="tag-pill is-more" title={tags.map((tag) => tag.name).join(', ')}>
                +{tags.length - 2}
              </span>
            )}
          </span>
        )}
      </div>

      <button
        type="button"
        className="ghost-icon tab-edit"
        title="Editar título, nota y etiquetas"
        onClick={(event) => {
          event.stopPropagation();
          onEdit(card);
        }}
      >
        <PencilIcon />
      </button>
    </article>
  );
}

function TrashIcon() {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 7h16" />
      <path d="M10 4h4" />
      <path d="M6 7v12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7" />
      <path d="M10 11v6M14 11v6" />
    </svg>
  );
}
