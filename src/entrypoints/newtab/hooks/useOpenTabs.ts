/**
 * Pestañas abiertas del navegador, en vivo, con sus grupos.
 *
 * Se suscribe a los eventos de `tabs` para que el panel derecho refleje lo que
 * el usuario abre y cierra sin pulsar nada. Las pestañas sin URL web
 * (`chrome://`, `about:`, la propia pestaña nueva) se filtran.
 *
 * Los grupos de pestañas son un permiso **opcional** (`tabGroups`): si no está
 * concedido, el panel funciona igual, solo que sin colores.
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
  groupId: number;
}

export interface TabGroup {
  id: number;
  title: string;
  color: string;
  collapsed: boolean;
  windowId: number;
}

const NO_GROUP = -1;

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
        groupId: tab.groupId ?? NO_GROUP,
      },
    ];
  });
}

/**
 * Grupos de pestañas. Devuelve `null` cuando el permiso opcional no está
 * concedido, para poder ofrecer el botón de activarlo.
 */
async function readGroups(): Promise<TabGroup[] | null> {
  if (browser.tabGroups === undefined) return null;
  try {
    const groups = await browser.tabGroups.query({});
    return groups.map((group) => ({
      id: group.id,
      title: group.title ?? '',
      color: group.color,
      collapsed: group.collapsed,
      windowId: group.windowId,
    }));
  } catch {
    return null;
  }
}

/** id de la ventana que contiene esta página (la pestaña nueva). */
export function useCurrentWindowId(): number | null {
  const [windowId, setWindowId] = useState<number | null>(null);

  useEffect(() => {
    void browser.tabs.getCurrent().then((tab) => setWindowId(tab?.windowId ?? null));
  }, []);

  return windowId;
}

export function useOpenTabs(): {
  tabs: OpenTab[];
  groups: TabGroup[] | null;
  refresh: () => void;
} {
  const [tabs, setTabs] = useState<OpenTab[]>([]);
  const [groups, setGroups] = useState<TabGroup[] | null>(null);
  const timer = useRef<number | undefined>(undefined);

  const refresh = useCallback(() => {
    void readTabs().then(setTabs);
    void readGroups().then(setGroups);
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

    // Sin `tabGroups` este objeto no existe; el panel igual funciona.
    const groupEvents =
      browser.tabGroups === undefined
        ? []
        : [browser.tabGroups.onCreated, browser.tabGroups.onUpdated, browser.tabGroups.onRemoved];
    for (const event of groupEvents) event.addListener(schedule);

    return () => {
      for (const event of [...events, ...groupEvents]) event.removeListener(schedule);
      if (timer.current !== undefined) window.clearTimeout(timer.current);
    };
  }, [refresh]);

  return { tabs, groups, refresh };
}

/** Pide el permiso opcional para leer los grupos de pestañas. */
export async function requestTabGroups(): Promise<boolean> {
  try {
    return await browser.permissions.request({ permissions: ['tabGroups'] });
  } catch {
    return false;
  }
}
