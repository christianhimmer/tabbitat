/**
 * Pestañas abiertas del navegador, en vivo.
 *
 * Se suscribe a los eventos de `tabs` para que el panel derecho refleje lo que
 * el usuario abre y cierra sin pulsar nada. Las pestañas sin URL web
 * (`chrome://`, `about:`, la propia pestaña nueva) se filtran.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { browser } from 'wxt/browser';
import { isSavableUrl } from '@/lib/url';

export interface OpenTab {
  id: number;
  windowId: number;
  index: number;
  url: string;
  title: string;
  favIconUrl: string | null;
  active: boolean;
}

async function readTabs(): Promise<OpenTab[]> {
  const tabs = await browser.tabs.query({});
  return tabs.flatMap((tab) => {
    if (tab.id === undefined || !isSavableUrl(tab.url)) return [];
    return [
      {
        id: tab.id,
        windowId: tab.windowId,
        index: tab.index,
        url: tab.url,
        title: tab.title ?? tab.url,
        favIconUrl: tab.favIconUrl ?? null,
        active: tab.active,
      },
    ];
  });
}

/** id de la ventana que contiene esta página (la pestaña nueva). */
export function useCurrentWindowId(): number | null {
  const [windowId, setWindowId] = useState<number | null>(null);

  useEffect(() => {
    void browser.tabs.getCurrent().then((tab) => setWindowId(tab?.windowId ?? null));
  }, []);

  return windowId;
}

export function useOpenTabs(): { tabs: OpenTab[]; refresh: () => void } {
  const [tabs, setTabs] = useState<OpenTab[]>([]);
  const timer = useRef<number | undefined>(undefined);

  const refresh = useCallback(() => {
    void readTabs().then(setTabs);
  }, []);

  useEffect(() => {
    refresh();

    // Los eventos de `tabs` llegan en ráfaga; se agrupan en un solo refresco.
    const schedule = () => {
      if (timer.current !== undefined) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        timer.current = undefined;
        refresh();
      }, 120);
    };

    const events = [
      browser.tabs.onCreated,
      browser.tabs.onRemoved,
      browser.tabs.onMoved,
      browser.tabs.onUpdated,
      browser.tabs.onAttached,
      browser.tabs.onDetached,
    ];
    for (const event of events) event.addListener(schedule);

    return () => {
      for (const event of events) event.removeListener(schedule);
      if (timer.current !== undefined) window.clearTimeout(timer.current);
    };
  }, [refresh]);

  return { tabs, refresh };
}
