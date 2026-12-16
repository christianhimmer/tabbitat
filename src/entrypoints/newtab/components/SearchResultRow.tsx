import { cardTitle, type Card } from '@/db/types';
import { hostOf } from '@/lib/url';
import { renderMarkdown } from '@/lib/markdown';
import { ArrowRightIcon, ExternalIcon, TrashIcon } from './icons';
import { Favicon } from './Favicon';

interface Props {
  card: Card;
  /** Nombre de la colección donde vive la pestaña. */
  listName: string;
  /** Color de esa colección, para el punto junto al nombre. */
  listColor: string | null;
  /** Espacio al que pertenece la colección (visible en búsqueda y duplicados). */
  spaceName?: string;
  /** Color del espacio, para su punto. */
  spaceColor?: string | null;
  /** Etiquetas de esta pestaña, con su color. */
  tags?: Array<{ name: string; color: string }>;
  selected: boolean;
  onSelect: (card: Card) => void;
  onOpen: (card: Card) => void;
  /** Abrir siempre en una pestaña nueva del navegador. */
  onOpenNew: (card: Card) => void;
  /** Salir de la búsqueda e ir a la colección donde está. */
  onJump: (card: Card) => void;
  onDelete: (card: Card) => void;
}

/**
 * Resultado de búsqueda en forma de fila: la colección siempre a la vista y,
 * al pasar el ratón, ir a la colección, abrir en pestaña nueva o quitar.
 */
export function SearchResultRow({
  card,
  listName,
  listColor,
  spaceName,
  spaceColor,
  tags = [],
  selected,
  onSelect,
  onOpen,
  onOpenNew,
  onJump,
  onDelete,
}: Props) {
  const host = hostOf(card.url);

  return (
    <article
      className={`search-row${selected ? ' is-selected' : ''}`}
      role="link"
      tabIndex={0}
      onClick={() => onOpen(card)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpen(card);
        }
      }}
    >
      <span className="search-row-check-wrap">
        <Favicon url={card.url} favIconUrl={card.favIconUrl} size={20} />
        <button
          type="button"
          className={`tab-check${selected ? ' is-checked' : ''}`}
          title={selected ? 'Quitar de la selección' : 'Seleccionar'}
          aria-pressed={selected}
          onClick={(event) => {
            event.stopPropagation();
            onSelect(card);
          }}
        />
      </span>

      <div className="search-row-main">
        <span className="search-row-title">{cardTitle(card)}</span>
        {card.note ? (
          <span
            className="search-row-sub is-note is-markdown"
            dangerouslySetInnerHTML={{ __html: renderMarkdown(card.note) }}
          />
        ) : (
          <span className="search-row-sub">{host}</span>
        )}
      </div>

      {tags.length > 0 && (
        <span className="search-row-tags">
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

      {spaceName && (
        <span className="search-row-space" title={`Espacio «${spaceName}»`}>
          <span
            className="search-row-list-dot"
            style={{ background: spaceColor ?? 'var(--accent)' }}
            aria-hidden="true"
          />
          {spaceName}
        </span>
      )}

      <button
        type="button"
        className="search-row-list"
        title={
          spaceName
            ? `Ir a la colección «${listName}» en el espacio «${spaceName}»`
            : `Ir a la colección «${listName}»`
        }
        onClick={(event) => {
          event.stopPropagation();
          onJump(card);
        }}
      >
        <span
          className="search-row-list-dot"
          style={{ background: listColor ?? 'var(--accent)' }}
          aria-hidden="true"
        />
        {listName}
      </button>

      <span className="search-row-actions">
        <button
          type="button"
          className="ghost-icon"
          title={spaceName ? `Ir a la colección «${listName}» en el espacio «${spaceName}»` : `Ir a la colección «${listName}»`}
          onClick={(event) => {
            event.stopPropagation();
            onJump(card);
          }}
        >
          <ArrowRightIcon />
        </button>
        <button
          type="button"
          className="ghost-icon"
          title="Abrir en una pestaña nueva"
          onClick={(event) => {
            event.stopPropagation();
            onOpenNew(card);
          }}
        >
          <ExternalIcon />
        </button>
        <button
          type="button"
          className="ghost-icon danger"
          title="Quitar de la colección"
          onClick={(event) => {
            event.stopPropagation();
            onDelete(card);
          }}
        >
          <TrashIcon />
        </button>
      </span>
    </article>
  );
}
