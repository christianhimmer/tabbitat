import { useEffect, useState, type DragEvent } from 'react';
import type { Card, TabList } from '@/db/types';
import { getDragTab, hasDragTab, type DragTab } from '@/lib/drag';
import { TabCard } from './TabCard';

interface Props {
  list: TabList;
  cards: Card[];
  dragging: boolean;
  onBack: () => void;
  onRename: (name: string) => void;
  onOpenCard: (card: Card) => void;
  onDeleteCard: (card: Card) => void;
  onOpenAll: () => void;
  onRestore: () => void;
  onSaveCurrent: () => void;
  onDelete: () => void;
  onDropTab: (tab: DragTab) => void;
}

/** Vista de una colección o sesión: sus pestañas y las acciones de la lista. */
export function CollectionDetail({
  list,
  cards,
  dragging,
  onBack,
  onRename,
  onOpenCard,
  onDeleteCard,
  onOpenAll,
  onRestore,
  onSaveCurrent,
  onDelete,
  onDropTab,
}: Props) {
  const isSession = list.kind === 'session';
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(list.name);

  useEffect(() => {
    setDraft(list.name);
    setEditing(false);
  }, [list.id, list.name]);

  const commit = () => {
    const trimmed = draft.trim();
    setEditing(false);
    if (trimmed && trimmed !== list.name) onRename(trimmed);
  };

  const handleDrop = (event: DragEvent) => {
    event.preventDefault();
    const tab = getDragTab(event);
    if (tab) onDropTab(tab);
  };

  return (
    <div
      className={`detail${dragging ? ' is-dropzone' : ''}`}
      onDragOver={(event) => {
        if (!hasDragTab(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
      }}
      onDrop={handleDrop}
    >
      <div className="detail-head">
        <button type="button" className="ghost-icon" title="Volver" onClick={onBack}>
          ‹
        </button>

        {editing ? (
          <input
            autoFocus
            className="detail-rename"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={commit}
            onKeyDown={(event) => {
              if (event.key === 'Enter') commit();
              if (event.key === 'Escape') {
                setDraft(list.name);
                setEditing(false);
              }
            }}
          />
        ) : (
          <h1 className="detail-title" onDoubleClick={() => setEditing(true)} title="Doble clic para renombrar">
            {list.name}
          </h1>
        )}

        <span className="detail-count">
          {cards.length} {cards.length === 1 ? 'pestaña' : 'pestañas'}
        </span>

        <div className="detail-actions">
          <button type="button" className="button ghost" onClick={onSaveCurrent}>
            Guardar pestaña actual
          </button>
          <button type="button" className="button" onClick={isSession ? onRestore : onOpenAll} disabled={cards.length === 0}>
            {isSession ? 'Restaurar ventana' : 'Abrir todas'}
          </button>
          <button type="button" className="button ghost danger" onClick={onDelete}>
            Borrar
          </button>
        </div>
      </div>

      {cards.length === 0 ? (
        <div className="empty">
          <p className="empty-title">{isSession ? 'Sesión vacía' : 'Colección vacía'}</p>
          <p className="empty-text">
            Arrastra pestañas desde el panel derecho. En una colección también puedes usar “Guardar pestaña”.
          </p>
        </div>
      ) : (
        <div className="tabs-grid">
          {cards.map((card) => (
            <TabCard key={card.id} card={card} onOpen={onOpenCard} onDelete={onDeleteCard} />
          ))}
        </div>
      )}

      {cards.length > 0 && (
        <p className="detail-hint">Suelta aquí más pestañas para añadirlas a esta {isSession ? 'sesión' : 'colección'}.</p>
      )}
    </div>
  );
}
