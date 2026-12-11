import { useEffect, useRef, useState } from 'react';
import type { Note } from '@/db/types';
import { renderMarkdown } from '@/lib/markdown';
import { applyFormat, type FormatKind } from '@/lib/markdownEdit';

interface Props {
  note: Note;
  /** Nombre de la colección, para situar la nota en la cabecera. */
  listName: string;
  onClose: () => void;
  onSave: (changes: { title: string; body: string }) => void;
  onDelete: () => void;
}

interface Tool {
  kind: FormatKind;
  label: string;
  title: string;
  className?: string;
}

/** La barra, agrupada como en la captura: texto, títulos, listas. */
const TOOL_GROUPS: Tool[][] = [
  [
    { kind: 'bold', label: 'B', title: 'Negrita (Ctrl+B)', className: 'is-bold' },
    { kind: 'italic', label: 'I', title: 'Cursiva (Ctrl+I)', className: 'is-italic' },
    { kind: 'underline', label: 'U', title: 'Subrayado (Ctrl+U)', className: 'is-underline' },
    { kind: 'strike', label: 'S', title: 'Tachado', className: 'is-strike' },
    { kind: 'link', label: '🔗', title: 'Enlace' },
  ],
  [
    { kind: 'paragraph', label: 'T', title: 'Texto normal' },
    { kind: 'h1', label: 'H1', title: 'Título 1' },
    { kind: 'h2', label: 'H2', title: 'Título 2' },
    { kind: 'h3', label: 'H3', title: 'Título 3' },
    { kind: 'quote', label: '❝', title: 'Cita' },
    { kind: 'codeblock', label: '</>', title: 'Bloque de código' },
  ],
  [
    { kind: 'ul', label: '•', title: 'Lista con viñetas' },
    { kind: 'ol', label: '1.', title: 'Lista numerada' },
    { kind: 'task', label: '☑', title: 'Lista de tareas' },
  ],
];

/**
 * Editor de una nota en una ventana encima del tablero.
 *
 * La nota es Markdown: la barra solo pone los símbolos alrededor de lo
 * seleccionado y el texto se guarda tal cual, sin HTML ni editor pesado.
 */
export function NoteEditor({ note, listName, onClose, onSave, onDelete }: Props) {
  const [title, setTitle] = useState(note.title);
  const [body, setBody] = useState(note.body);
  const [preview, setPreview] = useState(false);

  const titleField = useRef<HTMLInputElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  /** Selección que hay que devolver al textarea tras cambiar el texto. */
  const pending = useRef<{ start: number; end: number } | null>(null);

  useEffect(() => {
    const field = titleField.current;
    field?.focus();
    field?.setSelectionRange(field.value.length, field.value.length);
  }, []);

  useEffect(() => {
    const element = area.current;
    const selection = pending.current;
    if (!element || !selection) return;
    pending.current = null;
    element.focus();
    element.setSelectionRange(selection.start, selection.end);
  }, [body]);

  const save = () => {
    onSave({ title: title.trim(), body });
  };

  const format = (kind: FormatKind) => {
    const element = area.current;
    if (!element) return;
    const result = applyFormat(
      { text: body, start: element.selectionStart, end: element.selectionEnd },
      kind,
    );
    setBody(result.text);
    pending.current = { start: result.start, end: result.end };
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (preview) setPreview(false);
        else onClose();
      }
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        save();
      }
      if (event.key.toLowerCase() === 'b' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        format('bold');
      }
      if (event.key.toLowerCase() === 'i' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        format('italic');
      }
      if (event.key.toLowerCase() === 'u' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        format('underline');
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  return (
    <div
      className="modal-overlay"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal is-note" role="dialog" aria-modal="true" aria-label="Editar nota">
        <header className="modal-head">
          <span className="note-glyph" aria-hidden="true">
            📝
          </span>
          <div className="modal-heading">
            <h2>Nota</h2>
            <span>{listName}</span>
          </div>
          <button type="button" className="ghost-icon" title="Cerrar" onClick={onClose}>
            ✕
          </button>
        </header>

        <div className="modal-body is-note">
          <input
            ref={titleField}
            className="note-title-input"
            value={title}
            placeholder="Título de la nota"
            onChange={(event) => setTitle(event.target.value)}
          />

          <div className="md-toolbar" role="toolbar" aria-label="Formato">
            {TOOL_GROUPS.map((group, index) => (
              <div className="md-group" key={index}>
                {group.map((tool) => (
                  <button
                    key={tool.kind}
                    type="button"
                    className={`md-btn${tool.className ? ` ${tool.className}` : ''}`}
                    title={tool.title}
                    disabled={preview}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => format(tool.kind)}
                  >
                    {tool.label}
                  </button>
                ))}
              </div>
            ))}

            <button
              type="button"
              className={`md-btn md-view tip${preview ? ' is-on' : ''}`}
              data-tip={preview ? 'Volver a editar' : 'Ver el resultado'}
              onClick={() => setPreview((value) => !value)}
            >
              {preview ? '✎' : '👁'}
            </button>
          </div>

          {preview ? (
            <div
              className="note-preview is-inline note-body-preview"
              dangerouslySetInnerHTML={{ __html: renderMarkdown(body || '_Nota vacía_') }}
            />
          ) : (
            <textarea
              ref={area}
              className="note-textarea"
              value={body}
              placeholder="Escribe la nota… Markdown con **negrita**, # títulos y - listas."
              onChange={(event) => setBody(event.target.value)}
              onKeyDown={(event) => {
                // Tab sangra en vez de saltar al botón siguiente.
                if (event.key === 'Tab') {
                  event.preventDefault();
                  const element = event.currentTarget;
                  const start = element.selectionStart;
                  const end = element.selectionEnd;
                  const next = `${body.slice(0, start)}  ${body.slice(end)}`;
                  setBody(next);
                  pending.current = { start: start + 2, end: start + 2 };
                }
              }}
            />
          )}

          <p className="field-hint">
            Se guarda como Markdown. Ctrl/Cmd + Enter guarda; Esc cierra.
          </p>
        </div>

        <footer className="modal-foot">
          <button type="button" className="button ghost danger" onClick={onDelete}>
            Borrar nota
          </button>
          <span className="foot-spacer" />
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
