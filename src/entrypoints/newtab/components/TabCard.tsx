import { cardTitle, type Card } from '@/db/types';
import { hostOf } from '@/lib/url';
import { Favicon } from './Favicon';

interface Props {
  card: Card;
  /** Nombre de la colección donde vive, para los resultados de búsqueda. */
  listName?: string;
  onOpen: (card: Card) => void;
  onDelete: (card: Card) => void;
}

/** Tarjeta de una pestaña guardada. */
export function TabCard({ card, listName, onOpen, onDelete }: Props) {
  const host = hostOf(card.url);

  return (
    <div
      className="tab-card"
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
      <div className="tab-card-top">
        <Favicon url={card.url} favIconUrl={card.favIconUrl} size={22} />
        <span className="tab-card-title">{cardTitle(card)}</span>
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

      <span className="tab-card-host">{host || card.url}</span>

      {card.note && <p className="tab-card-note">{card.note}</p>}
      {listName && <span className="tab-card-list">{listName}</span>}
    </div>
  );
}
