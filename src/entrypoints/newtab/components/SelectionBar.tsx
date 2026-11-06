interface Props {
  kind: 'tabs' | 'collections';
  count: number;
  onDeselect: () => void;
  onSelectAll?: () => void;
  onOpen?: () => void;
  onMove: () => void;
  onMerge?: () => void;
  onExport?: () => void;
  onDelete: () => void;
  onClose: () => void;
}

/** Barra flotante de acciones para la selección actual. */
export function SelectionBar({
  kind,
  count,
  onDeselect,
  onSelectAll,
  onOpen,
  onMove,
  onMerge,
  onExport,
  onDelete,
  onClose,
}: Props) {
  const label = kind === 'tabs' ? (count === 1 ? 'pestaña' : 'pestañas') : count === 1 ? 'colección' : 'colecciones';

  return (
    <div className="selection-bar" role="toolbar" aria-label={`${count} ${label} seleccionadas`}>
      <span className="selection-count">
        {count} {label}
      </span>

      {onSelectAll && (
        <>
          <span className="selection-sep" aria-hidden="true" />
          <button type="button" className="selection-action" onClick={onSelectAll}>
            Seleccionar todo
          </button>
        </>
      )}

      <span className="selection-sep" aria-hidden="true" />
      <button type="button" className="selection-action" onClick={onDeselect}>
        Deseleccionar
      </button>

      {onOpen && (
        <>
          <span className="selection-sep" aria-hidden="true" />
          <button type="button" className="selection-action" onClick={onOpen}>
            Abrir pestañas
          </button>
        </>
      )}

      <span className="selection-sep" aria-hidden="true" />
      <button type="button" className="selection-action" onClick={onMove}>
        {kind === 'tabs' ? 'Mover pestañas' : 'Mover'}
      </button>

      {onMerge && (
        <>
          <span className="selection-sep" aria-hidden="true" />
          <button type="button" className="selection-action" onClick={onMerge} disabled={count < 2}>
            Combinar
          </button>
        </>
      )}

      {onExport && (
        <>
          <span className="selection-sep" aria-hidden="true" />
          <button type="button" className="selection-action" onClick={onExport}>
            Exportar
          </button>
        </>
      )}

      <span className="selection-sep" aria-hidden="true" />
      <button type="button" className="selection-action is-danger" onClick={onDelete}>
        Borrar
      </button>

      <button type="button" className="ghost-icon" title="Cerrar selección" onClick={onClose}>
        ✕
      </button>
    </div>
  );
}
