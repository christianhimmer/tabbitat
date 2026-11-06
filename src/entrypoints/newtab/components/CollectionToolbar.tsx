import { useEffect, useRef, useState } from 'react';
import { GROUP_COLORS } from '@/lib/tabColors';
import type { CollectionOrder, TabsView } from '@/db/uiState';
import { DragIcon, FilterIcon, ViewIcon } from './icons';

interface Props {
  order: CollectionOrder;
  view: TabsView;
  colorFilter: string | null;
  onOrder: (order: CollectionOrder) => void;
  onView: (view: TabsView) => void;
  onColorFilter: (color: string | null) => void;
  onExpandAll: () => void;
  onCollapseAll: () => void;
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
  onOrder,
  onView,
  onColorFilter,
  onExpandAll,
  onCollapseAll,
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

  const colorName =
    colorFilter === null ? null : Object.entries(GROUP_COLORS).find(([, hex]) => hex === colorFilter)?.[0];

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
          className={`board-btn${open === 'filter' || colorFilter ? ' is-open' : ''}`}
          onClick={() => setOpen(open === 'filter' ? null : 'filter')}
        >
          <FilterIcon />
          <span>{colorName ? `Color: ${colorName}` : 'Filtrar'}</span>
          <span className="caret" aria-hidden="true">
            ⌄
          </span>
        </button>

        {open === 'filter' && (
          <div className="menu board-pop">
            <button type="button" onClick={() => pick(() => onColorFilter(null))}>
              <span className="swatch is-none" aria-hidden="true" />
              Todos
            </button>
            {Object.entries(GROUP_COLORS).map(([name, hex]) => (
              <button
                key={name}
                type="button"
                className={colorFilter === hex ? 'is-checked' : ''}
                onClick={() => pick(() => onColorFilter(hex))}
              >
                <span className="swatch" style={{ background: hex }} aria-hidden="true" />
                {name}
              </button>
            ))}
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
