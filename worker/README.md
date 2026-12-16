# tabbitat-sync en Cloudflare

Servidor de sincronización de **Tabbitat** para **Cloudflare Workers** con **D1**
(base SQLite gestionada). Es una alternativa al contenedor Docker de `server/`:
no necesitas un equipo encendido ni abrir puertos.

La extensión usa el mismo protocolo que con el servidor Docker.

## Qué incluye

- API Hono adaptada a D1 asíncrono (`src/`).
- Contraseñas con PBKDF2 (Web Crypto); también verifica hashes `scrypt` antiguos
  y los migra al iniciar sesión.
- Invitaciones, mesas compartidas, miembros y sync `pull`/`push` por lotes.
- Migración D1 con el esquema (`migrations/0001_init.sql`).
- Configuración de Worker en `wrangler.toml`.

## Requisitos

- Node.js 20 o superior.
- Una cuenta de Cloudflare (el plan gratuito alcanza para uso personal; revisa
  las cuotas vigentes de Workers y D1).

## Despliegue paso a paso

1. **Instala dependencias y entra a Cloudflare:**

   ```bash
   cd worker
   npm install
   npx wrangler login
   ```

2. **Crea la base D1:**

   ```bash
   npx wrangler d1 create tabbitat-sync
   ```

   Copia el `database_id` que devuelve a `wrangler.toml`.

3. **Ajusta `wrangler.toml`:**

   - Cambia `name` si quieres otro nombre de Worker.
   - Pon tu URL en `PUBLIC_URL` (por ejemplo `https://tabbitat.tudominio.com`).
   - Si **no** tienes dominio propio, borra el bloque `routes` y agrega
     `workers_dev = true`. Al desplegar te quedará
     `https://<nombre-worker>.<tu-subdominio>.workers.dev`.
   - Si tienes tu dominio en Cloudflare, reemplaza `tabbitat.christianhimmer.com`
     en `routes` por el tuyo (`custom_domain = true`).
   - Opcional: cambia `SERVER_NAME`, `ALLOW_REGISTRATION`, `TOKEN_DAYS` y
     `PULL_LIMIT`.

4. **Aplica el esquema a D1:**

   ```bash
   npm run db:migrate:remote
   ```

5. **Crea la cuenta administradora inicial** (solo con la base vacía). Con estos
   secretos, la primera petición crea el usuario y su mesa:

   ```bash
   npx wrangler secret put ADMIN_EMAIL
   npx wrangler secret put ADMIN_PASSWORD
   ```

   Si no los defines, el primer registro desde la extensión será el
   administrador.

6. **Despliega:**

   ```bash
   npm run deploy
   ```

   Comprueba:

   ```bash
   curl https://TU-WORKER/health
   # {"ok":true,"service":"tabbitat-sync","version":"1.1.0"}
   ```

7. **Conecta la extensión** con la URL del Worker y el correo/contraseña de la
   cuenta administradora.

## Desarrollo local

```bash
npm run db:migrate:local
npm run dev
```

Para probar el admin en local, crea `worker/.dev.vars` (ignorado por Git):

```ini
ADMIN_EMAIL=tu@correo.com
ADMIN_PASSWORD=una-clave-larga
```

## Respaldos de D1

```bash
npx wrangler d1 export tabbitat-sync --remote --output=tabbitat-backup.sql
```

Para restaurar, ejecuta ese SQL sobre una base D1:

```bash
npx wrangler d1 execute tabbitat-sync --remote --file=tabbitat-backup.sql
```

## Notas

- **Sincronización:** el Worker no mantiene conexiones SSE en memoria entre
  peticiones; `/sync/events` responde `204` y la extensión sincroniza con un
  latido cada 15 s. Los cambios de otro navegador pueden tardar hasta ~15 s.
- **Datos:** todo vive en D1; la extensión mantiene su caché local en
  IndexedDB y sigue funcionando si el Worker no responde.
- **Migrar desde Docker:** exporta las tablas del SQLite antiguo y cárgalas en
  D1; los tokens existentes (sha256) y mesas se conservan si se copian tal cual.
