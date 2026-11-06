import { useEffect, useState } from 'react';
import { listLists } from '@/db/repo';
import type { Space, TabList } from '@/db/types';

interface Props {
  kind: 'tabs' | 'collections';
  count: number;
  spaces: Space[];
  currentSpaceId: string | null;
  onClose: () => void;
  /** `listId` null con `newName` significa "crear colección nueva". */
  onMove: (spaceId: string, listId: string | null, newName: string | null) => void;
}

const NEW_LIST = '__new__';

/** Diálogo para mover pestañas (a una colección) o colecciones (a un espacio). */
export function MoveDialog({ kind, count, spaces, currentSpaceId, onClose, onMove }: Props) {
  const [spaceId, setSpaceId] = useState(currentSpaceId ?? spaces[0]?.id ?? '');
  const [lists, setLists] = useState<TabList[]>([]);
  const [target, setTarget] = useState('');
  const [newName, setNewName] = useState('');

  useEffect(() => {
    if (!spaceId) return;
    void listLists(spaceId).then((rows) => {
      setLists(rows);
      setTarget(rows[0]?.id ?? NEW_LIST);
    });
  }, [spaceId]);

  const creating = target === NEW_LIST;
  const valid =
    kind === 'collections'
      ? Boolean(spaceId) && spaceId !== currentSpaceId
      : Boolean(spaceId) && (creating ? newName.trim() !== '' : Boolean(target));

  const title = kind === 'tabs' ? `Mover ${count} pestaña${count === 1 ? '' : 's'}` : `Mover ${count} colección${count === 1 ? '' : 'es'}`;

  return (
    <div
      className="modal-overlay"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <header className="modal-head">
          <div className="modal-heading">
            <h2>{title}</h2>
          </div>
          <button type="button" className="ghost-icon" title="Cerrar" onClick={onClose}>
            ✕
          </button>
        </header>

        <div className="modal-body">
          <label className="field">
            <span>Espacio</span>
            <select value={spaceId} onChange={(event) => setSpaceId(event.target.value)}>
              {spaces.map((space) => (
                <option key={space.id} value={space.id}>
                  {space.name}
                </option>
              ))}
            </select>
          </label>

          {kind === 'tabs' && (
            <>
              <label className="field">
                <span>Colección</span>
                <select value={target} onChange={(event) => setTarget(event.target.value)}>
                  <option value={NEW_LIST}>+ Crear colección nueva</option>
                  {lists.map((list) => (
                    <option key={list.id} value={list.id}>
                      {list.name}
                    </option>
                  ))}
                </select>
              </label>

              {creating && (
                <label className="field">
                  <span>Nombre de la colección</span>
                  <input
                    autoFocus
                    value={newName}
                    placeholder="Nueva colección"
                    onChange={(event) => setNewName(event.target.value)}
                  />
                </label>
              )}
            </>
          )}
        </div>

        <footer className="modal-foot">
          <button type="button" className="button ghost" onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className="button"
            disabled={!valid}
            onClick={() =>
              onMove(spaceId, kind === 'collections' ? null : creating ? null : target, creating ? newName : null)
            }
          >
            Mover
          </button>
        </footer>
      </div>
    </div>
  );
}
