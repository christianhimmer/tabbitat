# Tabbitat

**El hábitat de tus pestañas.** Guarda pestañas en colecciones, organiza por
espacios y etiquetas, escribe **notas** con formato, guarda y restaura sesiones
completas, y ten lo mismo en todos tus navegadores con **tu propio servidor**.

- Sin límite de pestañas y sin telemetría.
- Sin CDNs ni llamadas a terceros: la extensión funciona con el servidor apagado
  (lee de su caché) y sincroniza al volver.
- Código MIT, servidor incluido.

![Tabbitat: espacios a la izquierda, colecciones con sus pestañas y etiquetas a la derecha](docs/capturas/principal.png)

> **Necesitas dos cosas**: el **servidor** (un contenedor Docker o un Worker de
> Cloudflare con D1) y la **extensión** (Chrome, Edge, Comet o Firefox). La
> extensión **no funciona sola**: está pensada para que tus datos vivan en tu
> servidor.

**Sitio del proyecto:** <https://christianhimmer.github.io/tabbitat/>

---

## Índice

1. [Instalación rápida](#instalación-rápida)
2. [Instalar el servidor](#instalar-el-servidor)
   - [Opción B — Cloudflare Workers + D1](#opción-b--cloudflare-workers--d1)
3. [Instalar la extensión](#instalar-la-extensión)
4. [Conectar la extensión](#conectar-la-extensión)
5. [Invitar a otras personas](#invitar-a-otras-personas)
6. [Uso diario](#uso-diario)
7. [Desarrollo](#desarrollo)
8. [Problemas frecuentes](#problemas-frecuentes)
9. [Seguridad y privacidad](#seguridad-y-privacidad)

---

## Instalación rápida

Si ya tienes Docker y no quieres leer nada más:

```bash
git clone https://github.com/christianhimmer/tabbitat.git
cd tabbitat

cp server/.env.example server/.env
# edita server/.env: ADMIN_EMAIL y ADMIN_PASSWORD

docker compose up -d
curl http://localhost:8787/health
```

Debería responder algo como:

```json
{"ok":true,"service":"tabbitat-sync","version":"1.1.0"}
```

Luego compila la extensión y cárgala en el navegador:

```bash
npm install
npm run build          # Chrome, Edge, Comet
npm run build:firefox  # Firefox
```

Y conéctala a `http://localhost:8787` con el correo y la contraseña de
`server/.env`. Los detalles de cada paso, abajo.

---

## Instalar el servidor

Puedes alojarlo de dos formas: en tu propio equipo con **Docker** (abajo) o sin
servidor propio en **Cloudflare Workers + D1** (al final de esta sección). Las
dos hablan el mismo protocolo con la extensión.

### Qué necesitas

- Un equipo que esté encendido cuando quieras sincronizar (un mini-PC, un NAS,
  una Raspberry Pi, un VPS de 5 €, tu propio PC).
- Docker y Docker Compose. En Ubuntu/Debian:

  ```bash
  curl -fsSL https://get.docker.com | sh
  sudo usermod -aG docker $USER   # cerrar sesión y volver a entrar
  ```

- 100 MB de disco. La base de datos es **un solo archivo SQLite**.

### Paso 1 — Configuración

```bash
cd tabbitat
cp server/.env.example server/.env
```

Abre `server/.env` y cambia **dos líneas**:

```ini
ADMIN_EMAIL=tu@correo.com
ADMIN_PASSWORD=una-clave-larga-y-difícil
```

El resto puede quedarse como está:

| Variable | Para qué sirve | Por defecto |
|---|---|---|
| `PORT` | Puerto interno del contenedor | `8787` |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Cuenta que se crea en el primer arranque | — |
| `ALLOW_REGISTRATION` | `false` = solo se entra por invitación | `false` |
| `DATABASE_PATH` | Dónde vive el archivo de la base | `/data/tabbitat.db` |
| `TOKEN_DAYS` | Días que dura la sesión de un navegador | `90` |

> `server/.env` **nunca** se sube a Git: ya está en `.gitignore`.

### Paso 2 — Arrancar

```bash
docker compose up -d
```

Comprueba que responde:

```bash
curl http://localhost:8787/health
```

Si responde `200` con `"ok":true`, está listo. El servidor queda escuchando
**solo en `127.0.0.1`** del propio equipo: nadie de fuera entra.

### Paso 3 — Que lo alcancen los demás equipos

Tres opciones, de menos a más expuesta:

**a) Red local.** Cambia el puerto publicado en `docker-compose.yml`:

```yaml
ports:
  - "192.168.0.150:8787:8787"   # la IP de tu equipo en la red
```

Y usa `http://192.168.0.150:8787` en la extensión.

**b) Tailscale** (recomendado si ya lo usas): apunta el túnel de Tailscale a
`127.0.0.1:8787` y usa `http://100.x.y.z:8787` o `http://tu-equipo:8787`.

**c) Cloudflare Tunnel** (para que funcione desde cualquier sitio con HTTPS).
El `docker-compose.yml` ya trae el servicio `cloudflared`: crea un túnel en el
panel de Cloudflare, copia el token en `server/.env` como `TUNNEL_TOKEN` y:

```bash
docker compose up -d
```

Quedará en `https://tabbitat.tudominio.com`.

> **HTTPS importa** si vas a usar el navegador fuera de tu red: la extensión pide
> permiso para *ese* dominio y nada más.

### Respaldos

Todo está en el volumen `tabbitat-data`:

```bash
docker run --rm -v tabbitat-data:/d -v "$PWD":/out alpine \
  tar czf /out/tabbitat-$(date +%F).tar.gz -C /d .
```

Restaurar es descomprimir ese archivo en el mismo volumen con el contenedor
parado.

### Actualizar

```bash
git pull
docker compose up -d --build
```

La base de datos se migra sola al arrancar (solo añade columnas; nunca borra).

### Opción B — Cloudflare Workers + D1

Si no quieres tener un equipo encendido, el servidor también corre en
**Cloudflare Workers** con **D1** (SQLite gestionada). El plan gratuito alcanza
para uso personal; conviene revisar las cuotas vigentes de Workers y D1.

Requisitos: Node.js 20+ y una cuenta de Cloudflare. La guía completa está en
[`worker/README.md`](worker/README.md).

```bash
cd worker
npm install
npx wrangler login

# 1. Crea la base D1 y copia su database_id a worker/wrangler.toml
npx wrangler d1 create tabbitat-sync

# 2. Edita worker/wrangler.toml:
#    - name, PUBLIC_URL y SERVER_NAME
#    - routes: pon tu dominio si lo tienes; si no, borra routes y agrega
#      workers_dev = true para usar https://<worker>.<subdominio>.workers.dev
npx wrangler d1 migrations apply tabbitat-sync --remote

# 3. Cuenta administradora inicial (solo con la base vacía)
npx wrangler secret put ADMIN_EMAIL
npx wrangler secret put ADMIN_PASSWORD

# 4. Publica
npm run deploy
curl https://TU-WORKER/health
```

Debería responder:

```json
{"ok":true,"service":"tabbitat-sync","version":"1.1.0"}
```

Notas de esta opción:

- **Cuenta inicial:** si defines `ADMIN_EMAIL` y `ADMIN_PASSWORD` como secretos,
  se crea sola en la primera petición. Si no, el primer registro desde la
  extensión queda como administrador.
- **Dominio propio:** si el dominio está en Cloudflare, usa `routes` con
  `custom_domain = true` en `wrangler.toml`. Si no, `workers.dev` funciona sin
  configurar DNS.
- **Sincronización:** en Cloudflare no hay SSE compartido entre peticiones; la
  extensión sincroniza con un latido cada 15 s (en Docker los avisos son al
  instante).
- **Respaldo:** `npx wrangler d1 export tabbitat-sync --remote --output=tabbitat-backup.sql`.
- **Migrar desde Docker:** se pueden copiar las tablas del SQLite a D1; los
  tokens y mesas existentes se conservan.

---

## Instalar la extensión

### Chrome, Edge, Brave o Comet

```bash
npm install
npm run build      # deja la extensión en .output/chrome-mv3
```

1. Abre `chrome://extensions` (en Edge: `edge://extensions`).
2. Activa **Modo de desarrollador** (arriba a la derecha).
3. Pulsa **Cargar descomprimida**.
4. Elige la carpeta `.output/chrome-mv3`.

Debe aparecer una tarjeta llamada **Tabbitat**. Abre una pestaña nueva y verás
la app.

> Requiere Chrome 116 o superior (`tabGroups`).

### Firefox

```bash
npm run build:firefox     # deja la extensión en .output/firefox-mv2
npx wxt zip -b firefox    # empaqueta: .output/tabbitat-<versión>-firefox.zip
```

**Para probar** (desaparece al reiniciar Firefox):

1. `about:debugging#/runtime/this-firefox`
2. **Cargar complemento temporal**
3. Elige `.output/firefox-mv2/manifest.json`

**Para instalarlo de forma permanente**, el ZIP hay que firmarlo. Es gratis:

1. Entra en [addons.mozilla.org/developers](https://addons.mozilla.org/developers/).
2. *Enviar un nuevo complemento* → sube `.output/tabbitat-<versión>-firefox.zip`.
3. Elige **"On your own"** (*unlisted*): no aparece en la tienda, es solo para ti.
4. Mozilla devuelve un `.xpi` firmado en unos minutos. Ábrelo con Firefox.

> Firefox no tiene la API de grupos de pestañas: el panel lateral funciona, pero
> sin colores ni el botón "Agrupar todos".

### Safari

**No hay versión para Safari.** Safari acepta extensiones WebExtension, pero
empaquetarlas y firmarlas exige un Mac con Xcode y una cuenta de desarrollador de
Apple (99 $/año). Si alguien con Mac quiere hacerlo, el código es el mismo: se
convierte con `safari-web-extension-converter` y se publica en la App Store.

---

## Conectar la extensión

La primera vez que abres Tabbitat pide tres cosas:

1. **Dirección del servidor**: `https://tabbitat.tudominio.com`,
   `http://192.168.0.150:8787` o `http://localhost:8787`.
2. **Correo y contraseña** de la cuenta de `server/.env`.
3. El navegador pedirá **permiso para ese dominio**. Acepta: sin eso la
   extensión no puede hablar con tu servidor (y con ningún otro: solo con ese).

Si el servidor no tiene mesas todavía, se crea una. Si ya las tiene, se bajan
todas: colecciones, pestañas, etiquetas, notas y tu perfil (nombre, color y foto).

Una vez dentro:

- **Sincroniza sola**: al guardar algo (al instante) y con avisos en vivo del
  servidor para lo que cambie en otro navegador. En Docker los avisos son
  inmediatos; en Cloudflare se sincroniza con un latido cada 15 s.
- **Ajustes → Servidor** muestra cuándo fue la última sincronización.
- **Resincronizar** (en ese mismo panel) vacía la copia de este navegador y la
  baja otra vez del servidor. No borra nada en el servidor.

### En un segundo navegador

Instala la extensión, abre una pestaña nueva y conecta con **el mismo correo y
contraseña**. Aparece todo en segundos.

---

## Invitar a otras personas

El servidor admite varias cuentas, pero **cada persona tiene su propia mesa de
trabajo**: nadie ve las pestañas de nadie. Las invitaciones sirven para que
alguien pueda **crear su cuenta**, no para compartir tus mesas.

1. Con `ALLOW_REGISTRATION=false` (por defecto) **solo entra quien tenga una
   invitación**.
2. Tú, como administrador del servidor: **Ajustes → Servidor → Invitar al
   servidor**.
3. Pulsa **Crear invitación**: se genera un enlace y se copia al portapapeles
   (verás el aviso *"Enlace copiado"*).
4. Se lo pasas por donde quieras. La persona abre
   `https://tu-servidor/join/CODIGO`, instala la extensión, crea su cuenta y
   empieza con su mesa vacía.

Detalles:

- Caducan a los **14 días** y son de **un solo uso**.
- Se pueden revocar antes de que se usen (**Ajustes → Servidor**, la ✕ de cada
  invitación). La lista las numera: *Invitación 01*, *02*…
- Quien entra es **dueño de su cuenta y de su mesa**, pero **no** administrador
  del servidor: ese es el primero que se registró.
- Lo único que se comparte es el servidor (el espacio en disco). Nada de datos.

### Compartir una mesa de trabajo

Si quieres que alguien trabaje **en tus mismas colecciones**, se hace desde
**Ajustes → Miembros** (dentro de la mesa):

1. **Invitar miembros** → se copia un enlace.
2. La persona lo abre y entra: queda como **Miembro**.
3. Tú (dueño o admin) decides su papel y a qué espacios llega.

| Papel | Puede |
|---|---|
| **Dueño** | Todo. Hay uno solo y no puede salir de la mesa |
| **Admin** | Invitar y quitar gente, cambiar papeles, repartir espacios |
| **Miembro** | Guardar, editar colecciones y crear espacios |

**Espacios por persona:** por defecto un miembro ve todos. Si le quitas alguno,
el servidor deja de enviárselo y desaparece de su navegador; además no puede
escribir en él. Las **etiquetas siguen siendo privadas** de cada persona.

---

## Uso diario

| Acción | Cómo |
|---|---|
| Guardar la pestaña actual | Icono de la extensión → **Guardar** |
| Guardar todas las abiertas | Panel derecho → **Guardar ventana** |
| Guardar y cerrar | Panel derecho → **Guardar y cerrar** |
| Guardar una sola pestaña abierta | Arrástrala desde el panel a una colección |
| Buscar | `/` o escribe en la barra superior. Busca en **todos los espacios** de la mesa actual y cada resultado dice en qué **espacio** y **colección** vive; al pasar el ratón, ofrece **ir a la colección**, **abrir en una pestaña nueva** y **quitar** (con confirmación) |
| Buscar duplicados | Botón **Duplicados** en la barra del tablero: agrupa por URL normalizada (ignora http/https, `www`, barra final y parámetros de seguimiento) en todos los espacios y permite revisar y borrar las copias manualmente |
| Cambiar de espacio | `Alt+]` / `Alt+[` |
| Ocultar la lista de espacios | Icono junto a **Tabbitat** (vuelve con la pestaña del borde izquierdo) |
| Ocultar el panel de pestañas | Icono en la cabecera del panel |
| Mover esas dos pestañas | Arrástralas por el borde: se quedan donde las dejas |
| Editar una pestaña | Lápiz en la tarjeta: título, **descripción con Markdown**, **URL** y etiquetas (si cambias la URL, se limpia el favicon viejo) |
| Crear una nota | **⋯ de la colección → Nueva nota**: se escribe en una ventana encima del tablero, con **título**, barra de formato (negrita, títulos, listas, citas, código) y vista previa. Nada de abrir pestañas |
| Etiquetas | De la mesa: las mismas en todos los espacios. Se escriben y filtran al momento; si no existe, se crea |
| Sesiones | Guarda una ventana entera y restáurala cuando quieras |
| Respaldo | Ajustes → Datos → **Exportar** (JSON abierto) |
| Importar | Ajustes → Datos → **Importar**: JSON propio, export de Toby, marcadores HTML (Chrome, Raindrop) |

Atajos completos: **Ajustes → Atajos**.

---

## Desarrollo

```bash
npm install
npm run dev            # Chrome con recarga en caliente
npm run dev:firefox    # Firefox con recarga en caliente
```

| Comando | Qué hace |
|---|---|
| `npm run build` | Compila para Chrome → `.output/chrome-mv3` |
| `npm run build:firefox` | Compila para Firefox → `.output/firefox-mv2` |
| `npm run compile` | Comprueba tipos (`tsc --noEmit`) |
| `npm test` | Tests del modelo de datos (sin navegador) |
| `npx wxt zip` | Empaqueta para la Chrome Web Store |
| `npx wxt zip -b firefox` | Empaqueta para firmar en AMO |

Prueba de integración contra un servidor real (opcional):

```bash
docker compose up -d
TABBITAT_TEST_SERVER=http://127.0.0.1:8787 \
TABBITAT_TEST_EMAIL=tu@correo.com \
TABBITAT_TEST_PASSWORD=tu-clave \
npx vitest run src/sync/integration.test.ts
```

### Estructura

```
src/
├── entrypoints/
│   ├── background.ts     rellena el favicon cuando la página carga
│   ├── newtab/           la app (reemplaza la pestaña nueva)
│   └── popup/            guardar la pestaña actual
├── db/                   IndexedDB (Dexie): tipos, repositorio, importadores
├── sync/                 cliente HTTP, motor de sync, avisos SSE, conexiones
└── lib/                  utilidades (urls, markdown, colores, nombres)

server/
├── src/
│   ├── app.ts            rutas HTTP
│   ├── sync.ts           pull/push, permisos, last-write-wins
│   ├── events.ts         avisos en vivo (SSE)
│   ├── auth.ts           cuentas, sesiones, invitaciones
│   └── db.ts             esquema SQLite y migraciones
└── Dockerfile

worker/
├── src/                  mismo servidor adaptado a Workers + D1
├── migrations/           esquema D1
├── wrangler.toml         configuración del Worker y su dominio
└── README.md             guía de despliegue en Cloudflare
```

### Cómo funciona la sincronización

1. **Push**: el cliente manda solo las filas que cambiaron, en lotes de 150. El
   servidor aplica *last-write-wins* por `(updated_at, rev)` y les pone un
   número de secuencia nuevo.
2. **Pull**: el cliente pide "dame lo que cambió después del cursor N". El
   servidor filtra por las mesas donde la persona es miembro y no envía las
   etiquetas de otros.
3. **Avisos**: cuando el servidor aplica un push, avisa por **SSE** a los demás
   navegadores conectados. No hay sondeo: si nadie toca nada, no hay tráfico.
4. **Caché**: IndexedDB es solo caché. La verdad está en el servidor; por eso
   puedes vaciarla y bajarlo todo otra vez.

---

## Problemas frecuentes

**"No puedo conectar con el servidor".**
Comprueba `curl http://TU-SERVIDOR:8787/health` desde el mismo equipo donde está
el navegador. Si responde pero la extensión no, mira que hayas aceptado el
permiso del dominio.

**En Firefox, "conectar" no hace nada.**
Asegúrate de haber aceptado el aviso de permisos. Firefox solo lo concede si
pulsas el botón (no vale automatizarlo).

**Sale una barra con el nombre "Tabbitat" y un botón "Personalizar Chrome".**
No es nuestra: es el aviso de Chrome cuando una extensión ocupa la pestaña nueva.
Se quita con **clic derecho sobre la barra**, o en *Personalizar Chrome* →
desactivar *Mostrar pie de página*.

**"Todo al día" pero en otro navegador no aparece nada.**
Ese navegador no está conectado a la misma mesa, o la sesión caducó
(`TOKEN_DAYS`). Ajustes → Servidor → **Resincronizar**.

**Sale "1 pestaña con datos incompletos" en Ajustes → Servidor.**
Una fila concreta no se puede guardar en el servidor y se reintenta sola. El
detalle técnico aparece debajo; con él se puede arreglar. No afecta al resto.

**He perdido el servidor, ¿he perdido mis pestañas?**
No, si algún navegador las tiene: al reconectar, la mesa se vuelve a crear en el
servidor desde esa caché. Por eso conviene tener la extensión instalada en más de
un navegador, o exportar un respaldo de vez en cuando.

**¿Cuánto ocupa?**
La extensión pesa ~620 KB (fuente incluida). El servidor, con miles de pestañas,
unos pocos MB. Un respaldo completo de 1.000 pestañas ronda 1 MB.

**¿Y si no quiero mantener un servidor encendido?**
Usa la opción de Cloudflare Workers + D1 de arriba: no hay equipo que mantener y
la extensión se conecta igual con la URL del Worker.

---

## Seguridad y privacidad

- **Sin telemetría, sin analytics, sin CDN.** La extensión solo habla con el
  servidor que tú configuras. El permiso se pide para ese dominio y ninguno más.
- **Contraseñas** con `scrypt` (sal aleatoria por cuenta) y sesiones con tokens
  opacos: la base de datos no guarda ninguna contraseña en claro.
- **Las etiquetas son privadas por persona**; el servidor nunca envía las de
  otros, ni siquiera dentro de la misma mesa.
- **Cada navegador tiene su sesión**: cerrar sesión en uno no cierra la de otro.
- Los respaldos son **JSON abierto**: puedes leerlos y migrarlos a otro sitio.

Lo que **no** hace:

- No cifra la base de datos en reposo: si alguien entra en tu servidor, la lee.
  Para eso está el cifrado de disco del propio equipo.
- No ofrece 2FA todavía.

---

## Licencia

MIT — ver [LICENSE](LICENSE).

Este proyecto es una **reimplementación independiente**. No contiene código,
assets, iconos ni textos de ninguna extensión de terceros, y no está afiliado a
ningún producto comercial.

Tipografía: **Plus Jakarta Sans** variable (SIL OFL 1.1, ver
`public/fonts/OFL.txt`), empaquetada con la extensión. Nada de CDNs.
