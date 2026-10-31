import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { browser } from 'wxt/browser';
import {
  addCards,
  countCardsByList,
  createList,
  deleteCard,
  deleteList,
  ensureDefaultSpace,
  listCards,
  listLists,
  searchCards,
} from '@/db/repo';
import { cardTitle, type Card, type TabList } from '@/db/types';
import { hostOf, initialOf, isSavableUrl } from '@/lib/url';

const EMPTY_LISTS: TabList[] = [];
const EMPTY_CARDS: Card[] = [];
const EMPTY_COUNTS: Record<string, number> = {};

export default function App() {
  const [spaceId, setSpaceId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Espacio personal: se crea la primera vez y queda estable.
  useEffect(() => {
    void ensureDefaultSpace().then((space) => setSpaceId(space.id));
  }, []);

  const lists = useLiveQuery(
    () => (spaceId ? listLists(spaceId) : Promise.resolve(EMPTY_LISTS)),
    [spaceId],
    EMPTY_LISTS,
  );

  const counts = useLiveQuery(
    () => (spaceId ? countCardsByList(spaceId) : Promise.resolve(EMPTY_COUNTS)),
    [spaceId],
    EMPTY_COUNTS,
  );

  useEffect(() => {
    if (!selectedId && lists.length > 0) setSelectedId(lists[0]!.id);
  }, [lists, selectedId]);

  const selected = useMemo(
    () => lists.find((list) => list.id === selectedId) ?? null,
    [lists, selectedId],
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
    setToast('Colección borrada');
  };

  const searching = query.trim().length > 0;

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
          {lists.map((list) => (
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

          {lists.length === 0 && <p className="hint">Aún no hay colecciones.</p>}
        </nav>

        <div className="sidebar-foot">
          <span className="dot" />
          <span>Local · sin cuenta</span>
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
            <button type="button" className="ghost" onClick={saveWindow} disabled={!selectedId || busy}>
              Guardar ventana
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
                    ? `${cards.length} ${cards.length === 1 ? 'pestaña guardada' : 'pestañas guardadas'}`
                    : 'Crea una colección para empezar'}
                </p>
              </div>
              <div className="view-actions">
                {selected && (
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
                  {selected ? 'Esta colección está vacía' : 'Tu hábitat está vacío'}
                </p>
                <p className="empty-text">
                  {selected
                    ? 'Usa “Guardar pestaña” o “Guardar ventana” para llenarla.'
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
        title="Quitar de la colección"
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
