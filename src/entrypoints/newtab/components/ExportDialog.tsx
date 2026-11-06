import type { ExportFormat } from '@/lib/exportLists';

interface Props {
  count: number;
  onDownload: (format: ExportFormat) => void;
  onClose: () => void;
}

const FORMATS: Array<{ id: ExportFormat; title: string; hint: string }> = [
  {
    id: 'json',
    title: 'JSON',
    hint: 'Ideal para transferir o volver a importar. Incluye títulos, notas y etiquetas.',
  },
  {
    id: 'html',
    title: '.HTML',
    hint: 'Ideal para marcadores del navegador. Incluye colecciones y títulos.',
  },
  {
    id: 'txt',
    title: '.TXT',
    hint: 'Ideal como respaldo editable a mano. Incluye colecciones y títulos.',
  },
];

/** Diálogo de exportación de la selección, con tres formatos. */
export function ExportDialog({ count, onDownload, onClose }: Props) {
  return (
    <div
      className="modal-overlay"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal" role="dialog" aria-modal="true" aria-label="Exportar selección">
        <header className="modal-head">
          <div className="modal-heading">
            <h2>Exportar {count} {count === 1 ? 'colección' : 'colecciones'}</h2>
            <span>Elige un formato para descargar lo seleccionado.</span>
          </div>
          <button type="button" className="ghost-icon" title="Cerrar" onClick={onClose}>
            ✕
          </button>
        </header>

        <div className="modal-body">
          {FORMATS.map((format) => (
            <div key={format.id} className="export-row">
              <div className="export-text">
                <strong>{format.title}</strong>
                <span>{format.hint}</span>
              </div>
              <button type="button" className="button ghost" onClick={() => onDownload(format.id)}>
                Descargar
              </button>
            </div>
          ))}
        </div>

        <footer className="modal-foot">
          <button type="button" className="button ghost" onClick={onClose}>
            Cerrar
          </button>
        </footer>
      </div>
    </div>
  );
}
