import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { browser } from 'wxt/browser';
import {
  addCards,
  adoptWorkspaces,
  cardsByList,
  createList,
  createSession,
  createSpace,
  createWorkspaceFromServer,
  deleteCard,
  deleteLabel,
  deleteList,
  deleteLocalWorkspaces,
  deleteSpace,
  deleteWorkspace,
  ensureDefaultSpace,
  ensureLabel,
  listLabels,
  listLists,
  listWorkspaces,
  listSessions,
  listSpaces,
  listWorkspaceCards,
  listWorkspaceLists,
  createNote,
  deleteNote,
  mergeLists,
  moveCard,
  moveList,
  moveListToSpace,
  moveSpace,
  notesByList,
  renameLabel,
  renameList,
  searchCardsInWorkspace,
  searchNotesInWorkspace,
  sessionUrls,
  setCardLabelsByNames,
  setLabelColor,
  setListColor,
  sortListByTitle,
  sortSpacesByName,
  touch,
  updateCard,
  updateNote,
  updateSpace,
  updateWorkspace,
} from '@/db/repo';
import { exportFileName, exportToJson } from '@/db/backup';
import {
  DEFAULT_PROFILE,
  loadExpandedLists,
  loadPrefs,
  loadProfile,
  saveExpandedLists,
  savePrefs,
  saveProfile,
  type CollectionOrder,
  type Profile,
  type ThemeMode,
  type TabsView,
} from '@/db/uiState';
import { importAnyFile } from '@/db/toby';
import { looksLikeBookmarks, parseBookmarksHtml } from '@/db/bookmarks';
import { nameKey } from '@/lib/names';
import { importBookmarks } from '@/db/importBookmarks';
import { db, onLocalWrite } from '@/db/db';
import type { Card, Label, Note, Space, TabList, Workspace } from '@/db/types';
import { cardTitle, noteTitle } from '@/db/types';
import type { Member, MemberRole, ServerProfile } from '@/sync/client';
import type { DragTab } from '@/lib/drag';
import { hostOf, isSavableUrl } from '@/lib/url';
import { SpaceRail } from './components/SpaceRail';
import { CollectionSection } from './components/CollectionSection';
import { CollectionToolbar } from './components/CollectionToolbar';
import { OpenTabsPanel } from './components/OpenTabsPanel';
import { TabEditor } from './components/TabEditor';
import { NoteEditor } from './components/NoteEditor';
import { NoteCard } from './components/NoteCard';
import { ExpandIcon, PencilIcon, RailExpandIcon } from './components/icons';
import { ConfirmDialog } from './components/ConfirmDialog';
import { SearchResultRow } from './components/SearchResultRow';
import { EdgeTab } from './components/EdgeTab';
import { MoveDialog } from './components/MoveDialog';
import { SelectionBar } from './components/SelectionBar';
import { ExportDialog } from './components/ExportDialog';
import { SettingsModal, type SettingsSection } from './components/SettingsModal';
import { colorFor } from './components/Favicon';
import { COLOR_OPTIONS, labelColor } from '@/lib/tabColors';
import { groupDuplicateCards } from '@/lib/duplicates';
import { buildExport, downloadFile } from '@/lib/exportLists';
import { loadConnections, removeConnection, upsertConnection, type Connection } from '@/sync/connections';
import { normalizeUrl, server, type Invite, type ServerSettings } from '@/sync/client';
import { syncConnection } from '@/sync/engine';
import { openEvents } from '@/sync/events';
import { LoginDialog, type ConnectInput } from './components/LoginDialog';
import { Onboarding } from './components/Onboarding';
import { useCurrentWindowId, type OpenTab } from './hooks/useOpenTabs';

const EMPTY_LISTS: TabList[] = [];
const EMPTY_CARDS: Card[] = [];
const EMPTY_GROUPED: Record<string, Card[]> = {};
const EMPTY_NOTES: Note[] = [];
const EMPTY_NOTES_GROUPED: Record<string, Note[]> = {};
const EMPTY_SPACES: Space[] = [];
const EMPTY_WORKSPACES: Workspace[] = [];
/** Cómo se llama cada tipo de fila, en singular y en plural. */
const ENTITY_NAMES: Record<string, [string, string]> = {
  card: ['pestaña', 'pestañas'],
  note: ['nota', 'notas'],
  list: ['colección', 'colecciones'],
  space: ['espacio', 'espacios'],
  label: ['etiqueta', 'etiquetas'],
  workspace: ['mesa', 'mesas'],
};

/** "1 pestaña con datos incompletos", "3 etiquetas sin permiso"… */
function describeRejection(count: number, entity?: string, reason?: string): string {
  const [one, many] = ENTITY_NAMES[entity ?? ''] ?? ['fila', 'filas'];
  const hint = REJECT_HINTS[reason ?? ''] ?? 'sin cambios';

  return `${count} ${count === 1 ? one : many} ${hint}`;
}

/** Cómo se explica en pantalla un rechazo del servidor. */
const REJECT_HINTS: Record<string, string> = {
  older: 'ya estaban al día',
  'no-access': 'sin permiso',
  viewer: 'solo lectura',
  'missing-id': 'sin identificador',
  'unknown-entity': 'de tipo desconocido',
  error: 'con datos incompletos',
};

const EMPTY_LABELS: Label[] = [];

/** Pide permiso solo para el dominio del servidor que el usuario eligió. */
async function requestServerPermission(url: string): Promise<boolean> {
  const origin = `${new URL(url).origin}/*`;

  // Se pide sin comprobar antes si ya estaba concedido: Firefox solo concede
  // si la petición ocurre dentro del gesto del usuario (el clic), y cualquier
  // `await` por el medio lo consume. Si ya estaba, no pregunta nada.
  return browser.permissions.request({ origins: [origin] });
}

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
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [spaceId, setSpaceId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [expandedReady, setExpandedReady] = useState(false);
  const [order, setOrder] = useState<CollectionOrder>('custom');
  const [view, setView] = useState<TabsView>('card');
  const [colorFilter, setColorFilter] = useState<string | null>(null);
  const [theme, setTheme] = useState<ThemeMode>('auto');
  const [openInBackground, setOpenInBackground] = useState(true);
  const [prefsReady, setPrefsReady] = useState(false);
  const [query, setQuery] = useState('');
  /** Vista de pestañas duplicadas en todos los espacios de la mesa. */
  const [duplicatesOpen, setDuplicatesOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [busy, setBusy] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [editing, setEditing] = useState<Card | null>(null);
  const [editingNote, setEditingNote] = useState<{ note: Note; listName: string } | null>(null);
  const [pendingNoteDelete, setPendingNoteDelete] = useState<Note | null>(null);
  const [editingSpace, setEditingSpace] = useState(false);
  const [spaceName, setSpaceName] = useState('');
  const [spaceColor, setSpaceColor] = useState<string | null>(null);
  const [merge, setMerge] = useState<{ sources: TabList[]; target: TabList } | null>(null);
  const [selection, setSelection] = useState<
    { kind: 'tabs'; ids: string[] } | { kind: 'collections'; ids: string[] } | null
  >(null);
  const [moving, setMoving] = useState<'tabs' | 'collections' | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(true);
  // El riel de espacios se puede ocultar, igual que el panel de pestañas: en
  // una pantalla ancha o al mirar una colección, quita 236 px de en medio.
  const [railOpen, setRailOpen] = useState(true);
  // Altura de las pestañas de los bordes (porcentaje del alto de la ventana).
  const [railTabTop, setRailTabTop] = useState(50);
  const [panelTabTop, setPanelTabTop] = useState(50);
  /** Última posición conocida, para guardarla al soltar sin esperar. */
  const tabPosRef = useRef({ rail: 50, panel: 50 });
  tabPosRef.current = { rail: railTabTop, panel: panelTabTop };
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [connections, setConnections] = useState<Connection[]>([]);
  const [connectionsReady, setConnectionsReady] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [loginOpen, setLoginOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const syncingRef = useRef(false);
  const ensuringRef = useRef(false);
  /** Silencia el aviso de escritura mientras la propia sincronización escribe. */
  const suppressWritesRef = useRef(false);
  /** Hubo escrituras durante una sincronización: hay que repetirla. */
  const pendingSyncRef = useRef(false);
  /** Último aviso mostrado por una sincronización de fondo y cuándo. */
  const lastNoticeRef = useRef<{ message: string; at: number } | null>(null);
  /** Firma del último problema de sincronización avisado, para no repetirlo. */
  const lastRejectionRef = useRef<string | null>(null);
  const [serverSettings, setServerSettings] = useState<ServerSettings | null>(null);
  /** Filas que el servidor rechaza y por qué (se ve en Ajustes → Servidor). */
  const [syncProblem, setSyncProblem] = useState<{
    count: number;
    label: string;
    message?: string;
  } | null>(null);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [myMemberId, setMyMemberId] = useState<string | null>(null);
  const [membersLoading, setMembersLoading] = useState(false);
  const [membersBusy, setMembersBusy] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('profile');
  const [profile, setProfile] = useState<Profile>({
    name: 'Invitado',
    avatarColor: null,
    avatarImage: null,
  });
  const searchRef = useRef<HTMLInputElement>(null);
  /** Pestaña de un resultado de búsqueda que espera confirmación para quitarse. */
  const [pendingDelete, setPendingDelete] = useState<Card | null>(null);
  /** Colección a la que se acaba de saltar desde un resultado: se resalta. */
  const [focusedList, setFocusedList] = useState<string | null>(null);
  /** Última versión conocida del perfil, para leerla desde bucles de sync. */
  const profileRef = useRef(profile);
  profileRef.current = profile;

  const currentWindowId = useCurrentWindowId();

  useEffect(() => {
    if (!workspaceId) return;
    void ensureDefaultSpace(workspaceId).then((space) => setSpaceId(space.id));
  }, [workspaceId]);

  const workspaces = useLiveQuery(() => listWorkspaces(), [], EMPTY_WORKSPACES);

  const spaces = useLiveQuery(
    () => (workspaceId ? listSpaces(workspaceId) : Promise.resolve(EMPTY_SPACES)),
    [workspaceId],
    EMPTY_SPACES,
  );

  // Sin servidor no se crea nada: la app arranca en la pantalla de conexión.
  // Si la mesa seleccionada ya no existe (se borró en otro navegador), se pasa
  // a la primera: si no, la app se queda apuntando a una mesa fantasma y no
  // deja hacer nada (ADR-065).
  useEffect(() => {
    if (workspaceId && workspaces.some((item) => item.id === workspaceId)) return;
    const first = workspaces[0];
    if (first) setWorkspaceId(first.id);
  }, [workspaces, workspaceId]);

  const collections = useLiveQuery(
    () => (spaceId ? listLists(spaceId) : Promise.resolve(EMPTY_LISTS)),
    [spaceId],
    EMPTY_LISTS,
  );

  // Colecciones y sesiones de toda la mesa: sitúan los resultados de búsqueda
  // y de duplicados sin importar en qué espacio estén.
  const workspaceLists = useLiveQuery(
    () => (workspaceId ? listWorkspaceLists(workspaceId) : Promise.resolve(EMPTY_LISTS)),
    [workspaceId],
    EMPTY_LISTS,
  );

  const grouped = useLiveQuery(
    () => (spaceId ? cardsByList(spaceId) : Promise.resolve(EMPTY_GROUPED)),
    [spaceId],
    EMPTY_GROUPED,
  );

  const notesGrouped = useLiveQuery(
    () => (spaceId ? notesByList(spaceId) : Promise.resolve(EMPTY_NOTES_GROUPED)),
    [spaceId],
    EMPTY_NOTES_GROUPED,
  );

  // Al sincronizar, las etiquetas llegan con el id del usuario en el servidor;
  // antes de conectar, con null. Se usa el mismo criterio para listarlas.
  const meId = connections[0]?.userId ?? null;

  const labels = useLiveQuery(
    () => (workspaceId ? listLabels(workspaceId, meId) : Promise.resolve(EMPTY_LABELS)),
    [workspaceId, meId],
    EMPTY_LABELS,
  );

  // Dexie deja el resultado anterior hasta resolver la nueva consulta al
  // cambiar de espacio; filtrar por `spaceId` evita mostrar listas ajenas.
  const spaceCollections = useMemo(
    () => collections.filter((list) => list.spaceId === spaceId),
    [collections, spaceId],
  );

  const results = useLiveQuery(
    () =>
      workspaceId && query.trim()
        ? searchCardsInWorkspace(workspaceId, query)
        : Promise.resolve(EMPTY_CARDS),
    [workspaceId, query],
    EMPTY_CARDS,
  );

  const noteResults = useLiveQuery(
    () =>
      workspaceId && query.trim()
        ? searchNotesInWorkspace(workspaceId, query)
        : Promise.resolve(EMPTY_NOTES),
    [workspaceId, query],
    EMPTY_NOTES,
  );

  // Todas las pestañas vivas de la mesa: alimenta la vista de duplicados.
  const workspaceCards = useLiveQuery(
    () => (workspaceId ? listWorkspaceCards(workspaceId) : Promise.resolve(EMPTY_CARDS)),
    [workspaceId],
    EMPTY_CARDS,
  );

  const duplicateGroups = useMemo(() => groupDuplicateCards(workspaceCards), [workspaceCards]);
  const duplicateTabCount = useMemo(
    () => duplicateGroups.reduce((total, group) => total + group.cards.length, 0),
    [duplicateGroups],
  );

  /** Nombre, color y espacio de cada colección, para búsqueda y duplicados. */
  const listInfo = useMemo(() => {
    const spacesById = new Map(spaces.map((space) => [space.id, space]));
    const map = new Map<
      string,
      {
        name: string;
        color: string | null;
        spaceId: string;
        spaceName: string;
        spaceColor: string | null;
      }
    >();
    for (const list of workspaceLists) {
      const space = spacesById.get(list.spaceId);
      map.set(list.id, {
        name: list.name,
        color: list.color,
        spaceId: list.spaceId,
        spaceName: space?.name ?? 'Sin espacio',
        spaceColor: space ? space.color ?? colorFor(space.name) : null,
      });
    }
    return map;
  }, [workspaceLists, spaces]);

  // Al saltar desde un resultado, se deja la colección a la vista y se resalta
  // un momento para que se vea dónde ha aterrizado el usuario. Si viene de otro
  // espacio, `collections` cambia cuando cargan sus colecciones y entonces sí
  // encontramos el elemento.
  useEffect(() => {
    if (!focusedList) return;
    const element = document.getElementById(`list-${focusedList}`);
    if (!element) return;
    element.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const timer = window.setTimeout(() => setFocusedList(null), 1600);
    return () => window.clearTimeout(timer);
  }, [focusedList, spaceId, collections]);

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
      setTheme(prefs.theme);
      setOpenInBackground(prefs.openInBackground);
      setRailTabTop(prefs.railTabTop);
      setPanelTabTop(prefs.panelTabTop);
      setPrefsReady(true);
    });
  }, []);

  // Se guarda con un respiro: arrastrar una pestaña lateral cambia el valor
  // decenas de veces por segundo y no hace falta escribir tanto.
  useEffect(() => {
    if (!prefsReady) return;

    const timer = window.setTimeout(() => {
      void savePrefs({
        order,
        view,
        colorFilter,
        theme,
        openInBackground,
        railTabTop,
        panelTabTop,
      });
    }, 300);

    return () => window.clearTimeout(timer);
  }, [order, view, colorFilter, theme, openInBackground, railTabTop, panelTabTop, prefsReady]);

  /** Guarda ya (al soltar una pestaña lateral): no espera al respiro. */
  const flushTabPositions = () => {
    if (!prefsReady) return;
    void savePrefs({
      order,
      view,
      colorFilter,
      theme,
      openInBackground,
      railTabTop: tabPosRef.current.rail,
      panelTabTop: tabPosRef.current.panel,
    });
  };

  useEffect(() => {
    void loadProfile().then(setProfile);
  }, []);

  // El tema elegido manda sobre el del sistema.
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  // Alt + 1…9 salta al espacio de esa posición. Los dígitos existen en todos
  // los teclados; los corchetes no (en español van con AltGr).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!event.altKey || event.ctrlKey || event.metaKey) return;
      const position = Number(event.key);
      if (!Number.isInteger(position) || position < 1 || position > 9) return;

      const target = spaces[position - 1];
      if (!target) return;
      event.preventDefault();
      selectSpace(target.id);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [spaces]);

  const searching = query.trim().length > 0;
  const lists = spaceCollections;
  const activeSpace = spaces.find((space) => space.id === spaceId) ?? null;
  const currentWorkspace = workspaces.find((item) => item.id === workspaceId) ?? null;

  const connection = connections[0] ?? null;
  const connectedWorkspaces = useMemo(
    () =>
      workspaces
        .filter((item) => item.connectionId === connection?.id && item.deletedAt === null)
        .map((item) => ({ id: item.id, name: item.name })),
    [workspaces, connection?.id],
  );
  const totalTabs = useMemo(
    () => Object.values(grouped).reduce((total, cards) => total + cards.length, 0),
    [grouped],
  );

  /** Colecciones visibles según filtro de color/etiqueta y orden elegido. */
  const visibleLists = useMemo(() => {
    // Si la etiqueta filtrada ya no existe (se borró o se cambió de mesa), el
    // filtro se ignora en vez de dejar el tablero vacío sin explicación.
    const activeTag =
      tagFilter && labels.some((label) => label.id === tagFilter) ? tagFilter : null;

    const withTag =
      activeTag === null
        ? null
        : new Set(
            Object.entries(grouped)
              .filter(([, cards]) => cards.some((card) => card.labelIds.includes(activeTag)))
              .map(([listId]) => listId),
          );

    const filtered = lists.filter(
      (list) => (!colorFilter || list.color === colorFilter) && (!withTag || withTag.has(list.id)),
    );
    if (order === 'custom') return filtered;

    const sorted = [...filtered];
    if (order === 'alpha') {
      sorted.sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }));
    }
    if (order === 'modified') sorted.sort((a, b) => b.updatedAt - a.updatedAt);
    if (order === 'created') sorted.sort((a, b) => b.createdAt - a.createdAt);
    return sorted;
  }, [lists, order, colorFilter, tagFilter, grouped, labels]);

  const allCards = useMemo(() => Object.values(grouped).flat(), [grouped]);

  const selectedCards = useMemo(
    () => new Set(selection?.kind === 'tabs' ? selection.ids : []),
    [selection],
  );

  const labelInfo = useMemo(() => {
    const map = new Map<string, { name: string; color: string }>();
    for (const label of labels) {
      map.set(label.id, { name: label.name, color: labelColor(label.name, label.color) });
    }
    return map;
  }, [labels]);

  const labelUsage = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const card of allCards) {
      for (const id of card.labelIds) counts[id] = (counts[id] ?? 0) + 1;
    }
    return counts;
  }, [allCards]);

  // ---------------------------------------------------------------------------
  // Espacios y navegación
  // ---------------------------------------------------------------------------

  const selectSpace = (id: string) => {
    setSpaceId(id);
    setQuery('');
    setDuplicatesOpen(false);
  };

  /**
   * Salir de la búsqueda e ir a la colección donde vive una pestaña. Se quitan
   * los filtros y se despliega la colección: si no, el salto puede caer en un
   * tablero que no la muestra.
   */
  const jumpToCollection = (card: Card) => {
    setQuery('');
    setDuplicatesOpen(false);
    setSelection(null);
    setColorFilter(null);
    setTagFilter(null);
    if (card.spaceId !== spaceId) setSpaceId(card.spaceId);
    setExpanded((previous) => new Set(previous).add(card.listId));
    setFocusedList(card.listId);
  };

  /**
   * Cambia de mesa. Si la mesa no tiene espacios, se crea uno: una mesa sin
   * espacios deja el tablero vacío y sin nada que pulsar.
   */
  const selectWorkspace = (id: string) => {
    setWorkspaceId(id);
    setSpaceId(null);
    setQuery('');
    setDuplicatesOpen(false);
    setSelection(null);
    setSettingsOpen(false);

    void (async () => {
      const list = await listSpaces(id);
      if (list.length === 0) {
        const space = await ensureDefaultSpace(id);
        setSpaceId(space.id);
      }
    })();
  };

  const toggleDuplicates = () => {
    const next = !duplicatesOpen;
    setDuplicatesOpen(next);
    if (next) setQuery('');
    setSelection(null);
  };

  const changeQuery = (value: string) => {
    setQuery(value);
    if (value.trim()) setDuplicatesOpen(false);
  };

  const addSpace = async (name: string) => {
    const space = await createSpace(name, workspaceId ?? undefined);
    selectSpace(space.id);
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

  /**
   * Crear una mesa siempre pasa por el servidor: si se creara solo en local,
   * no aparecería en los demás navegadores (que es justo lo contrario de lo
   * que buscamos).
   */
  const addWorkspace = async (name: string) => {
    if (!connection) {
      setToast('Conecta un servidor para crear mesas');
      return;
    }

    try {
      const created = await server.createWorkspace(connection.serverUrl, connection.token, name);
      await createWorkspaceFromServer(created.id, created.name, connection.id);
      selectWorkspace(created.id);
      await runSync(connection);
      setToast(`Mesa "${created.name}" creada en el servidor`);
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'No se pudo crear la mesa');
    }
  };

  /**
   * Si el servidor no tiene ninguna mesa, se crea una. Sin esto el usuario
   * puede quedarse sin nada que mostrar y sin forma de crear desde la app.
   */
  const ensureServerWorkspace = async (target: Connection) => {
    if (ensuringRef.current) return;
    ensuringRef.current = true;
    try {
      const existing = await listWorkspaces();
      if (existing.some((item) => item.connectionId === target.id && item.deletedAt === null)) return;

      // Mesas de una conexión anterior (mismo navegador, mismo servidor): se
      // adoptan en vez de crear una mesa vacía al lado.
      const orphans = existing.filter((item) => item.deletedAt === null);
      if (orphans.length > 0) {
        await adoptWorkspaces(target.id);
        selectWorkspace(orphans[0]!.id);
        await runSync(target);
        return;
      }

      // Antes de crear nada: ¿el servidor ya tiene mesas? Entonces solo hay que
      // bajar. Crear aquí una "Mesa de trabajo" nueva es lo que dejaba dos
      // mesas iguales, una vacía (ADR-049).
      const remote = await server.workspaces(target.serverUrl, target.token).catch(() => null);
      if (!remote || remote.workspaces.length > 0) {
        await runSync(target);
        return;
      }

      const created = await server.createWorkspace(target.serverUrl, target.token, 'Mi mesa de trabajo');
      await createWorkspaceFromServer(created.id, created.name, target.id);
      selectWorkspace(created.id);
      await runSync(target);
    } catch {
      // Si falla, el usuario puede crearla a mano.
    } finally {
      ensuringRef.current = false;
    }
  };

  /**
   * Vacía los datos de este navegador y los vuelve a bajar del servidor.
   * El servidor no se toca: si él está vacío, quedas con una mesa nueva.
   */
  const resetCache = async () => {
    if (!connection) return;

    const ok = window.confirm(
      'Se borrarán los datos de este navegador y se volverán a bajar del servidor.\n\nEn el servidor no se borra nada. ¿Seguir?',
    );
    if (!ok) return;

    await db.transaction(
      'rw',
      db.workspaces,
      db.spaces,
      db.lists,
      db.cards,
      db.labels,
      async () => {
        await db.cards.clear();
        await db.labels.clear();
        await db.lists.clear();
        await db.spaces.clear();
        await db.workspaces.clear();
      },
    );

    const clean: Connection = { ...connection, cursor: 0, lastSyncAt: null };
    await upsertConnection(clean);
    setConnections(await loadConnections());
    setSpaceId(null);
    setWorkspaceId(null);
    setToast('Caché vaciada · bajando del servidor');
    await runSync(clean);
  };

  /** Borra las mesas que solo viven en este navegador. */
  const removeLocalWorkspaces = async () => {
    const ok = window.confirm(
      'Se eliminarán las mesas que solo existen en este navegador (no las del servidor). ¿Seguir?',
    );
    if (!ok) return;

    const removed = await deleteLocalWorkspaces();
    const remaining = await listWorkspaces();
    if (remaining[0]) selectWorkspace(remaining[0].id);
    setToast(removed > 0 ? `${removed} mesa(s) locales eliminadas` : 'No había mesas locales');
  };

  const openSettings = (section: SettingsSection = 'profile') => {
    setSettingsSection(section);
    setSettingsOpen(true);
  };

  /**
   * Cambiar el perfil. Se guarda aquí (caché) y se sube al servidor: el nombre,
   * el color y la foto son de la cuenta, no de este navegador, para que al
   * entrar desde otro equipo aparezcan igual (ADR-049).
   */
  const changeProfile = async (changes: Partial<Profile>) => {
    const next = { ...profile, ...changes };
    setProfile(next);
    await saveProfile(next);

    if (!connection) return;

    try {
      const result = await server.updateProfile(connection.serverUrl, connection.token, {
        name: next.name,
        avatarColor: next.avatarColor,
        avatarImage: next.avatarImage,
      });

      const synced: Profile = {
        name: result.user.name,
        avatarColor: result.user.avatar_color ?? null,
        avatarImage: result.user.avatar_image ?? null,
        updatedAt: result.user.profile_updated_at ?? Date.now(),
      };

      setProfile(synced);
      await saveProfile(synced);
    } catch {
      // Sin red: el cambio se queda en la caché y el servidor lo tendrá en la
      // próxima edición. No se pierde nada de lo que ya había.
    }
  };

  /**
   * Trae el perfil del servidor si cambió.
   *
   * La foto no viaja en cada sincronización (pesa): solo se pide cuando el
   * `profileUpdatedAt` del servidor es distinto del que tenemos.
   */
  const applyServerProfile = async (target: Connection, me: ServerProfile) => {
    // Se pregunta al ref porque esta función vive dentro de una sincronización
    // que puede haberse creado con un `profile` anterior.
    if (profileRef.current.updatedAt === me.profileUpdatedAt) return;

    try {
      const result = await server.me(target.serverUrl, target.token);
      const serverProfile: Profile = {
        name: result.user.name,
        avatarColor: result.user.avatar_color ?? null,
        avatarImage: result.user.avatar_image ?? null,
        updatedAt: result.user.profile_updated_at ?? me.profileUpdatedAt,
      };

      setProfile(serverProfile);
      await saveProfile(serverProfile);
    } catch {
      // Si falla, se reintenta en la próxima vuelta.
    }
  };

  const removeWorkspace = async () => {
    if (!currentWorkspace) return;
    const ok = window.confirm(
      `¿Eliminar la mesa "${currentWorkspace.name}" con todos sus espacios, colecciones y pestañas?\n\nNo se puede deshacer.`,
    );
    if (!ok) return;

    const removed = await deleteWorkspace(currentWorkspace.id);
    if (!removed) {
      setToast('No puedes borrar la única mesa de trabajo');
      return;
    }
    const next = workspaces.find((item) => item.id !== currentWorkspace.id) ?? null;
    if (next) selectWorkspace(next.id);
    setSettingsOpen(false);
    setToast('Mesa eliminada');
  };

  const removeSpace = async () => {
    if (!activeSpace) return;
    const ok = window.confirm(
      `¿Eliminar "${activeSpace.name}" con todas sus colecciones y pestañas?\n\nNo se puede deshacer.`,
    );
    if (!ok) return;

    const removed = await deleteSpace(activeSpace.id);
    if (!removed) {
      setToast('No puedes borrar el único espacio');
      return;
    }
    const next = spaces.find((space) => space.id !== activeSpace.id) ?? null;
    if (next) selectSpace(next.id);
    setSettingsOpen(false);
    setToast('Espacio eliminado');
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

  /** Cierra el editor y descarta la nota si quedó vacía sin guardar. */
  const closeNoteEditor = async (note: Note | null) => {
    setEditingNote(null);
    if (!note) return;
    const row = await db.notes.get(note.id);
    if (row && row.deletedAt === null && !row.title.trim() && !row.body.trim()) {
      await deleteNote(note.id);
    }
  };

  /** Crea una nota vacía en la colección y abre su editor. */
  const newNote = async (list: TabList) => {
    const note = await createNote(list.id);
    if (!note) return;
    setExpanded((current) => new Set(current).add(list.id));
    setEditingNote({ note, listName: list.name });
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
      const list = await createList(spaceId, sessionName());
      const { added } = await addCards(
        list.id,
        tabs.map((tab) => ({ url: tab.url, title: tab.title, favIconUrl: tab.favIconUrl })),
        { allowDuplicates: true },
      );
      setExpanded(new Set([list.id]));
      setQuery('');
      setToast(`Ventana guardada · ${added} pestañas`);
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
      const list = await createList(spaceId, sessionName());
      await addCards(
        list.id,
        tabs.map((tab) => ({ url: tab.url, title: tab.title, favIconUrl: tab.favIconUrl })),
        { allowDuplicates: true },
      );
      await browser.tabs.remove(tabs.map((tab) => tab.id));
      setExpanded(new Set([list.id]));
      setQuery('');
      setToast(`Guardadas y cerradas · ${tabs.length} pestañas`);
    } finally {
      setBusy(false);
    }
  };

  /** Agrupa todas las pestañas sueltas de una ventana (Chrome, Edge, Comet). */
  const groupAll = async (windowId: number) => {
    // Firefox todavía no tiene la API de grupos de pestañas: se avisa en vez de
    // fallar con un error técnico.
    if (browser.tabs.group === undefined) {
      setToast('Este navegador todavía no tiene grupos de pestañas');
      return;
    }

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

    const source = spaceCollections.find((list) => list.id === sourceId);
    if (!source || source.kind !== target.kind) return;

    if (zone === 'merge') {
      setMerge({ sources: [source], target });
      return;
    }

    await moveList(sourceId, target.id, zone);
    setToast('Orden actualizado');
  };

  const confirmMerge = async () => {
    if (!merge) return;
    let moved = 0;
    for (const source of merge.sources) moved += await mergeLists(source.id, merge.target.id);
    setSelection(null);
    setMerge(null);
    setToast(`Se combinaron en “${merge.target.name}” · ${moved} pestañas movidas`);
  };

  // ---------------------------------------------------------------------------
  // Selección múltiple
  // ---------------------------------------------------------------------------

  const toggleTabSelection = (card: Card) => {
    setSelection((current) => {
      if (!current || current.kind !== 'tabs') return { kind: 'tabs', ids: [card.id] };
      const ids = current.ids.includes(card.id)
        ? current.ids.filter((id) => id !== card.id)
        : [...current.ids, card.id];
      return ids.length > 0 ? { kind: 'tabs', ids } : null;
    });
  };

  const toggleCollectionSelection = (list: TabList) => {
    setSelection((current) => {
      if (!current || current.kind !== 'collections') return { kind: 'collections', ids: [list.id] };
      const ids = current.ids.includes(list.id)
        ? current.ids.filter((id) => id !== list.id)
        : [...current.ids, list.id];
      return ids.length > 0 ? { kind: 'collections', ids } : null;
    });
  };

  const selectAllCollections = () => {
    setSelection({ kind: 'collections', ids: visibleLists.map((list) => list.id) });
  };

  const openSelectedTabs = async () => {
    if (!selection || selection.kind !== 'tabs') return;
    let opened = 0;
    for (const id of selection.ids) {
      const card = await db.cards.get(id);
      if (!card || card.deletedAt !== null) continue;
      await browser.tabs.create({ url: card.url, active: false });
      opened += 1;
    }
    setToast(`${opened} pestañas abiertas`);
  };

  const deleteSelection = async () => {
    if (!selection) return;
    const what = selection.kind === 'tabs' ? 'pestañas' : 'colecciones';
    if (!window.confirm(`¿Borrar ${selection.ids.length} ${what}?`)) return;

    if (selection.kind === 'tabs') {
      for (const id of selection.ids) await deleteCard(id);
    } else {
      for (const id of selection.ids) await deleteList(id);
    }
    setSelection(null);
    setToast('Selección borrada');
  };

  const mergeSelection = () => {
    if (!selection || selection.kind !== 'collections' || selection.ids.length < 2) return;
    const ids = selection.ids;
    const target = spaceCollections.find((list) => list.id === ids[ids.length - 1]);
    const sources = ids
      .slice(0, -1)
      .map((id) => spaceCollections.find((list) => list.id === id))
      .filter((list): list is TabList => Boolean(list));
    if (target && sources.length > 0) setMerge({ sources, target });
  };

  const applyMove = async (targetSpaceId: string, targetListId: string | null, newName: string | null) => {
    if (!selection) return;
    const kind = selection.kind;
    const ids = selection.ids;
    setMoving(null);

    if (kind === 'tabs') {
      let listId = targetListId;
      if (!listId) {
        const created = await createList(targetSpaceId, newName ?? 'Sin título');
        listId = created.id;
      }
      for (const id of ids) await moveCard(id, listId, Number.MAX_SAFE_INTEGER);
      setToast(`${ids.length} pestañas movidas`);
    } else {
      for (const id of ids) await moveListToSpace(id, targetSpaceId);
      setToast(`${ids.length} colecciones movidas`);
    }

    setSelection(null);
    if (targetSpaceId !== spaceId) selectSpace(targetSpaceId);
  };

  const exportSelection = (format: 'json' | 'html' | 'txt') => {
    if (!selection || selection.kind !== 'collections') return;
    const chosen = spaceCollections.filter((list) => selection.ids.includes(list.id));
    const { content, filename, type } = buildExport(format, chosen, grouped, activeSpace?.name ?? 'Tabbitat');
    downloadFile(content, filename, type);
    setExportOpen(false);
    setToast('Descarga lista');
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
      const text = await file.text();

      // Marcadores HTML: sirve para Raindrop, Chrome, Edge y Firefox.
      if (looksLikeBookmarks(text)) {
        // Aviso si esas colecciones ya viven en otro espacio de la mesa: el
        // importador solo puede completar las de este espacio, así que las
        // demás acabarían como copias (ADR-064).
        const groups = parseBookmarksHtml(text);
        const names = new Set(groups.map((group) => nameKey(group.name)));

        const spacesOfWorkspace = await db.spaces
          .where('workspaceId')
          .equals(workspaceId ?? '')
          .toArray();
        const spaceNames = new Map(spacesOfWorkspace.map((space) => [space.id, space.name]));
        const ids = new Set(spacesOfWorkspace.map((space) => space.id));

        const elsewhere = (await db.lists.toArray()).filter(
          (list) =>
            list.deletedAt === null &&
            ids.has(list.spaceId) &&
            list.spaceId !== spaceId &&
            names.has(nameKey(list.name)),
        );

        if (elsewhere.length > 0) {
          const ejemplo = elsewhere[0]!;
          const ok = window.confirm(
            `Se importará en el espacio «${activeSpace?.name ?? ''}».\n\n` +
              `${elsewhere.length} de ${groups.length} colecciones ya existen en otros espacios de esta mesa ` +
              `(por ejemplo «${ejemplo.name}», en «${spaceNames.get(ejemplo.spaceId) ?? 'otro espacio'}»).\n\n` +
              'Se importarán también aquí, como copias. ¿Seguir?',
          );
          if (!ok) return;
        }

        const imported = await importBookmarks(spaceId, text, meId);
        setToast(
          `Importado: ${imported.cards} pestañas · ${imported.lists} colecciones nuevas${
            imported.reused > 0 ? ` · ${imported.reused} completadas` : ''
          }${imported.skipped > 0 ? ` · ${imported.skipped} repetidas` : ''}`,
        );
        return;
      }

      const { source, result, skipped } = await importAnyFile(text, workspaceId ?? undefined);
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
  // Sincronización con el servidor
  // ---------------------------------------------------------------------------

  useEffect(() => {
    void loadConnections().then((list) => {
      setConnections(list);
      setConnectionsReady(true);
    });
  }, []);

  const refreshServer = async (target: Connection) => {
    try {
      const [info, list] = await Promise.all([
        server.settings(target.serverUrl, target.token),
        server
          .invites(target.serverUrl, target.token)
          .then((result) => result.invites)
          .catch(() => [] as Invite[]),
      ]);
      setServerSettings(info);
      setInvites(list);
    } catch {
      setServerSettings(null);
    }
  };

  useEffect(() => {
    if (connection) void refreshServer(connection);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection?.id, connection?.token]);

  /**
   * Sincroniza. `quiet` es para la sincronización de fondo: no molesta con un
   * aviso cada 8 segundos, pero sí avisa (una sola vez) si algo falla.
   */
  const runSync = async (target: Connection, quiet = false) => {
    if (syncingRef.current) {
      pendingSyncRef.current = true;
      return;
    }
    syncingRef.current = true;
    setSyncing(true);

    const notice = (message: string) => {
      if (!quiet) {
        setToast(message);
        return;
      }

      // De fondo solo se avisa de un problema, y no en bucle.
      const last = lastNoticeRef.current;
      if (last && last.message === message && Date.now() - last.at < 60_000) return;
      lastNoticeRef.current = { message, at: Date.now() };
      setToast(message);
    };

    try {
      suppressWritesRef.current = true;
      const outcome = await syncConnection(target);
      const next: Connection = { ...target, cursor: outcome.cursor, lastSyncAt: Date.now() };
      await upsertConnection(next);
      setConnections(await loadConnections());

      if (outcome.me) void applyServerProfile(target, outcome.me);

      const nothingHappened = outcome.pulled === 0 && outcome.pushed === 0 && outcome.rejected === 0;
      if (nothingHappened) {
        if (!quiet) setToast('Todo al día');
        return;
      }

      const parts = [`${outcome.pulled} recibidas`, `${outcome.pushed} enviadas`];

      if (outcome.rejected === 0) {
        lastRejectionRef.current = null;
        setSyncProblem(null);
      } else {
        const label = describeRejection(outcome.rejected, outcome.rejectEntity, outcome.reason);
        parts.push(label);

        setSyncProblem({ count: outcome.rejected, label, message: outcome.rejectMessage });

        // Una fila que falla siempre se reintenta en cada vuelta. Se avisa una
        // vez por problema, no cada minuto: en Ajustes queda a la vista.
        const signature = `${outcome.rejected}|${outcome.reason}|${outcome.rejectMessage ?? ''}`;
        if (lastRejectionRef.current === signature) return;
        lastRejectionRef.current = signature;
      }

      notice(`Sincronizado · ${parts.join(' · ')}`);
    } catch (error) {
      notice(error instanceof Error ? error.message : 'No se pudo sincronizar');
    } finally {
      suppressWritesRef.current = false;
      syncingRef.current = false;
      setSyncing(false);

      // Si se guardó algo mientras sincronizaba, se repite: sin esto ese
      // cambio esperaría al siguiente latido.
      if (pendingSyncRef.current) {
        pendingSyncRef.current = false;
        window.setTimeout(() => void runSync(target, true), 600);
      }
    }
  };

  const connect = async (input: ConnectInput) => {
    setConnectError(null);
    const url = normalizeUrl(input.serverUrl);

    const granted = await requestServerPermission(url);
    if (!granted) throw new Error('Necesito permiso para hablar con ese servidor');

    const info = await server.info(url);
    const auth = input.register
      ? await server.register(url, {
          email: input.email.trim(),
          password: input.password,
          invite: input.invite,
        })
      : await server.login(url, input.email.trim(), input.password);

    const settings = await server.settings(url, auth.token).catch(() => null);

    // Si ya había una conexión a este servidor con la misma cuenta, se reutiliza
    // su id: así la caché local sigue valiendo y las mesas no se duplican.
    const previous = (await loadConnections()).find(
      (item) =>
        item.serverUrl === url && item.email.toLowerCase() === auth.user.email.trim().toLowerCase(),
    );

    const created: Connection = {
      id: previous?.id ?? crypto.randomUUID(),
      serverUrl: url,
      serverName: info.name,
      token: auth.token,
      userId: auth.user.id,
      email: auth.user.email,
      isAdmin: settings?.isAdmin ?? false,
      cursor: 0,
      lastSyncAt: null,
      createdAt: Date.now(),
    };

    await upsertConnection(created);
    setConnections(await loadConnections());
    setLoginOpen(false);

    // El perfil es de la cuenta, no de este navegador. Si aquí había uno propio
    // que nunca llegó al servidor (nombre de verdad y sin versión), se sube
    // este; si no, manda el del servidor.
    const localProfile = await loadProfile();
    const localIsNewer = !localProfile.updatedAt && localProfile.name !== DEFAULT_PROFILE.name;

    if (!localIsNewer) {
      const fromServer: Profile = {
        name: auth.user.name,
        avatarColor: auth.user.avatar_color ?? null,
        avatarImage: auth.user.avatar_image ?? null,
        updatedAt: auth.user.profile_updated_at ?? Date.now(),
      };
      setProfile(fromServer);
      await saveProfile(fromServer);
    } else {
      await changeProfile(localProfile);
    }

    setToast(`Conectado a ${info.name}`);
    await runSync(created);

    // Salta a la primera mesa que trajo el servidor.
    const pulled = (await listWorkspaces()).filter((item) => item.connectionId === created.id);
    if (pulled[0]) selectWorkspace(pulled[0].id);
  };

  const disconnect = async () => {
    if (!connection) return;
    const ok = window.confirm(
      'Se quitará la conexión. Tus mesas se quedan como copias locales, pero dejarán de sincronizarse.',
    );
    if (!ok) return;

    for (const item of workspaces.filter((w) => w.connectionId === connection.id)) {
      await db.workspaces.update(item.id, { connectionId: null, ...touch() });
    }
    await removeConnection(connection.id);
    setConnections(await loadConnections());
    setServerSettings(null);
    setInvites([]);
    setToast('Desconectado');
  };

  const toggleRegistration = async (open: boolean) => {
    if (!connection) return;
    const result = await server.setRegistrationOpen(connection.serverUrl, connection.token, open);
    setServerSettings((current) => (current ? { ...current, registrationOpen: result.registrationOpen } : current));
    setToast(result.registrationOpen ? 'Registro abierto' : 'Registro cerrado');
  };

  const loadMembers = useCallback(
    async (targetWorkspaceId: string) => {
      if (!connection) return;
      setMembersLoading(true);
      try {
        const result = await server.members(
          connection.serverUrl,
          connection.token,
          targetWorkspaceId,
        );
        setMembers(result.members);
        setMyMemberId(result.me);
      } catch {
        setMembers([]);
      } finally {
        setMembersLoading(false);
      }
    },
    [connection?.serverUrl, connection?.token],
  );

  useEffect(() => {
    if (settingsSection !== 'members' || !connection || !currentWorkspace) return;
    void loadMembers(currentWorkspace.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsSection, currentWorkspace?.id, connection?.id]);

  /** Envuelve una llamada que devuelve la lista de miembros ya actualizada. */
  const memberAction = async (run: () => Promise<{ members: Member[] }>) => {
    setMembersBusy(true);
    try {
      const result = await run();
      setMembers(result.members);
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'No se pudo completar');
    } finally {
      setMembersBusy(false);
    }
  };

  const changeMemberRole = async (userId: string, role: MemberRole) => {
    if (!connection || !currentWorkspace) return;
    await memberAction(() =>
      server.setMemberRole(connection.serverUrl, connection.token, currentWorkspace.id, userId, role),
    );
  };

  const removeMember = async (userId: string) => {
    if (!connection || !currentWorkspace) return;
    await memberAction(() =>
      server.removeMember(connection.serverUrl, connection.token, currentWorkspace.id, userId),
    );
    setToast(userId === myMemberId ? 'Has salido de la mesa' : 'Miembro quitado');
  };

  const changeMemberSpaces = async (
    userId: string,
    spaces: { restricted: boolean; spaceIds: string[] },
  ) => {
    if (!connection || !currentWorkspace) return;
    await memberAction(() =>
      server.setMemberSpaces(
        connection.serverUrl,
        connection.token,
        currentWorkspace.id,
        userId,
        spaces,
      ),
    );
  };

  /** Invitación a esta mesa: la persona entra como miembro. */
  const inviteMember = async () => {
    if (!connection || !currentWorkspace) return;
    setMembersBusy(true);
    try {
      const result = await server.workspaceInvite(
        connection.serverUrl,
        connection.token,
        currentWorkspace.id,
      );
      await copyText(`${connection.serverUrl}/join/${result.code}`);
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'No se pudo invitar');
    } finally {
      setMembersBusy(false);
    }
  };

  const loadInvites = useCallback(async () => {
    if (!connection) return;
    const result = await server
      .invites(connection.serverUrl, connection.token)
      .catch(() => ({ invites: [] as Invite[] }));
    setInvites(result.invites);
  }, [connection?.serverUrl, connection?.token]);

  /** Invitación para que alguien cree su cuenta en el servidor. */
  const createInvite = async () => {
    if (!connection) return;
    const result = await server.createInvite(connection.serverUrl, connection.token);
    await copyText(result.link);
    await loadInvites();
  };

  /** Copia un enlace y avisa: el botón tiene que hacer algo visible. */
  const copyText = async (text: string) => {
    const ok = await navigator.clipboard
      .writeText(text)
      .then(() => true)
      .catch(() => false);

    setToast(ok ? 'Enlace copiado' : 'No se pudo copiar el enlace');
  };

  const copyInvite = (link: string | null) => {
    if (!link) return;
    void copyText(link);
  };

  /** Nombre, color e icono del servidor. */
  const changeServerIdentity = async (changes: {
    serverName?: string;
    serverColor?: string | null;
    serverLogo?: string | null;
  }) => {
    if (!connection) return;

    try {
      const result = await server.setServerIdentity(
        connection.serverUrl,
        connection.token,
        changes,
      );

      setServerSettings((current) => (current ? { ...current, ...result } : result));

      // El nombre también vive en la conexión guardada: la cabecera lo usa.
      if (changes.serverName && changes.serverName !== connection.serverName) {
        const next = { ...connection, serverName: changes.serverName };
        await upsertConnection(next);
        setConnections(await loadConnections());
      }

      setToast('Servidor actualizado');
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'No se pudo actualizar');
    }
  };

  const revokeInvite = async (code: string) => {
    if (!connection) return;
    await server.revokeInvite(connection.serverUrl, connection.token, code);
    await loadInvites();
    setToast('Invitación revocada');
  };

  // Si el servidor se quedó sin mesas, se crea una sola vez.
  useEffect(() => {
    if (!connection || !connectionsReady) return;
    if (connectedWorkspaces.length === 0) void ensureServerWorkspace(connection);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection?.id, connectedWorkspaces.length, connectionsReady]);

  // Si este navegador tiene un perfil que nunca llegó al servidor (nombre de
  // verdad y sin versión), se sube al arrancar. Sin esto, quien ya estaba
  // conectado antes de que el perfil se guardara en la cuenta no lo subiría
  // nunca, y los demás seguirían viendo "Invitado".
  useEffect(() => {
    if (!connection || !connectionsReady) return;
    if (profile.updatedAt || profile.name === DEFAULT_PROFILE.name) return;
    void changeProfile(profile);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection?.id, connectionsReady, profile.updatedAt, profile.name]);

  // Lo que se guarda aquí sube enseguida: la sincronización se dispara al
  // escribir, no al reloj (ADR-047). Un respiro de 700 ms agrupa ráfagas
  // (arrastrar diez pestañas = un solo envío).
  useEffect(() => {
    if (!connection) return;

    let timer: number | undefined;

    const unsubscribe = onLocalWrite(() => {
      // Las escrituras de la propia sincronización no cuentan.
      if (suppressWritesRef.current) {
        pendingSyncRef.current = true;
        return;
      }

      if (timer !== undefined) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = undefined;
        void runSync(connection, true);
      }, 700);
    });

    return () => {
      unsubscribe();
      if (timer !== undefined) window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection?.id, connection?.token]);

  // Avisos en vivo: el servidor escribe cuando alguien guarda algo, así que no
  // hay que preguntar. Un cambio en otro navegador aparece al instante.
  useEffect(() => {
    if (!connection) return;

    let timer: number | undefined;
    const events = openEvents(connection.serverUrl, connection.token, () => {
      if (syncingRef.current) {
        pendingSyncRef.current = true;
        return;
      }

      // Un respiro corto: si llegan tres avisos seguidos, se baja una vez.
      if (timer !== undefined) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = undefined;
        void runSync(connection, true);
      }, 250);
    });

    return () => {
      events.close();
      if (timer !== undefined) window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection?.id, connection?.token]);

  // Latido de seguridad: cada 15 s, por si la conexión de avisos no está
  // disponible (en Cloudflare no hay SSE compartido entre peticiones).
  useEffect(() => {
    if (!connection) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void runSync(connection, true);
    }, 15_000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection?.id, connection?.token]);

  // Al volver a la pestaña se sincroniza al momento: lo que cambió en otro
  // navegador aparece sin esperar al latido.
  useEffect(() => {
    if (!connection) return;

    const onVisible = () => {
      if (document.visibilityState === 'visible') void runSync(connection, true);
    };

    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connection?.id, connection?.cursor]);

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  /** Fila de resultado para búsqueda y duplicados, con espacio y colección. */
  const renderCardResult = (card: Card) => {
    const info = listInfo.get(card.listId);
    return (
      <SearchResultRow
        key={card.id}
        card={card}
        listName={info?.name ?? 'Sin colección'}
        listColor={info?.color ?? null}
        spaceName={info?.spaceName ?? 'Sin espacio'}
        spaceColor={info?.spaceColor ?? null}
        selected={selection?.kind === 'tabs' && selection.ids.includes(card.id)}
        tags={card.labelIds
          .map((id) => labelInfo.get(id))
          .filter((tag): tag is { name: string; color: string } => Boolean(tag))}
        onSelect={toggleTabSelection}
        onOpen={(row) => void browser.tabs.create({ url: row.url, active: !openInBackground })}
        onOpenNew={(row) => void browser.tabs.create({ url: row.url, active: true })}
        onJump={jumpToCollection}
        onDelete={setPendingDelete}
      />
    );
  };

  // Sin conexión no hay app: Tabbitat vive en el servidor a propósito.
  if (!connectionsReady) return <div className="onboarding" />;

  if (connections.length === 0) {
    return (
      <>
        <Onboarding
          onConnect={() => setLoginOpen(true)}
          busy={syncing}
          error={connectError}
        />
        {loginOpen && (
          <LoginDialog
            initialUrl=""
            onClose={() => setLoginOpen(false)}
            onConnect={connect}
          />
        )}
        {toast && <div className="toast">{toast}</div>}
      </>
    );
  }

  return (
    <div
      className={`shell${dragActive ? ' is-dragging' : ''}${panelOpen ? '' : ' is-panel-closed'}${
        railOpen ? '' : ' is-rail-closed'
      }`}
    >
      {railOpen ? (
        <SpaceRail
        onCollapse={() => setRailOpen(false)}
        workspaces={workspaces}
        workspace={currentWorkspace}
        spaces={spaces}
        spaceId={spaceId}
        query={query}
        collectionCount={spaceCollections.length}
        userName={profile.name}
        avatarColor={profile.avatarColor}
        avatarImage={profile.avatarImage}
        searchRef={searchRef}
        onSelectSpace={selectSpace}
        onCreateSpace={(name) => void addSpace(name)}
        onSelectWorkspace={selectWorkspace}
        onCreateWorkspace={(name) => void addWorkspace(name)}
        onSortSpaces={() => void sortSpacesByName().then(() => setToast('Espacios ordenados'))}
        onQuery={changeQuery}
        onOpenSettings={() => openSettings('profile')}
        onOpenWorkspace={() => openSettings('workspace')}
        onDeleteWorkspace={() => void removeWorkspace()}
        onMoveSpace={(sourceId, targetId, where) => void moveSpace(sourceId, targetId, where)}
        />
      ) : (
        // Hueco del mismo tamaño (cero) para que el lienzo no cambie de columna.
        <div className="rail is-collapsed" aria-hidden="true" />
      )}

      {!railOpen && (
        <EdgeTab
          side="left"
          title="Mostrar espacios"
          top={railTabTop}
          onMove={setRailTabTop}
          onMoveEnd={flushTabPositions}
          onOpen={() => setRailOpen(true)}
        >
          <RailExpandIcon />
        </EdgeTab>
      )}

      <main className="canvas">
        <div className="canvas-scroll">
          {searching ? (
            <div className="view-head">
              <div className="space-head">
                <h1>Resultados</h1>
                <span className="space-sep" aria-hidden="true" />
                <span className="space-stat">
                  {results.length + noteResults.length}{' '}
                  {results.length + noteResults.length === 1 ? 'resultado' : 'resultados'} para “
                  {query.trim()}” · todos los espacios
                </span>
              </div>
            </div>
          ) : duplicatesOpen ? (
            <div className="view-head">
              <div className="space-head">
                <h1>Duplicados</h1>
                <span className="space-sep" aria-hidden="true" />
                <span className="space-stat">
                  {duplicateGroups.length}{' '}
                  {duplicateGroups.length === 1 ? 'grupo' : 'grupos'} · {duplicateTabCount}{' '}
                  {duplicateTabCount === 1 ? 'pestaña repetida' : 'pestañas repetidas'} · todos los
                  espacios
                </span>
              </div>
            </div>
          ) : (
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
                      {lists.length} {lists.length === 1 ? 'colección' : 'colecciones'}
                    </span>
                    <span className="space-sep" aria-hidden="true" />
                    <span className="space-stat">{totalTabs} pestañas</span>
                  </>
                )}
              </div>
            </div>
          )}

          {!searching && (
            <div className="board-head">
              <CollectionToolbar
                order={order}
                view={view}
                colorFilter={colorFilter}
                labels={labels}
                tagFilter={tagFilter}
                onOrder={setOrder}
                onView={setView}
                onColorFilter={setColorFilter}
                onTagFilter={setTagFilter}
                onExpandAll={expandAll}
                onCollapseAll={collapseAll}
                duplicatesOpen={duplicatesOpen}
                duplicateCount={duplicateGroups.length}
                onToggleDuplicates={toggleDuplicates}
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
              </div>
            </div>
          )}

          {searching ? (
            results.length === 0 && noteResults.length === 0 ? (
              <p className="empty-small">Nada por aquí. Prueba con otra palabra.</p>
            ) : (
              <>
                {noteResults.length > 0 && (
                  <div className="search-results search-notes">
                    <p className="search-group">Notas</p>
                    {noteResults.map((note) => {
                      const info = listInfo.get(note.listId);
                      return (
                        <NoteCard
                          key={note.id}
                          note={note}
                          spaceName={info?.spaceName ?? 'Sin espacio'}
                          listName={info?.name ?? 'Sin colección'}
                          onOpen={(row) =>
                            setEditingNote({
                              note: row,
                              listName: info
                                ? `${info.name} · ${info.spaceName}`
                                : 'Nota',
                            })
                          }
                          onDelete={setPendingNoteDelete}
                        />
                      );
                    })}
                  </div>
                )}

                {results.length > 0 && (
                  <div className="search-results">
                    {noteResults.length > 0 && <p className="search-group">Pestañas</p>}
                    {results.map(renderCardResult)}
                  </div>
                )}
              </>
            )
          ) : duplicatesOpen ? (
            duplicateGroups.length === 0 ? (
              <div className="empty">
                <p className="empty-title">Sin duplicados</p>
                <p className="empty-text">
                  No hay pestañas repetidas en los espacios de esta mesa.
                </p>
              </div>
            ) : (
              <div className="duplicates-panel">
                <p className="duplicates-hint">
                  Misma URL normalizada: se ignoran http/https, www, barra final y parámetros de
                  seguimiento. Revisa cada grupo y borra las copias que sobren.
                </p>
                {duplicateGroups.map((group) => (
                  <section key={group.key} className="duplicate-group">
                    <header className="duplicate-head">
                      <span className="duplicate-count">
                        {group.cards.length} copias
                      </span>
                      <span className="duplicate-url" title={group.key}>
                        {group.key}
                      </span>
                    </header>
                    <div className="search-results">
                      {group.cards.map(renderCardResult)}
                    </div>
                  </section>
                ))}
              </div>
            )
          ) : lists.length === 0 ? (
            <div className="empty">
              <p className="empty-title">Tu hábitat está vacío</p>
              <p className="empty-text">Crea una colección y arrastra pestañas desde el panel derecho.</p>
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
                  highlighted={focusedList === list.id}
                  cards={grouped[list.id] ?? EMPTY_CARDS}
                  notes={notesGrouped[list.id] ?? EMPTY_NOTES}
                  view={view}
                  expanded={expanded.has(list.id)}
                  selected={selection?.kind === 'collections' && selection.ids.includes(list.id)}
                  onSelect={() => toggleCollectionSelection(list)}
                  selectedCards={selectedCards}
                  labelInfo={labelInfo}
                  dragging={dragActive}
                  onToggle={() => toggle(list.id)}
                  onOpenCard={(card) =>
                    void browser.tabs.create({ url: card.url, active: !openInBackground })
                  }
                  onEditCard={setEditing}
                  onSelectCard={toggleTabSelection}
                  onDeleteCard={(card) => void deleteCard(card.id)}
                  onOpenAll={() => void openAll(list)}
                  onRestore={() => void restoreSession(list)}
                  onSaveCurrent={() => void saveCurrentInto(list)}
                  onNewNote={() => void newNote(list)}
                  onOpenNote={(note) => setEditingNote({ note, listName: list.name })}
                  onDeleteNote={(note) => setPendingNoteDelete(note)}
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
        <EdgeTab
          side="right"
          title="Abrir pestañas"
          top={panelTabTop}
          onMove={setPanelTabTop}
          onMoveEnd={flushTabPositions}
          onOpen={() => setPanelOpen(true)}
        >
          <ExpandIcon />
        </EdgeTab>
      )}

      {editingNote && (
        <NoteEditor
          note={editingNote.note}
          listName={editingNote.listName}
          onClose={() => void closeNoteEditor(editingNote.note)}
          onSave={(changes) => {
            void (async () => {
              await updateNote(editingNote.note.id, changes);
              setEditingNote(null);
              setToast('Nota guardada');
            })();
          }}
          onDelete={() => {
            setPendingNoteDelete(editingNote.note);
            setEditingNote(null);
          }}
        />
      )}

      {pendingNoteDelete && (
        <ConfirmDialog
          title="¿Quitar esta nota?"
          body={`“${noteTitle(pendingNoteDelete)}” se quitará de “${
            listInfo.get(pendingNoteDelete.listId)?.name ?? 'su colección'
          }”${
            listInfo.get(pendingNoteDelete.listId)?.spaceName
              ? `, en el espacio “${listInfo.get(pendingNoteDelete.listId)!.spaceName}”`
              : ''
          }. Las demás notas y pestañas no se tocan.`}
          confirmLabel="Quitar"
          danger
          onCancel={() => setPendingNoteDelete(null)}
          onConfirm={() => {
            const note = pendingNoteDelete;
            setPendingNoteDelete(null);
            void deleteNote(note.id);
          }}
        />
      )}

      {editing && (
        <TabEditor
          card={editing}
          labels={labels}
          onClose={() => setEditing(null)}
          onSave={(changes) => {
            void (async () => {
              const urlChanged = changes.url !== editing.url;
              await updateCard(editing.id, {
                customTitle: changes.customTitle,
                note: changes.note,
                // Al cambiar el destino, el favicon viejo ya no corresponde.
                ...(urlChanged ? { url: changes.url, favIconUrl: null } : {}),
              });
              if (workspaceId) {
                await setCardLabelsByNames(workspaceId, editing.id, changes.tags, meId);
              }
              setEditing(null);
              setToast('Pestaña actualizada');
            })();
          }}
        />
      )}

      {pendingDelete && (
        <ConfirmDialog
          title="¿Quitar esta pestaña?"
          body={`“${cardTitle(pendingDelete)}” se quitará de “${
            listInfo.get(pendingDelete.listId)?.name ?? 'su colección'
          }”${
            listInfo.get(pendingDelete.listId)?.spaceName
              ? `, en el espacio “${listInfo.get(pendingDelete.listId)!.spaceName}”`
              : ''
          }. Las demás pestañas de la colección no se tocan.`}
          confirmLabel="Quitar"
          danger
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => {
            const card = pendingDelete;
            setPendingDelete(null);
            void deleteCard(card.id).then(() =>
              setToast(`Pestaña quitada de “${listInfo.get(card.listId)?.name ?? 'la colección'}”`),
            );
          }}
        />
      )}

      {merge && (
        <ConfirmDialog
          title="¿Combinar colecciones?"
          body={
            merge.sources.length === 1
              ? `“${merge.sources[0]!.name}” se combinará con “${merge.target.name}”. Sus pestañas pasan a la segunda y la primera desaparece.`
              : `Las ${merge.sources.length} colecciones seleccionadas se combinarán en “${merge.target.name}”.`
          }
          confirmLabel="Combinar"
          onCancel={() => setMerge(null)}
          onConfirm={() => void confirmMerge()}
        />
      )}

      {moving && selection && (
        <MoveDialog
          kind={moving}
          count={selection.ids.length}
          spaces={spaces}
          currentSpaceId={spaceId}
          onClose={() => setMoving(null)}
          onMove={(targetSpaceId, targetListId, newName) => void applyMove(targetSpaceId, targetListId, newName)}
        />
      )}

      {exportOpen && selection?.kind === 'collections' && (
        <ExportDialog
          count={selection.ids.length}
          onDownload={exportSelection}
          onClose={() => setExportOpen(false)}
        />
      )}

      {selection && (
        <SelectionBar
          kind={selection.kind}
          count={selection.ids.length}
          onDeselect={() => setSelection(null)}
          onSelectAll={selection.kind === 'collections' ? selectAllCollections : undefined}
          onOpen={selection.kind === 'tabs' ? () => void openSelectedTabs() : undefined}
          onMove={() => setMoving(selection.kind)}
          onMerge={selection.kind === 'collections' ? mergeSelection : undefined}
          onExport={selection.kind === 'collections' ? () => setExportOpen(true) : undefined}
          onDelete={() => void deleteSelection()}
          onClose={() => setSelection(null)}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          section={settingsSection}
          onSection={setSettingsSection}
          onClose={() => setSettingsOpen(false)}
          profile={profile}
          onProfile={(changes) => void changeProfile(changes)}
          theme={theme}
          openInBackground={openInBackground}
          onTheme={setTheme}
          onOpenInBackground={setOpenInBackground}
          labels={labels}
          labelUsage={labelUsage}
          onCreateLabel={(name) => void ensureLabel(workspaceId ?? '', name, meId)}
          onRenameLabel={(id, name) => void renameLabel(id, name)}
          onColorLabel={(id, color) => void setLabelColor(id, color)}
          onDeleteLabel={(id) => void deleteLabel(id)}
          workspace={currentWorkspace}
          onWorkspace={(changes) => {
            if (currentWorkspace) void updateWorkspace(currentWorkspace.id, changes);
          }}
          onDeleteWorkspace={() => void removeWorkspace()}
          onExport={() => void exportAll()}
          onImport={(file) => void importFile(file)}
          serverProps={{
            connection,
            settings: serverSettings,
            invites,
            problem: syncProblem,
            onConnect: () => {
              setSettingsOpen(false);
              setLoginOpen(true);
            },
            onDisconnect: () => void disconnect(),
            onToggleRegistration: (open) => void toggleRegistration(open),
            onCreateInvite: () => void createInvite(),
            onCopyInvite: (link) => copyInvite(link),
            onRevokeInvite: (code) => void revokeInvite(code),
            onChangeIdentity: (changes) => void changeServerIdentity(changes),
            localWorkspaces: workspaces.filter((item) => !item.connectionId && item.deletedAt === null).length,
            onRemoveLocalWorkspaces: () => void removeLocalWorkspaces(),
            onResetCache: () => resetCache(),
          }}
          membersProps={{
            connection,
            workspaceName: currentWorkspace?.name ?? '',
            members,
            meId: myMemberId,
            spaces: spaces.map((space) => ({
              id: space.id,
              name: space.name,
              color: space.color ?? null,
            })),
            loading: membersLoading,
            busy: membersBusy,
            onInvite: () => void inviteMember(),
            onRole: (userId, role) => void changeMemberRole(userId, role),
            onRemove: (userId) => void removeMember(userId),
            onSpaces: (userId, value) => void changeMemberSpaces(userId, value),
          }}
        />
      )}

      {loginOpen && (
        <LoginDialog
          initialUrl={connection?.serverUrl ?? ''}
          onClose={() => setLoginOpen(false)}
          onConnect={connect}
        />
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
