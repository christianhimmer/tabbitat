import type { DragEvent } from 'react';
import type { ListSummary } from '@/db/repo';
import { cardTitle, type ListKind, type TabList } from '@/db/types';
import { getDragTab, hasDragTab, type DragTab } from '@/lib/drag';
import { Favicon } from './Favicon';

interface Props {
  lists: TabList[];
  summaries: Record<string, ListSummary>;
  kind: ListKind;
  /** Hay una pestaña arrastrándose: se resaltan todas las zonas de destino. */
  dragging: boolean;
  onOpen: (list: TabList) => void;
  onDelete: (list: TabList) => void;
  onOpenAll: (list: TabList) => void;
  onRestore: (list: TabList) => void;
  onDropTab: (list: TabList, tab: DragTab) => void;
  onCreate: () => void;
}

const EMPTY_SUMMARY: ListSummary = { count: 0, preview: [] };

/**
 * Tablero de colecciones (o sesiones) como tarjetas con vista previa.
 * Cada tarjeta es zona de destino: soltar una pestaña abierta la guarda ahí.
 */
export function CollectionGrid({
  lists,
  summaries,
  kind,
  dragging,
  onOpen,
  onDelete,
  onOpenAll,
  onRestore,
  onDropTab,
  onCreate,
}: Props) {
  const isSession = kind === 'session';

  const handleDrop = (event: DragEvent, list: TabList) => {
    event.preventDefault();
    event.stopPropagation();
    const tab = getDragTab(event);
    if (tab) onDropTab(list, tab);
  };

  return (
    <div className="collection-grid">
      {lists.map((list) => {
        const summary = summaries[list.id] ?? EMPTY_SUMMARY;
        const [first] = summary.preview;

        return (
          <article
            key={list.id}
            className={`collection-card${dragging ? ' is-dropzone' : ''}`}
            onClick={() => onOpen(list)}
            onDragOver={(event) => {
              if (!hasDragTab(event)) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = 'copy';
            }}
            onDrop={(event) => handleDrop(event, list)}
          >
            <div className="collection-cover">
              {summary.preview.length === 0 ? (
                <span className="collection-cover-empty" aria-hidden="true">
                  {isSession ? '◫' : '+'}
                </span>
              ) : (
                summary.preview.map((card) => (
                  <Favicon key={card.id} url={card.url} favIconUrl={card.favIconUrl} size={20} />
                ))
              )}
            </div>

            <h3 className="collection-name">{list.name}</h3>

            <p className="collection-sub">
              {summary.count} {summary.count === 1 ? 'pestaña' : 'pestañas'}
            </p>

            {first && <p className="collection-sample">{cardTitle(first)}</p>}

            <div className="collection-actions">
              <button
                type="button"
                className="ghost-icon"
                title={isSession ? 'Restaurar en ventana nueva' : 'Abrir todas'}
                onClick={(event) => {
                  event.stopPropagation();
                  if (isSession) onRestore(list);
                  else onOpenAll(list);
                }}
              >
                {isSession ? '◫' : '↗'}
              </button>
              <button
                type="button"
                className="ghost-icon danger"
                title={isSession ? 'Borrar sesión' : 'Borrar colección'}
                onClick={(event) => {
                  event.stopPropagation();
                  onDelete(list);
                }}
              >
                ✕
              </button>
            </div>
          </article>
        );
      })}

      <button type="button" className="collection-card is-new" onClick={onCreate}>
        <span className="collection-cover-empty" aria-hidden="true">
          +
        </span>
        <h3 className="collection-name">{isSession ? 'Guardar ventana' : 'Nueva colección'}</h3>
        <p className="collection-sub">{isSession ? 'Foto de esta ventana' : 'Agrupa tus pestañas'}</p>
      </button>
    </div>
  );
}
