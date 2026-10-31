import { useState } from 'react';
import { browser } from 'wxt/browser';
import { setDragTab } from '@/lib/drag';
import { groupColor } from '@/lib/tabColors';
import { Favicon } from './Favicon';
import { requestTabGroups, useOpenTabs, type OpenTab, type TabGroup } from '../hooks/useOpenTabs';

interface Props {
  currentWindowId: number | null;
  busy: boolean;
  onDragState: (dragging: boolean) => void;
  onSaveWindow: () => void;
  onSaveAndClose: () => void;
  onSaveGroup: (name: string, color: string, tabs: OpenTab[]) => void;
}

/**
 * Panel derecho: pestañas abiertas ahora, agrupadas por ventana y por **grupo de
 * pestañas** de Chrome (con su color), que es lo que hace legible una ventana
 * con veinte pestañas.
 */
export function OpenTabsPanel({
  currentWindowId,
  busy,
  onDragState,
  onSaveWindow,
  onSaveAndClose,
  onSaveGroup,
}: Props) {
  const { tabs, groups, refresh } = useOpenTabs();
  const [expanded, setExpanded] = useState<Set<number>>(new Set());

  const toggle = (id: number) =>
    setExpanded((current) => {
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

  const enableGroups = async () => {
    if (await requestTabGroups()) refresh();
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
        <button type="button" className="ghost-icon" title="Actualizar" onClick={refresh}>
          ↻
        </button>
      </header>

      <button type="button" className="tabs-save" onClick={onSaveWindow} disabled={busy}>
        Guardar esta ventana como sesión
      </button>

      <button type="button" className="tabs-save is-danger" onClick={onSaveAndClose} disabled={busy}>
        Guardar y cerrar las pestañas
      </button>

      {groups === null && (
        <button type="button" className="tabs-enable" onClick={() => void enableGroups()}>
          Activar colores de grupos de pestañas
        </button>
      )}

      <div className="tabs-groups">
        {windows.map((win) => (
          <section key={win.windowId} className="tabs-window">
            <div className="tabs-group-head">
              <span>{win.label}</span>
              <span className="tabs-group-count">
                {win.total} {win.total === 1 ? 'pestaña' : 'pestañas'}
              </span>
            </div>

            {win.groups.map(({ group, tabs: groupTabs }) => {
              const color = groupColor(group.color);
              const open = expanded.has(group.id);

              return (
                <div key={`g${group.id}`} className="tab-group" style={{ borderColor: color }}>
                  <div
                    className="tab-group-head"
                    onClick={() => toggle(group.id)}
                    title="Mostrar u ocultar las pestañas del grupo"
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
