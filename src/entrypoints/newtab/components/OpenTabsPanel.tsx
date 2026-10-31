import { browser } from 'wxt/browser';
import { setDragTab } from '@/lib/drag';
import { Favicon } from './Favicon';
import { useOpenTabs, type OpenTab } from '../hooks/useOpenTabs';

interface Props {
  currentWindowId: number | null;
  busy: boolean;
  onDragState: (dragging: boolean) => void;
  onSaveWindow: () => void;
  onSaveAndClose: () => void;
}

/**
 * Panel derecho: pestañas abiertas ahora, agrupadas por ventana.
 * Se arrastran a una colección para guardarlas.
 */
export function OpenTabsPanel({ currentWindowId, busy, onDragState, onSaveWindow, onSaveAndClose }: Props) {
  const { tabs, refresh } = useOpenTabs();
  const groups = groupByWindow(tabs, currentWindowId);

  const focusTab = async (tab: OpenTab) => {
    await browser.tabs.update(tab.id, { active: true });
    await browser.windows.update(tab.windowId, { focused: true });
  };

  const closeTab = async (tab: OpenTab) => {
    await browser.tabs.remove(tab.id);
  };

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

      <div className="tabs-groups">
        {groups.map((group) => (
          <section key={group.windowId} className="tabs-group">
            <div className="tabs-group-head">
              <span>{group.label}</span>
              <span className="tabs-group-count">{group.tabs.length}</span>
            </div>

            {group.tabs.map((tab) => (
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
            ))}
          </section>
        ))}

        {tabs.length === 0 && <p className="rail-hint">No hay pestañas web abiertas.</p>}
      </div>
    </aside>
  );
}

interface TabGroup {
  windowId: number;
  label: string;
  tabs: OpenTab[];
}

function groupByWindow(tabs: OpenTab[], currentWindowId: number | null): TabGroup[] {
  const byWindow = new Map<number, OpenTab[]>();

  for (const tab of tabs) {
    const bucket = byWindow.get(tab.windowId) ?? [];
    bucket.push(tab);
    byWindow.set(tab.windowId, bucket);
  }

  const groups: TabGroup[] = [];
  let index = 0;

  for (const [windowId, list] of byWindow) {
    index += 1;
    groups.push({
      windowId,
      label: windowId === currentWindowId ? 'Esta ventana' : `Ventana ${index}`,
      tabs: [...list].sort((a, b) => a.index - b.index),
    });
  }

  return groups.sort((a, b) => {
    if (a.windowId === currentWindowId) return -1;
    if (b.windowId === currentWindowId) return 1;
    return a.windowId - b.windowId;
  });
}
