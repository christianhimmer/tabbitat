import { useState, type ChangeEvent, type FormEvent, type RefObject } from 'react';
import type { Space } from '@/db/types';
import { colorFor } from './Favicon';

export type Section = 'collections' | 'sessions';

interface Props {
  spaces: Space[];
  spaceId: string | null;
  section: Section;
  query: string;
  collectionCount: number;
  sessionCount: number;
  busy: boolean;
  searchRef?: RefObject<HTMLInputElement | null>;
  onSelectSpace: (id: string) => void;
  onCreateSpace: (name: string) => void;
  onSection: (section: Section) => void;
  onQuery: (query: string) => void;
  onExport: () => void;
  onImportFile: (file: File) => void;
}

/** Riel izquierdo: espacios, búsqueda y respaldo. Igual que los "spaces" de Toby. */
export function SpaceRail({
  spaces,
  spaceId,
  section,
  query,
  collectionCount,
  sessionCount,
  busy,
  searchRef,
  onSelectSpace,
  onCreateSpace,
  onSection,
  onQuery,
  onExport,
  onImportFile,
}: Props) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');

  const submitSpace = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    onCreateSpace(trimmed);
    setName('');
    setCreating(false);
  };

  const pickFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) onImportFile(file);
  };

  return (
    <aside className="rail">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span className="brand-name">Tabbitat</span>
      </div>

      <div className="search-wrap">
        <input
          ref={searchRef}
          className="search"
          type="search"
          value={query}
          placeholder="Buscar en tus pestañas…"
          onChange={(event) => onQuery(event.target.value)}
        />
        <kbd className="search-hint" aria-hidden="true">
          /
        </kbd>
      </div>

      <div className="rail-head">
        <h2>Espacios</h2>
        <button
          type="button"
          className="ghost-icon"
          title="Nuevo espacio"
          onClick={() => setCreating((value) => !value)}
        >
          +
        </button>
      </div>

      {creating && (
        <form className="rail-form" onSubmit={submitSpace}>
          <input
            autoFocus
            value={name}
            placeholder="Nombre del espacio"
            onChange={(event) => setName(event.target.value)}
            onBlur={() => {
              if (!name.trim()) setCreating(false);
            }}
          />
        </form>
      )}

      <nav className="rail-nav">
        {spaces.map((space) => (
          <button
            key={space.id}
            type="button"
            className={`rail-item${space.id === spaceId ? ' is-active' : ''}`}
            onClick={() => onSelectSpace(space.id)}
          >
            <span
              className="space-dot"
              style={{ background: space.color ?? colorFor(space.name) }}
              aria-hidden="true"
            />
            <span className="rail-label">{space.name}</span>
            {space.kind === 'personal' && (
              <span className="rail-badge" title="Solo en este navegador">
                ⌂
              </span>
            )}
          </button>
        ))}

        {spaces.length === 0 && <p className="rail-hint">Sin espacios todavía.</p>}
      </nav>

      <div className="rail-head">
        <h2>Vistas</h2>
      </div>

      <nav className="rail-nav">
        <button
          type="button"
          className={`rail-item${section === 'collections' ? ' is-active' : ''}`}
          onClick={() => onSection('collections')}
        >
          <span className="rail-icon" aria-hidden="true">
            ▦
          </span>
          <span className="rail-label">Colecciones</span>
          <span className="rail-count">{collectionCount}</span>
        </button>

        <button
          type="button"
          className={`rail-item${section === 'sessions' ? ' is-active' : ''}`}
          onClick={() => onSection('sessions')}
        >
          <span className="rail-icon" aria-hidden="true">
            ◫
          </span>
          <span className="rail-label">Sesiones</span>
          <span className="rail-count">{sessionCount}</span>
        </button>
      </nav>

      <div className="rail-foot">
        <div className="rail-local">
          <span className="dot" />
          <span>Local · sin cuenta</span>
        </div>

        <div className="rail-tools">
          <button type="button" onClick={onExport} disabled={busy}>
            Exportar
          </button>
          <label className={`rail-upload${busy ? ' is-disabled' : ''}`}>
            Importar
            <input type="file" accept="application/json,.json" hidden onChange={pickFile} disabled={busy} />
          </label>
        </div>
      </div>
    </aside>
  );
}
