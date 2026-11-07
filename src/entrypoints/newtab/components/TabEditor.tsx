import { useEffect, useRef, useState } from 'react';
import { cardTitle, type Card, type Label } from '@/db/types';
import { hostOf } from '@/lib/url';
import { renderMarkdown } from '@/lib/markdown';
import { Favicon } from './Favicon';

interface Props {
  card: Card;
  labels: Label[];
  onClose: () => void;
  onSave: (changes: { customTitle: string | null; note: string | null; tags: string[] }) => void;
}

/**
 * Editor de una pestaña guardada: título, nota y etiquetas.
 *
 * Las etiquetas se escriben separadas por coma (estilo RankMath) o se eligen de
 * las que ya existen. Las que no existen se crean al guardar.
 */
export function TabEditor({ card, labels, onClose, onSave }: Props) {
  const [title, setTitle] = useState(card.customTitle ?? card.title);
  const [note, setNote] = useState(card.note ?? '');
  const [tags, setTags] = useState<string[]>(() =>
    card.labelIds
      .map((id) => labels.find((label) => label.id === id)?.name)
      .filter((name): name is string => Boolean(name)),
  );
  const [entry, setEntry] = useState('');
  const firstField = useRef<HTMLInputElement>(null);

  useEffect(() => {
    firstField.current?.focus();
    firstField.current?.select();
  }, []);

  const save = () => {
    const pending = entry.trim();
    const finalTags = pending ? mergeTags(tags, [pending]) : tags;
    const cleanTitle = title.trim();
    const cleanNote = note.trim();

    onSave({
      customTitle: cleanTitle && cleanTitle !== card.title ? cleanTitle : null,
      note: cleanNote || null,
      tags: finalTags,
    });
  };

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

  const addTags = (raw: string) => {
    const names = raw
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
    if (names.length === 0) return;
    setTags((current) => mergeTags(current, names));
    setEntry('');
  };

  const removeTag = (name: string) => {
    setTags((current) => current.filter((tag) => tag.toLowerCase() !== name.toLowerCase()));
  };

  const suggestions = labels.filter(
    (label) => !tags.some((tag) => tag.toLowerCase() === label.name.toLowerCase()),
  );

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
            <h2>Editar pestaña</h2>
            <span>{hostOf(card.url) || card.url}</span>
          </div>
        </header>

        <div className="modal-body">
          <label className="field">
            <span>Título</span>
            <input
              ref={firstField}
              value={title}
              placeholder={cardTitle(card)}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>

          <label className="field">
            <span>Descripción</span>
            <textarea
              value={note}
              rows={4}
              placeholder="Puedes usar **negrita**, `código`, listas con - y enlaces."
              onChange={(event) => setNote(event.target.value)}
            />
          </label>

          {note.trim() && (
            <div className="field">
              <span>Vista previa</span>
              <div
                className="note-preview"
                dangerouslySetInnerHTML={{ __html: renderMarkdown(note) }}
              />
            </div>
          )}

          <div className="field">
            <span>Etiquetas</span>
            <div className="tag-input">
              {tags.map((tag) => (
                <span key={tag} className="tag-chip">
                  {tag}
                  <button type="button" title="Quitar etiqueta" onClick={() => removeTag(tag)}>
                    ×
                  </button>
                </span>
              ))}
              <input
                value={entry}
                placeholder={tags.length === 0 ? 'Escribe y separa con coma' : ''}
                onChange={(event) => setEntry(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === ',' || event.key === 'Enter') {
                    event.preventDefault();
                    addTags(event.currentTarget.value);
                  }
                  if (event.key === 'Backspace' && entry === '' && tags.length > 0) {
                    removeTag(tags[tags.length - 1]!);
                  }
                }}
                onBlur={() => {
                  if (entry.trim()) addTags(entry);
                }}
              />
            </div>

            {suggestions.length > 0 && (
              <div className="tag-suggestions">
                {suggestions.map((label) => (
                  <button
                    key={label.id}
                    type="button"
                    className="tag-chip is-suggestion"
                    onClick={() => addTags(label.name)}
                  >
                    {label.name}
                  </button>
                ))}
              </div>
            )}
          </div>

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

/** Une etiquetas sin repetir (sin distinguir mayúsculas). */
function mergeTags(current: string[], incoming: string[]): string[] {
  const seen = new Set(current.map((tag) => tag.toLowerCase()));
  const next = [...current];
  for (const name of incoming) {
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    next.push(name);
  }
  return next;
}
