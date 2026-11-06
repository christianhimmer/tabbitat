import { useEffect, useRef, useState } from 'react';
import { browser } from 'wxt/browser';
import { setDragTab } from '@/lib/drag';
import { groupColor } from '@/lib/tabColors';
import { Favicon } from './Favicon';
import { CollapseIcon, SaveIcon, StackIcon } from './icons';
import { useOpenTabs, type OpenTab, type TabGroup } from '../hooks/useOpenTabs';

interface Props {
  currentWindowId: number | null;
  busy: boolean;
  onDragState: (dragging: boolean) => void;
  onClose: () => void;
  onSaveSession: (windowId: number) => void;
  onSaveSessionAndClose: (windowId: number) => void;
  onGroupAll: (windowId: number) => void;
  onSaveGroup: (name: string, color: string, tabs: OpenTab[]) => void;
}

/**
 * Panel derecho: pestañas abiertas ahora, agrupadas por ventana y por **grupo de
 * pestañas** de Chrome (con su color).
 *
 * Las acciones de la cabecera van en iconos con tooltip, como en Toby: guardar
 * la sesión (con la variante de cerrar las pestañas) y agrupar todo.
 */
const COLLAPSED_KEY = 'tabbitat:collapsedGroups';

/** Los grupos arrancan abiertos; se recuerda solo lo que el usuario cierra. */
function loadCollapsed(): Set<number> {
  try {
    const raw = sessionStorage.getItem(COLLAPSED_KEY);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((id): id is number => typeof id === 'number'));
  } catch {
    return new Set();
  }
}

export function OpenTabsPanel({
  currentWindowId,
  busy,
  onDragState,
  onClose,
  onSaveSession,
  onSaveSessionAndClose,
  onGroupAll,
  onSaveGroup,
}: Props) {
  const { tabs, groups, refresh } = useOpenTabs();
  const [collapsed, setCollapsed] = useState<Set<number>>(loadCollapsed);
  const [menuFor, setMenuFor] = useState<number | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      sessionStorage.setItem(COLLAPSED_KEY, JSON.stringify([...collapsed]));
    } catch {
      // sessionStorage puede fallar en modo privado; no es crítico.
    }
  }, [collapsed]);

  useEffect(() => {
    if (menuFor === null) return;
    const close = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setMenuFor(null);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [menuFor]);

  const toggle = (id: number) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const focusTab = async (tab: OpenTab) => {
    await browser.tabs.update(tab.id, { active: true });
    await browser.windows.update(tab.windowId, { focused: true });
  };

  const closeTab = async (tab: OpenTab) => {
    await browser.tabs.remove(tab.id);
  };

  const closeGroup = async (group: TabGroup, groupTabs: OpenTab[]) => {
    const ok = window.confirm(`¿Cerrar las ${groupTabs.length} pestañas de "${group.title || 'este grupo'}"?`);
    if (!ok) return;
    await browser.tabs.remove(groupTabs.map((tab) => tab.id));
  };

  const windows = groupByWindow(tabs, groups, currentWindowId);

  const renderTab = (tab: OpenTab) => (
    <div
      key={tab.id}
      className="open-tab"
      draggable
      title={`${tab.title}\n${tab.url}\nArrástrala a una colección`}
      onDragStart={(event) => {
        setDragTab(event, { url: tab.url, title: tab.title, favIconUrl: tab.favIconUrl });
        onDragState(true);
      }}
      onDragEnd={() => onDragState(false)}
      onClick={() => void focusTab(tab)}
    >
      <Favicon url={tab.url} favIconUrl={tab.favIconUrl} size={16} />
      <span className="open-tab-title">{tab.title}</span>
      <button
        type="button"
        className="ghost-icon"
        title="Cerrar pestaña"
        onClick={(event) => {
          event.stopPropagation();
          void closeTab(tab);
        }}
      >
        ×
      </button>
    </div>
  );

  return (
    <aside className="tabs-panel">
      <header className="tabs-head">
        <h2>Pestañas abiertas</h2>
        <button type="button" className="ghost-icon" title="Cerrar panel" onClick={onClose}>
          <CollapseIcon />
        </button>
      </header>

      <div className="tabs-groups">
        {windows.map((win) => (
          <section key={win.windowId} className="tabs-window">
            <div className="tabs-window-head">
              <div className="tabs-window-info">
                <span className="tabs-window-name">{win.label}</span>
                <span className="tabs-window-count">
                  {win.total} {win.total === 1 ? 'pestaña' : 'pestañas'}
                </span>
              </div>

              <div className="tabs-window-tools" ref={menuFor === win.windowId ? menuRef : undefined}>
                <button
                  type="button"
                  className="tip ghost-icon"
                  data-tip="Guardar sesión"
                  disabled={busy || win.total === 0}
                  onClick={() => setMenuFor(menuFor === win.windowId ? null : win.windowId)}
                >
                  <SaveIcon />
                </button>

                <button
                  type="button"
                  className="tip ghost-icon"
                  data-tip="Agrupar todos"
                  disabled={busy || win.total === 0}
                  onClick={() => onGroupAll(win.windowId)}
                >
                  <StackIcon />
                </button>

                {menuFor === win.windowId && (
                  <div className="menu">
                    <button
                      type="button"
                      onClick={() => {
                        setMenuFor(null);
                        onSaveSession(win.windowId);
                      }}
                    >
                      Guardar y mantener abiertas
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuFor(null);
                        onSaveSessionAndClose(win.windowId);
                      }}
                    >
                      Guardar y cerrar las pestañas
                    </button>
                  </div>
                )}
              </div>
            </div>

            {win.groups.map(({ group, tabs: groupTabs }) => {
              const color = groupColor(group.color);
              const open = !collapsed.has(group.id);

              return (
                <div key={`g${group.id}`} className="tab-group" style={{ borderColor: color }}>
                  <div
                    className="tab-group-head"
                    onClick={() => toggle(group.id)}
                    title={open ? 'Ocultar las pestañas del grupo' : 'Mostrar las pestañas del grupo'}
                  >
                    <span className="tab-group-dot" style={{ background: color }} aria-hidden="true" />
                    <span className="tab-group-name">{group.title || 'Grupo sin nombre'}</span>
                    <span className="tab-group-count">{groupTabs.length}</span>
                    <button
                      type="button"
                      className="ghost-icon"
                      title="Guardar el grupo como colección"
                      onClick={(event) => {
                        event.stopPropagation();
                        onSaveGroup(group.title || 'Grupo', color, groupTabs);
                      }}
                    >
                      ＋
                    </button>
                    <button
                      type="button"
                      className="ghost-icon"
                      title="Cerrar las pestañas del grupo"
                      onClick={(event) => {
                        event.stopPropagation();
                        void closeGroup(group, groupTabs);
                      }}
                    >
                      ×
                    </button>
                  </div>

                  {open && groupTabs.map(renderTab)}
                </div>
              );
            })}

            {win.ungrouped.map(renderTab)}

            {win.total === 0 && <p className="rail-hint">No hay pestañas web.</p>}
          </section>
        ))}

        {windows.length === 0 && <p className="rail-hint">No hay pestañas web abiertas.</p>}
      </div>
    </aside>
  );
}

interface WindowSlice {
  windowId: number;
  label: string;
  groups: Array<{ group: TabGroup; tabs: OpenTab[] }>;
  ungrouped: OpenTab[];
  total: number;
}

function groupByWindow(
  tabs: OpenTab[],
  groups: TabGroup[] | null,
  currentWindowId: number | null,
): WindowSlice[] {
  const windowIds = [...new Set(tabs.map((tab) => tab.windowId))];
  if (currentWindowId !== null && !windowIds.includes(currentWindowId)) {
    windowIds.push(currentWindowId);
  }
  windowIds.sort((a, b) => {
    if (a === currentWindowId) return -1;
    if (b === currentWindowId) return 1;
    return a - b;
  });

  return windowIds.map((windowId, index) => {
    const windowTabs = tabs
      .filter((tab) => tab.windowId === windowId)
      .sort((a, b) => a.index - b.index);

    const windowGroups = (groups ?? []).filter((group) => group.windowId === windowId);

    const withTabs = windowGroups.map((group) => ({
      group,
      tabs: windowTabs.filter((tab) => tab.groupId === group.id),
    }));

    // Ordena los grupos por la posición de su primera pestaña.
    withTabs.sort((a, b) => (a.tabs[0]?.index ?? 0) - (b.tabs[0]?.index ?? 0));

    const grouped = new Set(withTabs.map((entry) => entry.group.id));
    const ungrouped = windowTabs.filter(
      (tab) => tab.groupId === -1 || !grouped.has(tab.groupId),
    );

    return {
      windowId,
      label: windowId === currentWindowId ? 'Esta ventana' : `Ventana ${index + 1}`,
      groups: withTabs.filter((entry) => entry.tabs.length > 0),
      ungrouped,
      total: windowTabs.length,
    };
  });
}
