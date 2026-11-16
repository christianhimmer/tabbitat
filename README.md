# Tabbitat

**El hábitat de tus pestañas.** Gestor de pestañas para Chrome: guarda pestañas en
colecciones, guarda y restaura sesiones completas, y encuéntralo todo al instante.

Tu servidor, tus datos. Sin límite de pestañas y sin telemetría.

> Estado: **fase 1 completa**. Corre en Chrome con: colecciones en acordeón,
> espacios con color, arrastrar y soltar pestañas, selección múltiple, mover,
> combinar, exportar (JSON/HTML/TXT), sesiones, etiquetas por pestaña, grupos de
> pestañas de Chrome y búsqueda. 57 tests del modelo de datos.

## Qué hace hoy

| Área | Detalle |
|---|---|
| **Espacios** | crear, renombrar y elegir color; cada espacio agrupa sus colecciones |
| **Colecciones** | crear, renombrar, color, ordenar A–Z, borrar; acordeón con estado recordado |
| **Pestañas** | guardar la actual, guardar ventana, arrastrar desde el panel de pestañas abiertas |
| **Arrastrar** | pestaña abierta → colección; pestaña guardada → otra colección o reordenar; colección → reordenar o fusionar |
| **Selección** | múltiple y excluyente (pestañas o colecciones); mover, combinar, exportar, borrar |
| **Etiquetas** | por pestaña, se escriben separadas por coma o se eligen de las existentes |
| **Ventana completa** | guardar todas las pestañas abiertas como una colección (o guardarlas y cerrarlas) |
| **Vista** | tarjetas, compacta, lista o cuadrícula; orden por fecha, nombre o manual |
| **Respaldo** | exportar/importar JSON propio, export de Toby y marcadores HTML (Chrome, Raindrop) |
| **Ajustes** | perfil, tema, etiquetas, datos de la mesa de trabajo, atajos |
| **Atajos** | `/` busca, `Esc` limpia, `Ctrl+Enter` guarda, `Alt+]` / `Alt+[` cambian de espacio |

## Por qué existe

El plan gratuito de los gestores de pestañas comerciales se corta a las pocas
decenas de pestañas guardadas. Tabbitat no tiene tope, no pide cuenta y no manda
nada a ningún servidor: tus pestañas viven en tu navegador.

## Principios

1. **Tu servidor manda.** La extensión se conecta a un servidor propio: los datos
   son tuyos y todos los navegadores ven lo mismo. IndexedDB es la caché local,
   así que la app sigue funcionando sin conexión y sincroniza al volver.
2. **Cuenta propia.** Cada persona se registra en un servidor con invitación.
3. **Tus datos son tuyos.** Exportación en JSON abierto, siempre disponible.
4. **Sin telemetría.** Cero analytics, cero llamadas a dominios de terceros.
5. **Permisos mínimos.** `storage`, `unlimitedStorage`, `tabs`, `tabGroups`.

Tipografía: **Plus Jakarta Sans** variable (un archivo de 27 KB, todos los
pesos), empaquetada con la extensión (SIL OFL 1.1, ver `public/fonts/OFL.txt`).
Nada de CDNs: la extensión funciona sin conexión.

## Servidor (opcional)

**La extensión necesita un servidor.** Es la única forma de que Chrome, Edge y
Firefox vean lo mismo. Está en `server/` y se levanta con Docker:

```bash
cp server/.env.example server/.env   # editar ADMIN_EMAIL y ADMIN_PASSWORD
docker compose up -d
curl http://localhost:8787/health
```

En la extensión: al abrirla pide la dirección del servidor (`https://tuservidor.com`
o la IP de tu máquina), el correo y la contraseña.

Un contenedor, un archivo SQLite, cuentas por invitación y las etiquetas
privadas por persona. Detalles y cómo exponerlo sin abrir puertos
(Cloudflare Tunnel o Tailscale) en [`server/README.md`](server/README.md).

## Instalación para desarrollo

```bash
npm install
npm run dev          # Chrome con recarga en caliente
```

Compilar la extensión para cargarla a mano:

```bash
npm run build        # genera .output/chrome-mv3
```

Luego en Chrome: `chrome://extensions` → modo desarrollador → *Cargar
descomprimida* → seleccionar `.output/chrome-mv3`.

Empaquetar para la Chrome Web Store:

```bash
npm run zip
```

### Firefox

```bash
npm run build:firefox   # genera .output/firefox-mv2
npx wxt zip -b firefox  # genera .output/tabbitat-<versión>-firefox.zip
```

Para probar sin firmar: `about:debugging#/runtime/this-firefox` → *Cargar
complemento temporal* → seleccionar `.output/firefox-mv2/manifest.json`. Un
complemento temporal **desaparece al reiniciar** Firefox.

Para instalarlo de forma permanente, el ZIP se firma gratis en
[addons.mozilla.org](https://addons.mozilla.org/developers/) como *unlisted*
(autodistribución): Mozilla devuelve un `.xpi` firmado que se instala con
normalidad.

Diferencias con Chrome:

| Tema | Chrome / Edge / Comet | Firefox |
|---|---|---|
| Grupos de pestañas | Sí (`tabGroups`) | No existe la API: el panel funciona sin colores |
| Manifest | MV3 | MV2 (por defecto de WXT) |
| Permiso del servidor | `optional_host_permissions` | Patrones en `optional_permissions` |

Tests del modelo de datos (sin navegador, con `fake-indexeddb`):

```bash
npm test             # una pasada
npm run test:watch   # en desarrollo
```

## Estructura

```
src/
├── entrypoints/
│   ├── background.ts     service worker: crea el espacio personal al instalar
│   ├── newtab/           reemplaza la pestaña nueva
│   └── popup/            guardar la pestaña actual en una colección
├── db/
│   ├── types.ts          modelo de datos (Space, TabList, Card, Label)
│   ├── db.ts             esquema Dexie / IndexedDB
│   ├── repo.ts           toda la escritura pasa por aquí
│   ├── backup.ts         exportar / importar JSON
│   ├── toby.ts           importar el export de Toby
│   └── *.test.ts         tests del repositorio, respaldo e importador
├── lib/                  ids, urls, nombres únicos, lectura de JSON ajeno
└── test/                 setup de tests (IndexedDB en memoria)
```

### Modelo de datos en una línea

```
space (personal | shared) → list (collection | session) → card (pestaña)
```

Todo dato pertenece a un **espacio**. Un espacio `personal` nunca sale del
navegador; un espacio `shared` vivirá en un servidor propio (fase 3). El modelo ya
lo contempla para no tener que migrar después.

Cada entidad lleva `updatedAt` + `rev` y se borra con *tombstone* (`deletedAt`),
nunca con un `DELETE` físico: es lo que permite sincronizar sin perder datos.

### Respaldo

`Exportar` descarga un único JSON con todos los espacios, colecciones, sesiones,
pestañas y etiquetas. Las etiquetas viajan **por nombre**, no por id, así el
archivo sirve entre equipos y sobrevive a un borrado de la base.

`Importar` es **aditivo**, nunca destructivo:

- reutiliza la lista que tenga el mismo nombre y tipo; si no existe, la crea;
- salta las URLs que ya estén en la lista destino;
- en sesiones conserva las pestañas repetidas del propio archivo, porque una
  ventana real puede tener dos pestañas iguales.

### Migrar desde Toby

El mismo botón **Importar** acepta el export JSON de Toby (`version: 4`). Se
detecta por el contenido del archivo, no por el nombre. Traducción:

| Toby | Tabbitat |
|---|---|
| `groups[]` | un **espacio** por grupo |
| `lists[].title` | colección |
| `cards[].url` / `title` | pestaña |
| `cards[].customTitle` | título propio (solo si cambia) |
| `cards[].customDescription` | nota |
| `cards[].description` | se descarta: es la meta de la página |
| `cards[].url = /note.html` | se omite: es una nota, no una pestaña |

Dos listas con el mismo título en un grupo se renombran a `Nombre (2)` para que
ninguna absorba a la otra. Importar el mismo archivo dos veces no duplica nada.

## Roadmap

| Fase | Contenido |
|---|---|
| 0 | Nombre, licencia, scaffold, docs ✅ |
| 1 | Newtab, colecciones, sesiones, búsqueda, drag & drop, selección múltiple, etiquetas, export/import, migración desde Toby ✅ |
| 2 | Importar marcadores HTML, omnibox `tb/`, panel lateral, temas manuales |
| 3 | Servidor Docker: cuentas, mesas compartidas, invitaciones, sync — **servidor listo**, falta el cliente en la extensión |
| 4 | Colecciones públicas, Next/to-do, roles finos |

## Licencia

MIT — ver [LICENSE](LICENSE).

Este proyecto es una **reimplementación independiente**. No contiene código,
assets, iconos ni textos de ninguna extensión de terceros, y no está afiliado a
ningún producto comercial.
