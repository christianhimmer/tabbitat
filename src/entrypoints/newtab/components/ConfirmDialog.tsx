interface Props {
  title: string;
  body: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Diálogo de confirmación con texto propio (no el `confirm` del navegador). */
export function ConfirmDialog({ title, body, confirmLabel, danger, onConfirm, onCancel }: Props) {
  return (
    <div
      className="modal-overlay"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <div className="modal is-small" role="dialog" aria-modal="true" aria-label={title}>
        <header className="confirm-head">
          <h2>{title}</h2>
          <button type="button" className="ghost-icon" title="Cerrar" onClick={onCancel}>
            ✕
          </button>
        </header>

        <p className="confirm-body">{body}</p>

        <footer className="modal-foot">
          <button type="button" className="button ghost" onClick={onCancel}>
            Cancelar
          </button>
          <button type="button" className={`button${danger ? ' is-danger' : ''}`} onClick={onConfirm}>
            {confirmLabel}
          </button>
        </footer>
      </div>
    </div>
  );
}
