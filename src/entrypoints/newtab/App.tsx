import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { browser } from 'wxt/browser';
import {
  addCards,
  cardsByList,
  createList,
  createSession,
  createSpace,
  deleteCard,
  deleteList,
  ensureDefaultSpace,
  listLists,
  listSessions,
  listSpaces,
  mergeLists,
  moveCard,
  moveList,
  renameList,
  searchCards,
  sessionUrls,
  setListColor,
  sortListByTitle,
  updateCard,
  updateSpace,
} from '@/db/repo';
import { exportFileName, exportToJson } from '@/db/backup';
import { loadExpandedLists, loadPrefs, saveExpandedLists, savePrefs, type CollectionOrder, type TabsView } from '@/db/uiState';
import { importAnyFile } from '@/db/toby';
import type { Card, Space, TabList } from '@/db/types';
import type { DragTab } from '@/lib/drag';
import { hostOf, isSavableUrl } from '@/lib/url';
import { SpaceRail, type Section } from './components/SpaceRail';
import { CollectionSection } from './components/CollectionSection';
import { CollectionToolbar } from './components/CollectionToolbar';
import { OpenTabsPanel } from './components/OpenTabsPanel';
import { TabCard } from './components/TabCard';
import { TabEditor } from './components/TabEditor';
import { ExpandIcon, PencilIcon } from './components/icons';
import { ConfirmDialog } from './components/ConfirmDialog';
import { colorFor } from './components/Favicon';
import { COLOR_OPTIONS } from '@/lib/tabColors';
import { useCurrentWindowId, type OpenTab } from './hooks/useOpenTabs';

const EMPTY_LISTS: TabList[] = [];
const EMPTY_CARDS: Card[] = [];
const EMPTY_GROUPED: Record<string, Card[]> = {};
const EMPTY_SPACES: Space[] = [];

/** "Ventana · 31 oct, 12:54" */
function sessionName(date = new Date()): string {
  const stamp = new Intl.DateTimeFormat('es', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
  return `Ventana · ${stamp}`;
}

/** Color siguiente en la paleta (para el chip del espacio). */
function nextColor(current: string | null): string {
  const index = COLOR_OPTIONS.findIndex((option) => option.hex === current);
  return COLOR_OPTIONS[(index + 1) % COLOR_OPTIONS.length]!.hex;
}

export default function App() {
  const [spaceId, setSpaceId] = useState<string | null>(null);
  const [section, setSection] = useState<Section>('collections');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [expandedReady, setExpandedReady] = useState(false);
  const [order, setOrder] = useState<CollectionOrder>('custom');
  const [view, setView] = useState<TabsView>('card');
  const [colorFilter, setColorFilter] = useState<string | null>(null);
  const [prefsReady, setPrefsReady] = useState(false);
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [busy, setBusy] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [editing, setEditing] = useState<Card | null>(null);
  const [editingSpace, setEditingSpace] = useState(false);
  const [spaceName, setSpaceName] = useState('');
  const [spaceColor, setSpaceColor] = useState<string | null>(null);
  const [merge, setMerge] = useState<{ source: TabList; target: TabList } | null>(null);
  const [panelOpen, setPanelOpen] = useState(true);
  const searchRef = useRef<HTMLInputElement>(null);

  const currentWindowId = useCurrentWindowId();

  useEffect(() => {
    void ensureDefaultSpace().then((space) => setSpaceId(space.id));
  }, []);

  const spaces = useLiveQuery(() => listSpaces(), [], EMPTY_SPACES);

  const collections = useLiveQuery(
    () => (spaceId ? listLists(spaceId) : Promise.resolve(EMPTY_LISTS)),
    [spaceId],
    EMPTY_LISTS,
  );

  const sessions = useLiveQuery(
    () => (spaceId ? listSessions(spaceId) : Promise.resolve(EMPTY_LISTS)),
    [spaceId],
    EMPTY_LISTS,
  );

  const grouped = useLiveQuery(
    () => (spaceId ? cardsByList(spaceId) : Promise.resolve(EMPTY_GROUPED)),
    [spaceId],
    EMPTY_GROUPED,
  );

  // Dexie deja el resultado anterior hasta resolver la nueva consulta al
  // cambiar de espacio; filtrar por `spaceId` evita mostrar listas ajenas.
  const spaceCollections = useMemo(
    () => collections.filter((list) => list.spaceId === spaceId),
    [collections, spaceId],
  );

  const spaceSessions = useMemo(
    () => sessions.filter((list) => list.spaceId === spaceId),
    [sessions, spaceId],
  );

  const results = useLiveQuery(
    () => (spaceId && query.trim() ? searchCards(spaceId, query) : Promise.resolve(EMPTY_CARDS)),
    [spaceId, query],
    EMPTY_CARDS,
  );

  const listNames = useMemo(() => {
    const map = new Map<string, string>();
    for (const list of [...spaceCollections, ...spaceSessions]) map.set(list.id, list.name);
    return map;
  }, [spaceCollections, spaceSessions]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(timer);
  }, [toast]);

  // Atajos: `/` enfoca la búsqueda, `Esc` la limpia. Como en Toby.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target !== null &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);

      if (event.key === '/' && !typing) {
        event.preventDefault();
        searchRef.current?.focus();
      }
      if (event.key === 'Escape' && query !== '') setQuery('');
    };

    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [query]);

  // Recuerda qué colecciones dejó abiertas el usuario.
  useEffect(() => {
    void loadExpandedLists().then((ids) => {
      setExpanded(new Set(ids));
      setExpandedReady(true);
    });
  }, []);

  useEffect(() => {
    if (expandedReady) void saveExpandedLists([...expanded]);
  }, [expanded, expandedReady]);

  // Orden, vista y filtro: preferencias locales, también recordadas.
  useEffect(() => {
    void loadPrefs().then((prefs) => {
      setOrder(prefs.order);
      setView(prefs.view);
      setColorFilter(prefs.colorFilter);
      setPrefsReady(true);
    });
  }, []);

  useEffect(() => {
    if (prefsReady) void savePrefs({ order, view, colorFilter });
  }, [order, view, colorFilter, prefsReady]);

  const searching = query.trim().length > 0;
  const lists = section === 'sessions' ? spaceSessions : spaceCollections;
  const activeSpace = spaces.find((space) => space.id === spaceId) ?? null;
  const totalTabs = useMemo(
    () => Object.values(grouped).reduce((total, cards) => total + cards.length, 0),
    [grouped],
  );

  /** Colecciones visibles según filtro de color y orden elegido. */
  const visibleLists = useMemo(() => {
    const filtered = colorFilter ? lists.filter((list) => list.color === colorFilter) : lists;
    if (order === 'custom') return filtered;

    const sorted = [...filtered];
    if (order === 'alpha') {
      sorted.sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }));
    }
    if (order === 'modified') sorted.sort((a, b) => b.updatedAt - a.updatedAt);
    if (order === 'created') sorted.sort((a, b) => b.createdAt - a.createdAt);
    return sorted;
  }, [lists, order, colorFilter]);

  // ---------------------------------------------------------------------------
  // Espacios y navegación
  // ---------------------------------------------------------------------------

  const selectSpace = (id: string) => {
    setSpaceId(id);
    setQuery('');
  };

  const addSpace = async (name: string) => {
    const space = await createSpace(name);
    selectSpace(space.id);
    setSection('collections');
    setToast(`Espacio "${space.name}" creado`);
  };

  const startSpaceEdit = () => {
    if (!activeSpace) return;
    setSpaceName(activeSpace.name);
    setSpaceColor(activeSpace.color ?? null);
    setEditingSpace(true);
  };

  const saveSpaceEdit = async () => {
    if (!activeSpace) return;
    const name = spaceName.trim();
    if (!name) return;
    await updateSpace(activeSpace.id, { name, color: spaceColor });
    setEditingSpace(false);
    setToast('Espacio actualizado');
  };

  const toggle = (id: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const expandAll = () => setExpanded(new Set(lists.map((list) => list.id)));
  const collapseAll = () => setExpanded(new Set());

  // ---------------------------------------------------------------------------
  // Pestañas abiertas → colecciones
  // ---------------------------------------------------------------------------

  const saveTab = async (listId: string, tab: DragTab) => {
    const { added, skipped } = await addCards(listId, [tab]);
    setToast(skipped > 0 ? 'Esa pestaña ya estaba' : added > 0 ? 'Pestaña guardada' : 'No se pudo guardar');
  };

  const dropOnList = async (list: TabList, tab: DragTab) => {
    setDragActive(false);
    await saveTab(list.id, tab);
  };

  /** Mueve o reordena una tarjeta ya guardada. */
  const dropCardOn = async (cardId: string, targetList: TabList, index: number) => {
    const source = Object.values(grouped).find((cards) => cards.some((card) => card.id === cardId));
    const from = source?.[0]?.listId ?? null;

    await moveCard(cardId, targetList.id, index);
    setToast(from === targetList.id ? 'Pestaña reordenada' : `Movida a ${targetList.name}`);
  };

  const saveCurrentInto = async (list: TabList) => {
    setBusy(true);
    try {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (!isSavableUrl(tab?.url)) {
        setToast('Esta pestaña no se puede guardar');
        return;
      }
      await saveTab(list.id, {
        url: tab.url,
        title: tab.title ?? tab.url,
        favIconUrl: tab.favIconUrl ?? null,
      });
    } finally {
      setBusy(false);
    }
  };

  /** Guarda un grupo de pestañas de Chrome como colección nueva, con su color. */
  const saveGroupAsCollection = async (name: string, color: string, groupTabs: OpenTab[]) => {
    if (!spaceId) return;
    setBusy(true);
    try {
      const list = await createList(spaceId, name, 'collection', color);
      const { added, skipped } = await addCards(
        list.id,
        groupTabs.map((tab) => ({ url: tab.url, title: tab.title, favIconUrl: tab.favIconUrl })),
      );
      setSection('collections');
      setExpanded(new Set([list.id]));
      setQuery('');
      setToast(
        `Grupo guardado · ${added} pestañas${skipped > 0 ? ` · ${skipped} repetidas` : ''}`,
      );
    } finally {
      setBusy(false);
    }
  };

  /** Pestañas guardables de una ventana concreta. */
  const windowTabs = async (windowId: number) => {
    const tabs = await browser.tabs.query({ windowId });
    return tabs.flatMap((tab) =>
      tab.id !== undefined && isSavableUrl(tab.url)
        ? [{ id: tab.id, url: tab.url, title: tab.title ?? tab.url, favIconUrl: tab.favIconUrl ?? null }]
        : [],
    );
  };

  const saveSession = async (windowId: number) => {
    if (!spaceId) return;
    setBusy(true);
    try {
      const tabs = await windowTabs(windowId);
      if (tabs.length === 0) {
        setToast('No hay pestañas web en esa ventana');
        return;
      }
      const { list, added } = await createSession(spaceId, sessionName(), tabs);
      setSection('sessions');
      setExpanded(new Set([list.id]));
      setQuery('');
      setToast(`Sesión guardada · ${added} pestañas`);
    } finally {
      setBusy(false);
    }
  };

  const saveSessionAndClose = async (windowId: number) => {
    if (!spaceId) return;

    const tabs = await windowTabs(windowId);
    if (tabs.length === 0) {
      setToast('No hay pestañas web en esa ventana');
      return;
    }

    const ok = window.confirm(
      `Se guardarán ${tabs.length} pestañas como sesión y se cerrarán.\n\nLa pestaña de Tabbitat queda abierta.\n¿Seguir?`,
    );
    if (!ok) return;

    setBusy(true);
    try {
      const { list } = await createSession(spaceId, sessionName(), tabs);
      await browser.tabs.remove(tabs.map((tab) => tab.id));
      setSection('sessions');
      setExpanded(new Set([list.id]));
      setQuery('');
      setToast(`Guardadas y cerradas · ${tabs.length} pestañas`);
    } finally {
      setBusy(false);
    }
  };

  /** Agrupa en Chrome todas las pestañas sueltas de una ventana. */
  const groupAll = async (windowId: number) => {
    setBusy(true);
    try {
      const tabs = await browser.tabs.query({ windowId });
      const pending = tabs.filter(
        (tab) => tab.id !== undefined && isSavableUrl(tab.url) && tab.groupId === -1,
      );

      if (pending.length === 0) {
        setToast('No hay pestañas sueltas que agrupar');
        return;
      }

      const ids = pending.map((tab) => tab.id as number) as [number, ...number[]];
      const groupId = (await browser.tabs.group({ tabIds: ids })) as unknown as number;

      // Nombre sin IA: si todas son del mismo sitio, ese; si no, "Pestañas".
      const hosts = [...new Set(pending.map((tab) => hostOf(tab.url ?? '')))].filter(Boolean);
      await browser.tabGroups.update(groupId, {
        title: hosts.length === 1 ? hosts[0]! : 'Pestañas',
      });

      setToast(`${ids.length} pestañas agrupadas`);
    } finally {
      setBusy(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Acciones sobre listas
  // ---------------------------------------------------------------------------

  const addCollection = async (name: string) => {
    if (!spaceId) return;
    const list = await createList(spaceId, name);
    setSection('collections');
    setExpanded(new Set([list.id]));
    setQuery('');
    setCreating(false);
    setDraftName('');
    setToast('Colección creada');
  };

  const submitCollection = (event: FormEvent) => {
    event.preventDefault();
    const name = draftName.trim();
    if (!name) {
      setCreating(false);
      return;
    }
    void addCollection(name);
  };

  const openAll = async (list: TabList) => {
    const rows = grouped[list.id] ?? [];
    for (const card of rows) await browser.tabs.create({ url: card.url, active: false });
    setToast(`${rows.length} pestañas abiertas`);
  };

  const restoreSession = async (list: TabList) => {
    const urls = await sessionUrls(list.id);
    if (urls.length === 0) {
      setToast('Esta sesión está vacía');
      return;
    }
    await browser.windows.create({ url: urls });
    setToast(`Sesión restaurada · ${urls.length} pestañas`);
  };

  const removeList = async (list: TabList) => {
    const ok = window.confirm(`¿Borrar "${list.name}" y sus pestañas guardadas?`);
    if (!ok) return;
    await deleteList(list.id);
    setExpanded((current) => {
      const next = new Set(current);
      next.delete(list.id);
      return next;
    });
    setToast(list.kind === 'session' ? 'Sesión borrada' : 'Colección borrada');
  };

  const sortList = async (list: TabList) => {
    await sortListByTitle(list.id);
    setToast('Ordenado por título');
  };

  const colorList = async (list: TabList, color: string | null) => {
    await setListColor(list.id, color);
    setToast(color ? 'Color aplicado' : 'Color quitado');
  };

  /** Suelta una colección sobre otra: reordena o propone fusionarlas. */
  const dropListOn = async (sourceId: string, target: TabList, zone: 'before' | 'after' | 'merge') => {
    if (sourceId === target.id) return;

    const source = [...spaceCollections, ...spaceSessions].find((list) => list.id === sourceId);
    if (!source || source.kind !== target.kind) return;

    if (zone === 'merge') {
      setMerge({ source, target });
      return;
    }

    await moveList(sourceId, target.id, zone);
    setToast('Orden actualizado');
  };

  const confirmMerge = async () => {
    if (!merge) return;
    const moved = await mergeLists(merge.source.id, merge.target.id);
    setMerge(null);
    setToast(`“${merge.source.name}” se unió a “${merge.target.name}” · ${moved} pestañas`);
  };

  // ---------------------------------------------------------------------------
  // Respaldo
  // ---------------------------------------------------------------------------

  const exportAll = async () => {
    try {
      const json = await exportToJson();
      const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = exportFileName();
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setToast('Respaldo descargado');
    } catch {
      setToast('No se pudo exportar');
    }
  };

  const importFile = async (file: File) => {
    if (!spaceId) return;
    setBusy(true);
    try {
      const { source, result, skipped } = await importAnyFile(await file.text());
      const parts = [
        `${result.cardsAdded} pestañas`,
        `${result.listsCreated} listas nuevas`,
        result.spacesCreated > 0 ? `${result.spacesCreated} espacios nuevos` : null,
        result.cardsSkipped > 0 ? `${result.cardsSkipped} repetidas` : null,
        skipped > 0 ? `${skipped} notas omitidas` : null,
      ].filter((part): part is string => part !== null);
      setToast(`${source === 'toby' ? 'Toby' : 'Respaldo'} importado: ${parts.join(' · ')}`);
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'No se pudo importar');
    } finally {
      setBusy(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  return (
    <div className={`shell${dragActive ? ' is-dragging' : ''}${panelOpen ? '' : ' is-panel-closed'}`}>
      <SpaceRail
        spaces={spaces}
        spaceId={spaceId}
        section={section}
        query={query}
        collectionCount={spaceCollections.length}
        sessionCount={spaceSessions.length}
        busy={busy}
        searchRef={searchRef}
        onSelectSpace={selectSpace}
        onCreateSpace={(name) => void addSpace(name)}
        onSection={(next) => {
          setSection(next);
          setQuery('');
        }}
        onQuery={setQuery}
        onExport={() => void exportAll()}
        onImportFile={(file) => void importFile(file)}
      />

      <main className="canvas">
        <div className="canvas-scroll">
          {searching ? (
            <div className="view-head">
              <div className="space-head">
                <h1>Resultados</h1>
                <span className="space-sep" aria-hidden="true" />
                <span className="space-stat">
                  {results.length} {results.length === 1 ? 'pestaña' : 'pestañas'} para “{query.trim()}”
                </span>
              </div>
            </div>
          ) : (
            <>
              <div className="view-head">
                <div className="space-head">
                  {editingSpace ? (
                    <form
                      className="space-edit"
                      onSubmit={(event) => {
                        event.preventDefault();
                        void saveSpaceEdit();
                      }}
                    >
                      <button
                        type="button"
                        className="space-chip is-editable"
                        style={{ background: spaceColor ?? colorFor(spaceName) }}
                        title="Color del espacio"
                        onClick={() => setSpaceColor(nextColor(spaceColor))}
                      />
                      <input
                        autoFocus
                        value={spaceName}
                        onChange={(event) => setSpaceName(event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Escape') setEditingSpace(false);
                        }}
                      />
                      <div className="space-palette">
                        <button
                          type="button"
                          className={`swatch-btn is-none${spaceColor === null ? ' is-checked' : ''}`}
                          title="Sin color"
                          onClick={() => setSpaceColor(null)}
                        />
                        {COLOR_OPTIONS.map((option) => (
                          <button
                            key={option.name}
                            type="button"
                            className={`swatch-btn${spaceColor === option.hex ? ' is-checked' : ''}`}
                            title={option.label}
                            style={{ background: option.hex }}
                            onClick={() => setSpaceColor(option.hex)}
                          />
                        ))}
                      </div>
                      <button type="submit" className="button">
                        Guardar
                      </button>
                      <button type="button" className="button ghost" onClick={() => setEditingSpace(false)}>
                        Cancelar
                      </button>
                    </form>
                  ) : (
                    <>
                      <span
                        className="space-chip"
                        style={{ background: activeSpace?.color ?? colorFor(activeSpace?.name ?? '') }}
                        aria-hidden="true"
                      />
                      <h1 onDoubleClick={startSpaceEdit} title="Doble clic para editar el espacio">
                        {activeSpace?.name ?? 'Tus pestañas'}
                      </h1>
                      <button
                        type="button"
                        className="ghost-icon space-pencil"
                        title="Editar nombre y color del espacio"
                        onClick={startSpaceEdit}
                      >
                        <PencilIcon />
                      </button>
                      <span className="space-sep" aria-hidden="true" />
                      <span className="space-stat">
                        {lists.length} {section === 'sessions' ? 'sesiones' : 'colecciones'}
                      </span>
                      <span className="space-sep" aria-hidden="true" />
                      <span className="space-stat">{totalTabs} pestañas</span>
                    </>
                  )}
                </div>
              </div>

              <div className="board-head">
                <CollectionToolbar
                  order={order}
                  view={view}
                  colorFilter={colorFilter}
                  onOrder={setOrder}
                  onView={setView}
                  onColorFilter={setColorFilter}
                  onExpandAll={expandAll}
                  onCollapseAll={collapseAll}
                />

                <div className="board-actions">
                  {creating ? (
                    <form className="inline-create" onSubmit={submitCollection}>
                      <input
                        autoFocus
                        value={draftName}
                        placeholder="Nombre de la colección"
                        onChange={(event) => setDraftName(event.target.value)}
                        onBlur={() => {
                          if (!draftName.trim()) setCreating(false);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'Escape') {
                            setDraftName('');
                            setCreating(false);
                          }
                        }}
                      />
                    </form>
                  ) : (
                    <button type="button" className="button" onClick={() => setCreating(true)}>
                      + Nueva colección
                    </button>
                  )}
                  {section === 'sessions' && (
                    <button
                      type="button"
                      className="button ghost"
                      onClick={() => void saveSession(currentWindowId ?? browser.windows.WINDOW_ID_CURRENT)}
                      disabled={busy}
                    >
                      + Guardar ventana
                    </button>
                  )}
                </div>
              </div>
            </>
          )}

          {searching ? (
            results.length === 0 ? (
              <p className="empty-small">Nada por aquí. Prueba con otra palabra.</p>
            ) : (
              <div className={`tabs-grid is-${view}`}>
                {results.map((card) => (
                  <TabCard
                    key={card.id}
                    card={card}
                    listName={listNames.get(card.listId)}
                    onOpen={(row) => void browser.tabs.create({ url: row.url })}
                    onDelete={(row) => void deleteCard(row.id)}
                    onEdit={setEditing}
                  />
                ))}
              </div>
            )
          ) : lists.length === 0 ? (
            <div className="empty">
              <p className="empty-title">{section === 'sessions' ? 'Aún no hay sesiones' : 'Tu hábitat está vacío'}</p>
              <p className="empty-text">
                {section === 'sessions'
                  ? 'Guarda la ventana actual con “Guardar ventana”.'
                  : 'Crea una colección y arrastra pestañas desde el panel derecho.'}
              </p>
            </div>
          ) : visibleLists.length === 0 ? (
            <div className="empty">
              <p className="empty-title">Ninguna colección con ese color</p>
              <p className="empty-text">Cambia el filtro para volver a verlas todas.</p>
            </div>
          ) : (
            <div className="collections">
              {visibleLists.map((list) => (
                <CollectionSection
                  key={list.id}
                  list={list}
                  cards={grouped[list.id] ?? EMPTY_CARDS}
                  view={view}
                  expanded={expanded.has(list.id)}
                  dragging={dragActive}
                  onToggle={() => toggle(list.id)}
                  onOpenCard={(card) => void browser.tabs.create({ url: card.url })}
                  onEditCard={setEditing}
                  onDeleteCard={(card) => void deleteCard(card.id)}
                  onOpenAll={() => void openAll(list)}
                  onRestore={() => void restoreSession(list)}
                  onSaveCurrent={() => void saveCurrentInto(list)}
                  onRename={(name) => void renameList(list.id, name)}
                  onSort={() => void sortList(list)}
                  onDelete={() => void removeList(list)}
                  onColor={(color) => void colorList(list, color)}
                  onDropTab={(tab) => void dropOnList(list, tab)}
                  onDropCard={(cardId, index) => void dropCardOn(cardId, list, index)}
                  onDropList={(sourceId, zone) => void dropListOn(sourceId, list, zone)}
                />
              ))}
            </div>
          )}
        </div>
      </main>

      {panelOpen ? (
        <OpenTabsPanel
          currentWindowId={currentWindowId}
          busy={busy}
          onDragState={setDragActive}
          onClose={() => setPanelOpen(false)}
          onSaveSession={(windowId) => void saveSession(windowId)}
          onSaveSessionAndClose={(windowId) => void saveSessionAndClose(windowId)}
          onGroupAll={(windowId) => void groupAll(windowId)}
          onSaveGroup={(name, color, tabs) => void saveGroupAsCollection(name, color, tabs)}
        />
      ) : (
        <button
          type="button"
          className="panel-reopen"
          title="Abrir pestañas"
          onClick={() => setPanelOpen(true)}
        >
          <ExpandIcon />
        </button>
      )}

      {editing && (
        <TabEditor
          card={editing}
          onClose={() => setEditing(null)}
          onSave={(changes) => {
            void updateCard(editing.id, changes).then(() => {
              setEditing(null);
              setToast('Pestaña actualizada');
            });
          }}
        />
      )}

      {merge && (
        <ConfirmDialog
          title="¿Combinar colecciones?"
          body={`“${merge.source.name}” se combinará con “${merge.target.name}”. Sus pestañas pasan a la segunda y la primera desaparece.`}
          confirmLabel="Combinar"
          onCancel={() => setMerge(null)}
          onConfirm={() => void confirmMerge()}
        />
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
