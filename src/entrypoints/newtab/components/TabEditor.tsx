import { useEffect, useMemo, useRef, useState } from 'react';
import { cardTitle, type Card, type Label } from '@/db/types';
import { hostOf, normalizeUrl } from '@/lib/url';
import { renderMarkdown } from '@/lib/markdown';
import { labelColor } from '@/lib/tabColors';
import { Favicon } from './Favicon';

interface Props {
  card: Card;
  labels: Label[];
  onClose: () => void;
  onSave: (changes: {
    url: string;
    customTitle: string | null;
    note: string | null;
    tags: string[];
  }) => void;
}

/**
 * Editor de una pestaña guardada: título, nota (Markdown), URL y etiquetas.
 *
 * Las etiquetas se eligen de un desplegable que filtra al escribir; si el texto
 * no existe, se ofrece crearlo. También se pueden escribir separadas por coma.
 */
export function TabEditor({ card, labels, onClose, onSave }: Props) {
  const [title, setTitle] = useState(card.customTitle ?? card.title);
  const [note, setNote] = useState(card.note ?? '');
  const [url, setUrl] = useState(card.url);
  const [tags, setTags] = useState<string[]>(() =>
    card.labelIds
      .map((id) => labels.find((label) => label.id === id)?.name)
      .filter((name): name is string => Boolean(name)),
  );

  const [entry, setEntry] = useState('');
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState(false);

  const firstField = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLDivElement>(null);

  useEffect(() => {
    firstField.current?.focus();
    firstField.current?.select();
  }, []);

  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!picker.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);

  const save = () => {
    const pending = entry.trim();
    const finalTags = pending ? mergeTags(tags, [pending]) : tags;
    const cleanTitle = title.trim();
    const cleanNote = note.trim();
    const cleanUrl = normalizeUrl(url) || card.url;

    onSave({
      url: cleanUrl,
      customTitle: cleanTitle && cleanTitle !== card.title ? cleanTitle : null,
      note: cleanNote || null,
      tags: finalTags,
    });
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (preview) setPreview(false);
        else onClose();
      }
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
    setOpen(false);
  };

  const removeTag = (name: string) => {
    setTags((current) => current.filter((tag) => tag.toLowerCase() !== name.toLowerCase()));
  };

  /** Coincidencias que aún no están puestas. */
  const matches = useMemo(() => {
    const query = entry.trim().toLowerCase();
    return labels
      .filter((label) => !tags.some((tag) => tag.toLowerCase() === label.name.toLowerCase()))
      .filter((label) => (query ? label.name.toLowerCase().includes(query) : true))
      .slice(0, 8);
  }, [labels, tags, entry]);

  const query = entry.trim();
  const exactExists =
    tags.some((tag) => tag.toLowerCase() === query.toLowerCase()) ||
    labels.some((label) => label.name.toLowerCase() === query.toLowerCase());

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
          <Favicon
            url={url}
            favIconUrl={url === card.url ? card.favIconUrl : null}
            size={22}
          />
          <div className="modal-heading">
            <h2>Editar pestaña</h2>
            <span>{hostOf(normalizeUrl(url)) || normalizeUrl(url)}</span>
          </div>
          <button type="button" className="ghost-icon" title="Cerrar" onClick={onClose}>
            ✕
          </button>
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

          <div className="field">
            <span>Descripción</span>
            <div className="textarea-wrap">
              {preview ? (
                <div
                  className="note-preview is-inline"
                  dangerouslySetInnerHTML={{ __html: renderMarkdown(note || '_Sin descripción_') }}
                />
              ) : (
                <textarea
                  value={note}
                  rows={4}
                  onChange={(event) => setNote(event.target.value)}
                />
              )}

              <button
                type="button"
                className="tip md-hint"
                data-tip={preview ? 'Volver a editar' : 'Se admite formato con Markdown'}
                onClick={() => setPreview((value) => !value)}
              >
                {preview ? 'M↑' : 'M↓'}
              </button>
            </div>
          </div>

          <label className="field">
            <span>URL</span>
            <input
              type="url"
              value={url}
              spellCheck={false}
              autoComplete="off"
              placeholder={card.url}
              onChange={(event) => setUrl(event.target.value)}
            />
          </label>

          <div className="field">
            <span>Etiquetas</span>

            <div className="tag-picker" ref={picker}>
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
                placeholder={tags.length === 0 ? 'Añadir etiquetas…' : ''}
                onFocus={() => setOpen(true)}
                onChange={(event) => {
                  const value = event.target.value;
                  // Coma = crear la etiqueta de inmediato.
                  if (value.includes(',')) addTags(value);
                  else {
                    setEntry(value);
                    setOpen(true);
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    if (entry.trim()) addTags(entry);
                  }
                  if (event.key === 'Backspace' && entry === '' && tags.length > 0) {
                    removeTag(tags[tags.length - 1]!);
                  }
                  if (event.key === 'Escape' && open) {
                    event.stopPropagation();
                    setOpen(false);
                  }
                }}
              />

              {open && (matches.length > 0 || (query && !exactExists)) && (
                <div className="tag-menu">
                  {query && !exactExists && (
                    <button
                      type="button"
                      className="tag-option is-new"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => addTags(query)}
                    >
                      <span>{query}</span>
                      <em>Nueva etiqueta</em>
                    </button>
                  )}
                  {matches.map((label) => (
                    <button
                      key={label.id}
                      type="button"
                      className="tag-option"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => addTags(label.name)}
                    >
                      <span
                        className="tag-dot"
                        style={{ background: labelColor(label.name, label.color) }}
                        aria-hidden="true"
                      />
                      {label.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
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
