import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { browser } from 'wxt/browser';
import {
  addCards,
  countCardsByList,
  createList,
  createSession,
  deleteCard,
  deleteList,
  ensureDefaultSpace,
  listCards,
  listLists,
  listSessions,
  listSpaces,
  searchCards,
  sessionUrls,
} from '@/db/repo';
import { exportFileName, exportToJson } from '@/db/backup';
import { importAnyFile } from '@/db/toby';
import { cardTitle, type Card, type Space, type TabList } from '@/db/types';
import { hostOf, initialOf, isSavableUrl } from '@/lib/url';

const EMPTY_LISTS: TabList[] = [];
const EMPTY_CARDS: Card[] = [];
const EMPTY_COUNTS: Record<string, number> = {};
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

export default function App() {
  const [spaceId, setSpaceId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  // Espacio personal: se crea la primera vez y queda estable.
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

  const counts = useLiveQuery(
    () => (spaceId ? countCardsByList(spaceId) : Promise.resolve(EMPTY_COUNTS)),
    [spaceId],
    EMPTY_COUNTS,
  );

  // Al cambiar de espacio, Dexie mantiene el resultado anterior hasta resolver
  // la nueva consulta; filtrar por `spaceId` evita seleccionar una lista ajena.
  const spaceCollections = useMemo(
    () => collections.filter((list) => list.spaceId === spaceId),
    [collections, spaceId],
  );

  const spaceSessions = useMemo(
    () => sessions.filter((list) => list.spaceId === spaceId),
    [sessions, spaceId],
  );

  useEffect(() => {
    if (selectedId) return;
    const next = spaceCollections[0]?.id ?? spaceSessions[0]?.id ?? null;
    if (next) setSelectedId(next);
  }, [spaceCollections, spaceSessions, selectedId]);

  const selected = useMemo(
    () => [...spaceCollections, ...spaceSessions].find((list) => list.id === selectedId) ?? null,
    [spaceCollections, spaceSessions, selectedId],
  );

  const cards = useLiveQuery(
    () => (selectedId ? listCards(selectedId) : Promise.resolve(EMPTY_CARDS)),
    [selectedId],
    EMPTY_CARDS,
  );

  const results = useLiveQuery(
    () => (spaceId && query.trim() ? searchCards(spaceId, query) : Promise.resolve(EMPTY_CARDS)),
    [spaceId, query],
    EMPTY_CARDS,
  );

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(timer);
  }, [toast]);

  const saveCurrentTab = useCallback(async () => {
    if (!selectedId) return;
    setBusy(true);
    try {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (!isSavableUrl(tab?.url)) {
        setToast('Esta pestaña no se puede guardar');
        return;
      }
      const { added, skipped } = await addCards(selectedId, [
        { url: tab.url, title: tab.title ?? tab.url, favIconUrl: tab.favIconUrl ?? null },
      ]);
      setToast(skipped > 0 ? 'Ya estaba guardada' : added > 0 ? 'Pestaña guardada' : 'No se pudo guardar');
    } finally {
      setBusy(false);
    }
  }, [selectedId]);

  const saveWindow = useCallback(async () => {
    if (!selectedId) return;
    setBusy(true);
    try {
      const tabs = await browser.tabs.query({ currentWindow: true });
      const inputs = tabs.flatMap((tab) =>
        isSavableUrl(tab.url)
          ? [{ url: tab.url, title: tab.title ?? tab.url, favIconUrl: tab.favIconUrl ?? null }]
          : [],
      );
      if (inputs.length === 0) {
        setToast('No hay pestañas web en esta ventana');
        return;
      }
      const { added, skipped } = await addCards(selectedId, inputs);
      setToast(skipped > 0 ? `${added} guardadas · ${skipped} repetidas` : `${added} pestañas guardadas`);
    } finally {
      setBusy(false);
    }
  }, [selectedId]);

  const captureSession = useCallback(async () => {
    if (!spaceId) return;
    setBusy(true);
    try {
      const tabs = await browser.tabs.query({ currentWindow: true });
      const inputs = tabs.flatMap((tab) =>
        isSavableUrl(tab.url)
          ? [{ url: tab.url, title: tab.title ?? tab.url, favIconUrl: tab.favIconUrl ?? null }]
          : [],
      );
      if (inputs.length === 0) {
        setToast('No hay pestañas web en esta ventana');
        return;
      }
      const { list, added } = await createSession(spaceId, sessionName(), inputs);
      setQuery('');
      setSelectedId(list.id);
      setToast(`Sesión guardada · ${added} pestañas`);
    } finally {
      setBusy(false);
    }
  }, [spaceId]);

  const restoreSession = async (list: TabList) => {
    const urls = await sessionUrls(list.id);
    if (urls.length === 0) {
      setToast('Esta sesión está vacía');
      return;
    }
    await browser.windows.create({ url: urls });
    setToast(`Sesión restaurada · ${urls.length} pestañas`);
  };

  const submitNewList = async (event: FormEvent) => {
    event.preventDefault();
    if (!spaceId) return;
    const name = newName.trim();
    if (!name) return;
    const list = await createList(spaceId, name);
    setNewName('');
    setCreating(false);
    setQuery('');
    setSelectedId(list.id);
    setToast('Colección creada');
  };

  const openCard = (card: Card) => {
    void browser.tabs.create({ url: card.url });
  };

  const removeCard = (card: Card) => {
    void deleteCard(card.id);
  };

  const openAll = async (list: TabList) => {
    const rows = await listCards(list.id);
    for (const card of rows) {
      await browser.tabs.create({ url: card.url, active: false });
    }
    setToast(`${rows.length} pestañas abiertas`);
  };

  const removeList = async (list: TabList) => {
    const ok = window.confirm(`¿Borrar "${list.name}" y sus pestañas guardadas?`);
    if (!ok) return;
    await deleteList(list.id);
    setSelectedId(null);
    setToast(list.kind === 'session' ? 'Sesión borrada' : 'Colección borrada');
  };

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

  const importFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !spaceId) return;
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
      setSelectedId(null);
      setToast(`${source === 'toby' ? 'Toby' : 'Respaldo'} importado: ${parts.join(' · ')}`);
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'No se pudo importar');
    } finally {
      setBusy(false);
    }
  };

  const searching = query.trim().length > 0;
  const isSession = selected?.kind === 'session';

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <span className="brand-name">Tabbitat</span>
        </div>

        {spaces.length > 1 && (
          <div className="space-picker">
            <label htmlFor="space-select">Espacio</label>
            <select
              id="space-select"
              value={spaceId ?? ''}
              onChange={(event) => {
                setSpaceId(event.target.value);
                setSelectedId(null);
                setQuery('');
              }}
            >
              {spaces.map((space) => (
                <option key={space.id} value={space.id}>
                  {space.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="section-head">
          <h2>Colecciones</h2>
          <button
            type="button"
            className="icon-btn"
            title="Nueva colección"
            onClick={() => setCreating((v) => !v)}
          >
            +
          </button>
        </div>

        {creating && (
          <form className="new-list" onSubmit={submitNewList}>
            <input
              autoFocus
              value={newName}
              placeholder="Nombre de la colección"
              onChange={(e) => setNewName(e.target.value)}
              onBlur={() => {
                if (!newName.trim()) setCreating(false);
              }}
            />
          </form>
        )}

        <nav className="list-nav">
          {spaceCollections.map((list) => (
            <button
              key={list.id}
              type="button"
              className={`list-item${list.id === selectedId && !searching ? ' is-active' : ''}`}
              onClick={() => {
                setSelectedId(list.id);
                setQuery('');
              }}
            >
              <span className="list-name">{list.name}</span>
              <span className="list-count">{counts[list.id] ?? 0}</span>
            </button>
          ))}

          {spaceCollections.length === 0 && <p className="hint">Aún no hay colecciones.</p>}
        </nav>

        <div className="section-head">
          <h2>Sesiones</h2>
          <button
            type="button"
            className="icon-btn"
            title="Guardar la ventana actual como sesión"
            onClick={() => void captureSession()}
            disabled={busy}
          >
            +
          </button>
        </div>

        <nav className="list-nav list-nav-sessions">
          {spaceSessions.map((list) => (
            <button
              key={list.id}
              type="button"
              className={`list-item${list.id === selectedId && !searching ? ' is-active' : ''}`}
              onClick={() => {
                setSelectedId(list.id);
                setQuery('');
              }}
            >
              <span className="list-name">{list.name}</span>
              <span className="list-count">{counts[list.id] ?? 0}</span>
            </button>
          ))}

          {spaceSessions.length === 0 && <p className="hint">Guarda una ventana completa.</p>}
        </nav>

        <div className="sidebar-foot">
          <span className="dot" />
          <span>Local · sin cuenta</span>
        </div>

        <div className="sidebar-tools">
          <button type="button" onClick={() => void exportAll()}>
            Exportar
          </button>
          <button type="button" onClick={() => fileInput.current?.click()}>
            Importar
          </button>
          <input
            ref={fileInput}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(event) => void importFile(event)}
          />
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <input
            className="search"
            type="search"
            value={query}
            placeholder="Buscar en tus pestañas…"
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="topbar-actions">
            <button type="button" onClick={saveCurrentTab} disabled={!selectedId || busy}>
              Guardar pestaña
            </button>
            <button
              type="button"
              className="ghost"
              title="Añade todas las pestañas de esta ventana a la lista seleccionada"
              onClick={saveWindow}
              disabled={!selectedId || busy}
            >
              Añadir ventana
            </button>
          </div>
        </header>

        {searching ? (
          <section className="view">
            <div className="view-head">
              <div>
                <h1>Resultados</h1>
                <p className="muted">
                  {results.length} {results.length === 1 ? 'pestaña' : 'pestañas'} para “{query.trim()}”
                </p>
              </div>
            </div>
            {results.length === 0 ? (
              <p className="empty-small">Nada por aquí. Prueba con otra palabra.</p>
            ) : (
              <div className="grid">
                {results.map((card) => (
                  <CardTile key={card.id} card={card} onOpen={openCard} onDelete={removeCard} />
                ))}
              </div>
            )}
          </section>
        ) : (
          <section className="view">
            <div className="view-head">
              <div>
                <h1>{selected?.name ?? 'Tus pestañas'}</h1>
                <p className="muted">
                  {selected
                    ? `${cards.length} ${cards.length === 1 ? 'pestaña' : 'pestañas'}${
                        isSession ? ' en esta sesión' : ' guardadas'
                      }`
                    : 'Crea una colección para empezar'}
                </p>
              </div>
              <div className="view-actions">
                {selected && isSession && (
                  <button
                    type="button"
                    className="primary"
                    onClick={() => void restoreSession(selected)}
                    disabled={cards.length === 0}
                  >
                    Restaurar ventana
                  </button>
                )}
                {selected && !isSession && (
                  <button
                    type="button"
                    className="ghost"
                    onClick={() => void openAll(selected)}
                    disabled={cards.length === 0}
                  >
                    Abrir todas
                  </button>
                )}
                {selected && (
                  <button type="button" className="ghost danger" onClick={() => void removeList(selected)}>
                    Borrar
                  </button>
                )}
              </div>
            </div>

            {cards.length === 0 ? (
              <div className="empty">
                <p className="empty-title">
                  {isSession ? 'Esta sesión está vacía' : selected ? 'Esta colección está vacía' : 'Tu hábitat está vacío'}
                </p>
                <p className="empty-text">
                  {isSession
                    ? 'Guarda la ventana actual con el + de “Sesiones”.'
                    : selected
                      ? 'Usa “Guardar pestaña” o “Añadir ventana” para llenarla.'
                      : 'Crea una colección con el botón + del panel izquierdo.'}
                </p>
              </div>
            ) : (
              <div className="grid">
                {cards.map((card) => (
                  <CardTile key={card.id} card={card} onOpen={openCard} onDelete={removeCard} />
                ))}
              </div>
            )}
          </section>
        )}
      </main>

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}

function CardTile({
  card,
  onOpen,
  onDelete,
}: {
  card: Card;
  onOpen: (card: Card) => void;
  onDelete: (card: Card) => void;
}) {
  return (
    <div
      className="card"
      role="link"
      tabIndex={0}
      onClick={() => onOpen(card)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpen(card);
        }
      }}
    >
      <Favicon card={card} />
      <div className="card-text">
        <span className="card-title">{cardTitle(card)}</span>
        <span className="card-host">{hostOf(card.url)}</span>
      </div>
      <button
        type="button"
        className="card-del"
        title="Quitar de la lista"
        onClick={(event) => {
          event.stopPropagation();
          onDelete(card);
        }}
      >
        ×
      </button>
    </div>
  );
}

function Favicon({ card }: { card: Card }) {
  const [failed, setFailed] = useState(false);
  const host = hostOf(card.url);

  if (card.favIconUrl && !failed) {
    return <img className="favicon" src={card.favIconUrl} alt="" onError={() => setFailed(true)} />;
  }

  return (
    <span className="favicon favicon-fallback" style={{ background: colorFor(host || cardTitle(card)) }}>
      {initialOf(host || cardTitle(card))}
    </span>
  );
}

/** Color estable derivado del dominio, para el avatar de respaldo. */
function colorFor(seed: string): string {
  let hue = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hue = (hue * 31 + seed.charCodeAt(i)) % 360;
  }
  return `hsl(${hue} 62% 46%)`;
}
