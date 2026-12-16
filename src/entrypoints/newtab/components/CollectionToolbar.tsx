import { useEffect, useRef, useState } from 'react';
import { COLOR_OPTIONS, colorLabel, labelColor } from '@/lib/tabColors';
import type { CollectionOrder, TabsView } from '@/db/uiState';
import type { Label } from '@/db/types';
import { DragIcon, DuplicatesIcon, FilterIcon, ViewIcon } from './icons';

interface Props {
  order: CollectionOrder;
  view: TabsView;
  colorFilter: string | null;
  labels: Label[];
  tagFilter: string | null;
  onOrder: (order: CollectionOrder) => void;
  onView: (view: TabsView) => void;
  onColorFilter: (color: string | null) => void;
  onTagFilter: (tagId: string | null) => void;
  onExpandAll: () => void;
  onCollapseAll: () => void;
  /** La vista de duplicados está abierta y cuántos grupos con copias hay. */
  duplicatesOpen: boolean;
  duplicateCount: number;
  onToggleDuplicates: () => void;
}

const ORDER_LABEL: Record<CollectionOrder, string> = {
  custom: 'Orden personalizado',
  modified: 'Última modificación',
  alpha: 'Alfabético',
  created: 'Fecha de creación',
};

const VIEW_LABEL: Record<TabsView, string> = {
  card: 'Tarjetas',
  compact: 'Compacta',
  list: 'Lista',
  grid: 'Cuadrícula',
};

const ORDER_OPTIONS: CollectionOrder[] = ['custom', 'modified', 'alpha', 'created'];
const VIEW_OPTIONS: TabsView[] = ['card', 'compact', 'list', 'grid'];

type Open = 'order' | 'filter' | 'view' | null;

/**
 * Barra del tablero: cómo se ordenan las colecciones, cómo se filtran y cómo se
 * ven las pestañas dentro. Más expandir/contraer todo.
 */
export function CollectionToolbar({
  order,
  view,
  colorFilter,
  labels,
  tagFilter,
  onOrder,
  onView,
  onColorFilter,
  onTagFilter,
  onExpandAll,
  onCollapseAll,
  duplicatesOpen,
  duplicateCount,
  onToggleDuplicates,
}: Props) {
  const [open, setOpen] = useState<Open>(null);
  const bar = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open === null) return;
    const close = (event: PointerEvent) => {
      if (!bar.current?.contains(event.target as Node)) setOpen(null);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);

  const pick = (action: () => void) => {
    setOpen(null);
    action();
  };

  const picked = colorLabel(colorFilter);
  const pickedTag = tagFilter ? (labels.find((label) => label.id === tagFilter)?.name ?? null) : null;
  const filtered = Boolean(picked || pickedTag);

  return (
    <div className="board-bar" ref={bar}>
      <div className="board-menu">
        <button
          type="button"
          className={`board-btn${open === 'order' ? ' is-open' : ''}`}
          onClick={() => setOpen(open === 'order' ? null : 'order')}
        >
          <DragIcon />
          <span>{ORDER_LABEL[order]}</span>
          <span className="caret" aria-hidden="true">
            ⌄
          </span>
        </button>

        {open === 'order' && (
          <div className="menu board-pop">
            {ORDER_OPTIONS.map((option) => (
              <button
                key={option}
                type="button"
                className={option === order ? 'is-checked' : ''}
                onClick={() => pick(() => onOrder(option))}
              >
                {ORDER_LABEL[option]}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="board-menu">
        <button
          type="button"
          className={`board-btn${open === 'filter' || filtered ? ' is-open' : ''}`}
          onClick={() => setOpen(open === 'filter' ? null : 'filter')}
        >
          <FilterIcon />
          <span>
            {pickedTag ? `Etiqueta: ${pickedTag}` : picked ? `Color: ${picked}` : 'Filtrar'}
          </span>
          <span className="caret" aria-hidden="true">
            ⌄
          </span>
        </button>

        {open === 'filter' && (
          <div className="menu board-pop">
            <div className="menu-sub">
              <button type="button" className="menu-sub-trigger">
                <span className="swatch is-none" aria-hidden="true" />
                Colores
                <span className="caret" aria-hidden="true">
                  ›
                </span>
              </button>
              <div className="menu submenu">
                <button
                  type="button"
                  className={colorFilter === null ? 'is-checked' : ''}
                  onClick={() => pick(() => onColorFilter(null))}
                >
                  Todos
                </button>
                {COLOR_OPTIONS.map((option) => (
                  <button
                    key={option.name}
                    type="button"
                    className={colorFilter === option.hex ? 'is-checked' : ''}
                    onClick={() => pick(() => onColorFilter(option.hex))}
                  >
                    <span className="swatch" style={{ background: option.hex }} aria-hidden="true" />
                    {option.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="menu-sub">
              <button type="button" className="menu-sub-trigger">
                <span className="swatch is-none" aria-hidden="true" />
                Etiquetas
                <span className="caret" aria-hidden="true">
                  ›
                </span>
              </button>
              <div className="menu submenu">
                {labels.length === 0 ? (
                  <p className="menu-empty">Aún no hay etiquetas</p>
                ) : (
                  <>
                    <button
                      type="button"
                      className={tagFilter === null ? 'is-checked' : ''}
                      onClick={() => pick(() => onTagFilter(null))}
                    >
                      Todas
                    </button>
                    {labels.map((label) => (
                      <button
                        key={label.id}
                        type="button"
                        className={tagFilter === label.id ? 'is-checked' : ''}
                        onClick={() => pick(() => onTagFilter(label.id))}
                      >
                        <span
                          className="swatch"
                          style={{ background: labelColor(label.name, label.color) }}
                          aria-hidden="true"
                        />
                        {label.name}
                      </button>
                    ))}
                  </>
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="board-menu">
        <button
          type="button"
          className={`board-btn${open === 'view' ? ' is-open' : ''}`}
          onClick={() => setOpen(open === 'view' ? null : 'view')}
        >
          <ViewIcon />
          <span>{VIEW_LABEL[view]}</span>
          <span className="caret" aria-hidden="true">
            ⌄
          </span>
        </button>

        {open === 'view' && (
          <div className="menu board-pop">
            {VIEW_OPTIONS.map((option) => (
              <button
                key={option}
                type="button"
                className={option === view ? 'is-checked' : ''}
                onClick={() => pick(() => onView(option))}
              >
                {VIEW_LABEL[option]}
              </button>
            ))}
          </div>
        )}
      </div>

      <button
        type="button"
        className={`board-btn${duplicatesOpen ? ' is-open' : ''}`}
        title="Buscar pestañas duplicadas en todos los espacios de esta mesa"
        aria-pressed={duplicatesOpen}
        onClick={onToggleDuplicates}
      >
        <DuplicatesIcon />
        <span>Duplicados</span>
        {duplicateCount > 0 && <span className="board-badge">{duplicateCount}</span>}
      </button>

      <span className="board-sep" aria-hidden="true" />

      <button type="button" className="board-btn is-icon" title="Expandir todo" onClick={onExpandAll}>
        +
      </button>
      <button type="button" className="board-btn is-icon" title="Contraer todo" onClick={onCollapseAll}>
        −
      </button>
    </div>
  );
}
