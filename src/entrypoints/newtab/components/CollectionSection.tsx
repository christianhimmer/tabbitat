import { useEffect, useRef, useState, type DragEvent } from 'react';
import type { Card, Note, TabList } from '@/db/types';
import type { TabsView } from '@/db/uiState';
import {
  getDragCard,
  getDragList,
  getDragTab,
  hasDragCard,
  hasDragList,
  hasDragTab,
  setDragCard,
  setDragList,
  type DragTab,
} from '@/lib/drag';
import { COLOR_OPTIONS } from '@/lib/tabColors';
import { DotsIcon, OpenAllIcon, PlusIcon } from './icons';
import { NoteCard } from './NoteCard';
import { TabCard } from './TabCard';

interface Props {
  list: TabList;
  cards: Card[];
  /** Notas guardadas en esta colección. */
  notes: Note[];
  /** Cómo se dibujan las pestañas dentro. */
  view: TabsView;
  expanded: boolean;
  selected: boolean;
  onSelect: () => void;
  /** Ids de pestañas seleccionadas (la selección es global al espacio). */
  selectedCards: ReadonlySet<string>;
  /** id de etiqueta → { nombre, color }, para pintarlas en la tarjeta. */
  labelInfo: ReadonlyMap<string, { name: string; color: string }>;
  /** Hay una pestaña arrastrándose en este momento. */
  dragging: boolean;
  /** Se acaba de saltar aquí desde una búsqueda: se resalta un momento. */
  highlighted?: boolean;
  onToggle: () => void;
  onOpenCard: (card: Card) => void;
  onEditCard: (card: Card) => void;
  onSelectCard: (card: Card) => void;
  onDeleteCard: (card: Card) => void;
  onNewNote: () => void;
  onOpenNote: (note: Note) => void;
  onDeleteNote: (note: Note) => void;
  onOpenAll: () => void;
  onRestore: () => void;
  onSaveCurrent: () => void;
  onRename: (name: string) => void;
  onSort: () => void;
  onDelete: () => void;
  onColor: (color: string | null) => void;
  onDropTab: (tab: DragTab) => void;
  onDropCard: (cardId: string, index: number) => void;
  /** Suelta otra colección: antes, después o encima (fusión). */
  onDropList: (sourceId: string, zone: 'before' | 'after' | 'merge') => void;
}

/**
 * Una colección (o sesión) como sección desplegable: cabecera con el nombre y
 * el contador, acciones a la derecha y las pestañas dentro cuando se abre.
 */
export function CollectionSection({
  list,
  cards,
  notes,
  view,
  expanded,
  selected,
  onSelect,
  selectedCards,
  labelInfo,
  dragging,
  highlighted = false,
  onToggle,
  onOpenCard,
  onEditCard,
  onSelectCard,
  onDeleteCard,
  onNewNote,
  onOpenNote,
  onDeleteNote,
  onOpenAll,
  onRestore,
  onSaveCurrent,
  onRename,
  onSort,
  onDelete,
  onColor,
  onDropTab,
  onDropCard,
  onDropList,
}: Props) {
  const isSession = list.kind === 'session';
  const [menuOpen, setMenuOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(list.name);
  const [over, setOver] = useState(false);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [listZone, setListZone] = useState<'before' | 'after' | 'merge' | null>(null);
  const tools = useRef<HTMLDivElement>(null);

  // Cerrar el menú al hacer clic fuera.
  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: PointerEvent) => {
      if (!tools.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [menuOpen]);

  useEffect(() => setDraft(list.name), [list.name]);

  const commitRename = () => {
    const trimmed = draft.trim();
    setRenaming(false);
    if (trimmed && trimmed !== list.name) onRename(trimmed);
  };

  const run = (action: () => void) => {
    setMenuOpen(false);
    action();
  };

  const handleDrop = (event: DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    setOver(false);
    setDropIndex(null);

    const tab = getDragTab(event);
    if (tab) {
      onDropTab(tab);
      return;
    }

    const card = getDragCard(event);
    if (card) onDropCard(card.id, cards.length);
  };

  return (
    <section
      id={`list-${list.id}`}
      className={`collection${over ? ' is-over' : ''}${expanded ? ' is-open' : ''}${
        highlighted ? ' is-flash' : ''
      }${listZone ? ` is-drop-${listZone}` : ''}`}
      style={list.color ? { background: `${list.color}1f` } : undefined}
      onDragOver={(event) => {
        if (!hasDragTab(event) && !hasDragCard(event)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = hasDragCard(event) ? 'move' : 'copy';
        if (!over) setOver(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node)) {
          setOver(false);
          setDropIndex(null);
        }
      }}
      onDrop={handleDrop}
    >
      <header
        className="collection-head"
        draggable={!renaming}        onDragStart={(event) => setDragList(event, { id: list.id })}
        onDragEnd={() => setListZone(null)}
        onDragOver={(event) => {
          if (!hasDragList(event)) return;
          event.preventDefault();
          event.stopPropagation();

          const rect = event.currentTarget.getBoundingClientRect();
          const ratio = (event.clientY - rect.top) / rect.height;
          const zone = ratio < 0.3 ? 'before' : ratio > 0.7 ? 'after' : 'merge';
          if (listZone !== zone) setListZone(zone);
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node)) setListZone(null);
        }}
        onDrop={(event) => {
          if (!hasDragList(event)) return;
          event.preventDefault();
          event.stopPropagation();

          const payload = getDragList(event);
          const zone = listZone ?? 'merge';
          setListZone(null);
          if (payload) onDropList(payload.id, zone);
        }}
        onClick={() => {
          if (!renaming) onToggle();
        }}
      >
        <button
          type="button"
          className={`collection-check${selected ? ' is-checked' : ''}`}
          aria-pressed={selected}
          title={selected ? 'Quitar de la selección' : 'Seleccionar colección'}
          onClick={(event) => {
            event.stopPropagation();
            onSelect();
          }}
        />

        <button
          type="button"
          className={`chevron${expanded ? ' is-open' : ''}`}
          aria-expanded={expanded}
          title={expanded ? 'Contraer' : 'Expandir'}
          onClick={(event) => {
            event.stopPropagation();
            onToggle();
          }}
        >
          ›
        </button>

        {renaming ? (
          <input
            autoFocus
            className="collection-rename"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={commitRename}
            onClick={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
              if (event.key === 'Enter') commitRename();
              if (event.key === 'Escape') {
                setDraft(list.name);
                setRenaming(false);
              }
            }}
          />
        ) : (
          <div className="collection-heading">
            <h2 className="collection-title">
              {list.color && (
                <span className="collection-color" style={{ background: list.color }} aria-hidden="true" />
              )}
              {list.name}
            </h2>
            <p className="collection-meta">
              {cards.length} {cards.length === 1 ? 'pestaña' : 'pestañas'}
              {notes.length > 0 && (
                <>
                  {' · '}
                  {notes.length} {notes.length === 1 ? 'nota' : 'notas'}
                </>
              )}
            </p>
          </div>
        )}

        <div className="collection-tools" ref={tools} onClick={(event) => event.stopPropagation()}>
          <button
            type="button"
            className="tip ghost-icon"
            data-tip={isSession ? 'Restaurar ventana' : 'Abrir todas'}
            onClick={isSession ? onRestore : onOpenAll}
            disabled={cards.length === 0}
          >
            <OpenAllIcon />
          </button>
          <button
            type="button"
            className="tip ghost-icon"
            data-tip="Guardar esta pestaña"
            onClick={onSaveCurrent}
          >
            <PlusIcon />
          </button>
          <button
            type="button"
            className="tip ghost-icon"
            data-tip="Más acciones"
            onClick={() => setMenuOpen((value) => !value)}
          >
            <DotsIcon />
          </button>

          {menuOpen && (
            <div className="menu" role="menu">
              <button type="button" role="menuitem" onClick={() => run(() => setRenaming(true))}>
                <span className="menu-icon" aria-hidden="true">
                  ✎
                </span>
                Editar título
              </button>
              <button type="button" role="menuitem" onClick={() => run(onSaveCurrent)}>
                <span className="menu-icon" aria-hidden="true">
                  ＋
                </span>
                Guardar pestaña actual
              </button>
              {!isSession && (
                <button type="button" role="menuitem" onClick={() => run(onNewNote)}>
                  <span className="menu-icon" aria-hidden="true">
                    📝
                  </span>
                  Nueva nota
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                onClick={() => run(isSession ? onRestore : onOpenAll)}
                disabled={cards.length === 0}
              >
                <span className="menu-icon" aria-hidden="true">
                  {isSession ? '◫' : '↗'}
                </span>
                {isSession ? 'Restaurar ventana' : 'Abrir todas'}
              </button>
              {!isSession && (
                <button type="button" role="menuitem" onClick={() => run(onSort)} disabled={cards.length < 2}>
                  <span className="menu-icon" aria-hidden="true">
                    ↕
                  </span>
                  Ordenar A–Z
                </button>
              )}

              <div className="menu-label">Color</div>
              <div className="menu-colors">
                <button
                  type="button"
                  className={`swatch-btn is-none${list.color === null ? ' is-checked' : ''}`}
                  title="Sin color"
                  onClick={() => run(() => onColor(null))}
                />
                {COLOR_OPTIONS.map((option) => (
                  <button
                    key={option.name}
                    type="button"
                    className={`swatch-btn${list.color === option.hex ? ' is-checked' : ''}`}
                    title={option.label}
                    style={{ background: option.hex }}
                    onClick={() => run(() => onColor(option.hex))}
                  />
                ))}
              </div>

              <button type="button" role="menuitem" className="danger" onClick={() => run(onDelete)}>
                <span className="menu-icon" aria-hidden="true">
                  ✕
                </span>
                Borrar {isSession ? 'sesión' : 'colección'}
              </button>
            </div>
          )}
        </div>
      </header>

      {expanded && (
        <div className="collection-body">
          {notes.length > 0 && (
            <div className="notes-grid">
              {notes.map((note) => (
                <NoteCard
                  key={note.id}
                  note={note}
                  onOpen={onOpenNote}
                  onDelete={onDeleteNote}
                />
              ))}
            </div>
          )}

          {cards.length === 0 ? (
            notes.length === 0 && (
              <p className="empty-small">
                Vacía. Arrastra pestañas desde el panel derecho o crea una nota con ⋯.
              </p>
            )
          ) : (
            <div className={`tabs-grid is-${view}`}>
              {cards.map((card, index) => (
                <div
                  key={card.id}
                  className={`tab-slot${dropIndex === index ? ' is-drop-before' : ''}`}
                  onDragOver={(event) => {
                    if (!hasDragCard(event)) return;
                    event.preventDefault();
                    event.stopPropagation();
                    event.dataTransfer.dropEffect = 'move';
                    if (dropIndex !== index) setDropIndex(index);
                  }}
                  onDragLeave={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget as Node)) setDropIndex(null);
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    const moved = getDragCard(event);
                    setDropIndex(null);
                    setOver(false);
                    if (moved) onDropCard(moved.id, index);
                  }}
                >
                  <TabCard
                    card={card}
                    selected={selectedCards.has(card.id)}
                    tags={card.labelIds
                      .map((id) => labelInfo.get(id))
                      .filter((tag): tag is { name: string; color: string } => Boolean(tag))}
                    onDragStart={(event, target) => setDragCard(event, { id: target.id, listId: list.id })}
                    onSelect={onSelectCard}
                    onOpen={onOpenCard}
                    onDelete={onDeleteCard}
                    onEdit={onEditCard}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {!expanded && dragging && <span className="collection-drop-hint">Suelta aquí</span>}
    </section>
  );
}
