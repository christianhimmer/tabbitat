# tabbitat-sync

Servidor de sincronización de **Tabbitat**: cuentas, mesas de trabajo
compartidas y el protocolo de sync que usa la extensión.

Un solo contenedor, un solo archivo SQLite. El respaldo es copiar un archivo.

> ¿Prefieres no mantener un servidor propio? El mismo servidor está disponible
> como **Cloudflare Worker + D1**: ver [`worker/README.md`](../worker/README.md).

## Arranque rápido

```bash
cp server/.env.example server/.env
# edita ADMIN_EMAIL y ADMIN_PASSWORD
docker compose up -d
```

Comprueba que responde:

```bash
curl http://localhost:8787/health
# {"ok":true,"service":"tabbitat-sync","version":"0.1.0"}
```

La primera vez se crea tu cuenta y una mesa de trabajo con los datos del `.env`.

## Conectar la extensión

1. Abre Tabbitat → **Ajustes → Perfil → Conectar a mi servidor** (próximamente
   en la extensión; el servidor ya está listo).
2. Pega la URL: `http://192.168.0.150:8787` en tu red, o la del túnel.
3. Correo y contraseña del `.env`.

## Exponerlo fuera de casa

El puerto está atado a `127.0.0.1` a propósito: no queda abierto a internet.

### Opción A — Cloudflare Tunnel (fácil, sin abrir puertos)

El servicio `cloudflared` ya viene en el `docker-compose.yml`; solo necesita el
token en `server/.env` como `TUNNEL_TOKEN`.

1. En el panel de Cloudflare: **Zero Trust → Tunnels → Create** (túnel dedicado,
   no reutilices uno que sirva otras webs).
2. Ruta pública: `tabbitat.tudominio.com` → `http://tabbitat-sync:8787`.
3. Copia el token del túnel a `server/.env`: `TUNNEL_TOKEN=eyJ...`
4. `docker compose up -d`

Te queda `https://tabbitat.tudominio.com` con HTTPS válido. Cloudflare termina
el TLS, así que ve el tráfico (no las contraseñas, que van hasheadas, pero sí
las URLs que sincronizas). Si eso te incomoda, usa B.

### Opción B — Tailscale (privado, cero exposición)

```bash
tailscale serve --bg 8787
```

Queda en `https://<maquina>.<tu-tailnet>.ts.net`. Solo entra quien esté en tu
Tailnet. Es lo que usa el dueño del proyecto para su familia.

## Compartir una mesa con alguien de otro servidor

Cada mesa vive en **el servidor de quien la creó**. No hay federación ni
servidores hablándose: la extensión se conecta a **varios servidores a la vez**,
cada uno con su cuenta.

1. Juan, dueño de la mesa, invita por correo:

   ```bash
   curl -X POST https://juan.example.com/workspaces/<id>/invites \
     -H "authorization: Bearer <token>" \
     -H 'content-type: application/json' \
     -d '{"role":"editor","email":"amigo@example.com"}'
   ```

2. Le manda el enlace `https://juan.example.com/join/<codigo>`.
3. El invitado abre la página, ve de qué mesa se trata y sigue las instrucciones:
   en la extensión, Ajustes → Cuenta → Conectar, pega la URL y el código.
4. En el riel le aparece **esa mesa** junto a las suyas. El servidor de Juan no
   conoce al de nadie más.

El registro sigue cerrado: sin invitación no entra nadie, ni en tu servidor ni
en el de tu amigo.

## Cuentas e invitaciones

- **Registro cerrado por defecto** (`ALLOW_REGISTRATION=false`). Solo entra
  quien tenga invitación.
- El **dueño** de una mesa invita con `POST /workspaces/:id/invites` y pasa el
  código. El invitado se registra con ese código y queda como `editor` o
  `viewer`.
- **Las etiquetas son privadas**: el servidor nunca envía las de otra persona,
  aunque compartan la misma mesa.

## API

| Método | Ruta | Qué hace |
|---|---|---|
| GET | `/health` | Estado y versión |
| POST | `/auth/register` | Crear cuenta (con `invite` si el registro está cerrado) |
| POST | `/auth/login` | Devuelve token |
| POST | `/auth/logout` | Revoca el token |
| GET | `/auth/me` | Usuario y sus mesas con rol |
| GET | `/workspaces` | Mesas donde participa |
| POST | `/workspaces` | Crear mesa (queda como dueño) |
| POST | `/workspaces/:id/invites` | Crear invitación (solo dueño) |
| POST | `/invites/:code/accept` | Aceptar invitación |
| GET | `/sync/pull?cursor=N` | Cambios desde el cursor |
| POST | `/sync/push` | Subir cambios |

El token va en `Authorization: Bearer <token>`.

## Cómo sincroniza

- Cada fila lleva `server_seq`, un contador monotónico del servidor. El cliente
  lo usa como **cursor**: "dame lo que cambió después de N".
- Los conflictos se resuelven por **last-write-wins** con `(updated_at, rev)`.
  Gana la escritura más nueva; si empatan, gana el `rev` mayor.
- `viewer` no puede escribir: el servidor rechaza sus cambios.
- El `owner_id` de una etiqueta **lo pone el servidor**, nunca el cliente.

## Respaldos

```bash
docker compose exec tabbitat-sync sh -c 'cp /data/tabbitat.db /data/backup-$(date +%F).db'
```

O copia el volumen. Con WAL activo, para un respaldo en caliente usa
`sqlite3 /data/tabbitat.db ".backup /data/backup.db"`.

## Desarrollo

```bash
cd server
npm install
ADMIN_EMAIL=yo@test.com ADMIN_PASSWORD=clave12345 npm run dev
```

Sin Docker, la base se crea en `./data/tabbitat.db`.
