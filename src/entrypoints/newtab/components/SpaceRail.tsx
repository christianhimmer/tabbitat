import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import type { Space, Workspace } from '@/db/types';
import { colorFor } from './Favicon';
import { GearIcon, RailCollapseIcon } from './icons';

interface Props {
  workspaces: Workspace[];
  workspace: Workspace | null;
  spaces: Space[];
  spaceId: string | null;
  query: string;
  collectionCount: number;
  userName: string;
  avatarColor: string | null;
  avatarImage: string | null;
  searchRef?: React.RefObject<HTMLInputElement | null>;
  onSelectSpace: (id: string) => void;
  onCreateSpace: (name: string) => void;
  onSelectWorkspace: (id: string) => void;
  onCreateWorkspace: (name: string) => void;
  onMoveSpace: (sourceId: string, targetId: string, where: 'before' | 'after') => void;
  /** Oculta el riel y deja solo el lienzo. */
  onCollapse: () => void;
  onSortSpaces: () => void;
  onQuery: (query: string) => void;
  onOpenSettings: () => void;
  onOpenWorkspace: () => void;
  onDeleteWorkspace: () => void;
}

/**
 * Riel izquierdo: marca, espacio actual, búsqueda, sesiones, lista de espacios
 * y pie con Ajustes y usuario.
 */
export function SpaceRail({
  workspaces,
  workspace,
  spaces,
  spaceId,
  query,
  userName,
  avatarColor,
  avatarImage,
  searchRef,
  onSelectSpace,
  onCreateSpace,
  onSelectWorkspace,
  onCreateWorkspace,
  onMoveSpace,
  onCollapse,
  onSortSpaces,
  onQuery,
  onOpenSettings,
  onOpenWorkspace,
  onDeleteWorkspace,
}: Props) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [workspaceMenu, setWorkspaceMenu] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropAt, setDropAt] = useState<{ id: string; where: 'before' | 'after' } | null>(null);
  const [filtering, setFiltering] = useState(false);
  const [filter, setFilter] = useState('');
  const menuRef = useRef<HTMLDivElement>(null);

  const current = spaces.find((space) => space.id === spaceId) ?? null;
  const visible = filter.trim()
    ? spaces.filter((space) => space.name.toLowerCase().includes(filter.trim().toLowerCase()))
    : spaces;

  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [menuOpen]);

  const submitSpace = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    onCreateSpace(trimmed);
    setName('');
    setCreating(false);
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

        <button
          type="button"
          className="ghost-icon rail-collapse"
          title="Ocultar espacios"
          aria-label="Ocultar espacios"
          onClick={onCollapse}
        >
          <RailCollapseIcon />
        </button>
      </div>

      <div className="workspace-wrap">
        <button
          type="button"
          className="workspace"
          onClick={() => setWorkspaceMenu((value) => !value)}
          title="Cambiar de mesa de trabajo"
        >
          {workspace?.logo ? (
            <img className="workspace-logo" src={workspace.logo} alt="" />
          ) : (
            <span
              className="workspace-chip"
              style={{ background: workspace?.color ?? colorFor(workspace?.name ?? 'Tabbitat') }}
              aria-hidden="true"
            />
          )}
          <span className="workspace-name">{workspace?.name ?? 'Mi mesa de trabajo'}</span>
          <span className="caret" aria-hidden="true">
            ⌄
          </span>
        </button>

        {workspaceMenu && (
          <div className="menu rail-menu is-wide">
            {workspaces.map((item) => (
              <button
                key={item.id}
                type="button"
                className={item.id === workspace?.id ? 'is-checked' : ''}
                onClick={() => {
                  setWorkspaceMenu(false);
                  onSelectWorkspace(item.id);
                }}
              >
                {item.name}
                {!item.connectionId && <span className="menu-tag">local</span>}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setWorkspaceMenu(false);
                setCreating(false);
                const wsName = window.prompt('Nombre de la nueva mesa de trabajo');
                if (wsName?.trim()) onCreateWorkspace(wsName.trim());
              }}
            >
              <span className="menu-icon" aria-hidden="true">
                ＋
              </span>
              Nueva mesa de trabajo
            </button>
            <button
              type="button"
              onClick={() => {
                setWorkspaceMenu(false);
                onOpenWorkspace();
              }}
            >
              <span className="menu-icon" aria-hidden="true">
                ⚙
              </span>
              Ajustes de la mesa
            </button>
            <button
              type="button"
              className="danger"
              onClick={() => {
                setWorkspaceMenu(false);
                onDeleteWorkspace();
              }}
            >
              <span className="menu-icon" aria-hidden="true">
                ✕
              </span>
              Eliminar esta mesa
            </button>
          </div>
        )}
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

      <div className="rail-head" ref={menuRef}>
        <h2>Espacios</h2>
        <button
          type="button"
          className="ghost-icon"
          title="Opciones de espacios"
          onClick={() => setMenuOpen((value) => !value)}
        >
          ⋯
        </button>

        {menuOpen && (
          <div className="menu rail-menu">
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onSortSpaces();
              }}
            >
              <span className="menu-icon" aria-hidden="true">
                ↕
              </span>
              Ordenar espacios
            </button>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setFiltering(true);
              }}
            >
              <span className="menu-icon" aria-hidden="true">
                ⌕
              </span>
              Buscar espacios
            </button>
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setCreating(true);
              }}
            >
              <span className="menu-icon" aria-hidden="true">
                ＋
              </span>
              Crear espacio
            </button>
          </div>
        )}
      </div>

      {filtering && (
        <div className="search-wrap rail-filter">
          <input
            autoFocus
            value={filter}
            placeholder="Filtrar espacios…"
            onChange={(event) => setFilter(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                setFilter('');
                setFiltering(false);
              }
            }}
          />
        </div>
      )}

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
        {visible.map((space) => (
          <button
            key={space.id}
            type="button"
            draggable={!filter.trim()}
            className={`rail-item${space.id === spaceId ? ' is-active' : ''}${
              dragId === space.id ? ' is-dragging' : ''
            }${dropAt?.id === space.id ? ` is-drop-${dropAt.where}` : ''}`}
            onClick={() => onSelectSpace(space.id)}
            onDragStart={() => setDragId(space.id)}
            onDragEnd={() => {
              setDragId(null);
              setDropAt(null);
            }}
            onDragOver={(event) => {
              if (!dragId || dragId === space.id) return;
              event.preventDefault();

              const rect = event.currentTarget.getBoundingClientRect();
              const where = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
              if (dropAt?.id !== space.id || dropAt.where !== where) setDropAt({ id: space.id, where });
            }}
            onDrop={(event) => {
              event.preventDefault();
              if (dragId && dropAt) onMoveSpace(dragId, dropAt.id, dropAt.where);
              setDragId(null);
              setDropAt(null);
            }}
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

        {visible.length === 0 && <p className="rail-hint">Sin espacios todavía.</p>}
      </nav>

      <div className="rail-foot">
        <button type="button" className="rail-item rail-settings" onClick={onOpenSettings}>
          <GearIcon />
          <span className="rail-label">Ajustes</span>
        </button>

        <button type="button" className="rail-user" onClick={onOpenSettings}>
          {avatarImage ? (
            <img className="avatar is-photo is-rail" src={avatarImage} alt="" />
          ) : (
            <span
              className="avatar"
              style={{ background: avatarColor ?? colorFor(userName) }}
              aria-hidden="true"
            >
              {userName.trim().charAt(0).toUpperCase() || '?'}
            </span>
          )}
          <span className="rail-user-name">{userName}</span>
        </button>
      </div>
    </aside>
  );
}
