import { useEffect, useRef, useState } from 'react';
import { cardTitle, type Card } from '@/db/types';
import { hostOf } from '@/lib/url';
import { Favicon } from './Favicon';

interface Props {
  card: Card;
  onClose: () => void;
  onSave: (changes: { customTitle: string | null; note: string | null }) => void;
}

/**
 * Editor de una pestaña guardada: título propio y nota.
 *
 * Toby llama a esto "Edit tab" / "Add Note" y lo abre en un modal; aquí igual,
 * porque una tarjeta de 200 px no da para un textarea cómodo.
 */
export function TabEditor({ card, onClose, onSave }: Props) {
  const [title, setTitle] = useState(card.customTitle ?? card.title);
  const [note, setNote] = useState(card.note ?? '');
  const firstField = useRef<HTMLInputElement>(null);

  useEffect(() => {
    firstField.current?.focus();
    firstField.current?.select();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        save();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  const save = () => {
    const cleanTitle = title.trim();
    const cleanNote = note.trim();
    onSave({
      // Si el título queda igual al detectado, no se guarda como propio.
      customTitle: cleanTitle && cleanTitle !== card.title ? cleanTitle : null,
      note: cleanNote || null,
    });
  };

  return (
    <div
      className="modal-overlay"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal" role="dialog" aria-modal="true" aria-label="Editar pestaña">
        <header className="modal-head">
          <Favicon url={card.url} favIconUrl={card.favIconUrl} size={22} />
          <div className="modal-heading">
            <h2>{cardTitle(card)}</h2>
            <span>{hostOf(card.url) || card.url}</span>
          </div>
        </header>

        <div className="modal-body">
          <label className="field">
            <span>Título</span>
            <input
              ref={firstField}
              value={title}
              placeholder="Título de la pestaña"
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>

          <label className="field">
            <span>Nota</span>
            <textarea
              value={note}
              rows={4}
              placeholder="Por qué la guardaste, qué falta hacer…"
              onChange={(event) => setNote(event.target.value)}
            />
          </label>

          <p className="field-hint">
            El título original de la página no se pierde: solo se guarda uno propio si lo cambias.
          </p>
        </div>

        <footer className="modal-foot">
          <button type="button" className="button ghost" onClick={onClose}>
            Cancelar
          </button>
          <button type="button" className="button" onClick={save}>
            Guardar
            <span className="button-hint">Ctrl+Enter</span>
          </button>
        </footer>
      </div>
    </div>
  );
}
