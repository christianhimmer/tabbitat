import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { browser } from 'wxt/browser';
import { addCards, countCardsByList, ensureDefaultSpace, listLists } from '@/db/repo';
import type { TabList } from '@/db/types';
import { isSavableUrl } from '@/lib/url';

const EMPTY_LISTS: TabList[] = [];
const EMPTY_COUNTS: Record<string, number> = {};

export default function App() {
  const [spaceId, setSpaceId] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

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

  const saveInto = async (list: TabList) => {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (!isSavableUrl(tab?.url)) {
      setStatus('Esta pestaña no se puede guardar');
      return;
    }
    const { added, skipped } = await addCards(list.id, [
      { url: tab.url, title: tab.title ?? tab.url, favIconUrl: tab.favIconUrl ?? null },
    ]);
    setStatus(skipped > 0 ? 'Ya estaba guardada' : added > 0 ? `Guardada en ${list.name}` : 'No se pudo guardar');
  };

  const openTabbitat = () => {
    void browser.tabs.create({ url: browser.runtime.getURL('/newtab.html') });
    window.close();
  };

  return (
    <div className="popup">
      <header className="popup-head">
        <span className="brand-mark" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <span className="popup-title">Guardar en…</span>
      </header>

      <div className="popup-lists">
        {lists.map((list) => (
          <button key={list.id} type="button" className="popup-item" onClick={() => void saveInto(list)}>
            <span className="popup-name">{list.name}</span>
            <span className="popup-count">{counts[list.id] ?? 0}</span>
          </button>
        ))}
        {lists.length === 0 && <p className="popup-hint">Abre Tabbitat y crea tu primera colección.</p>}
      </div>

      {status && <p className="popup-status">{status}</p>}

      <footer className="popup-foot">
        <button type="button" className="popup-link" onClick={openTabbitat}>
          Abrir Tabbitat
        </button>
      </footer>
    </div>
  );
}
