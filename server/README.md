# tabbitat-sync

Servidor de sincronización de **Tabbitat**: cuentas, mesas de trabajo
compartidas y el protocolo de sync que usa la extensión.

Un solo contenedor, un solo archivo SQLite. El respaldo es copiar un archivo.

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

1. En el panel de Cloudflare: **Zero Trust → Tunnels → Create**.
2. Apunta el túnel a `http://tabbitat-sync:8787`.
3. Copia el token y descomenta el servicio `cloudflared` del `docker-compose.yml`
   poniendo `CLOUDFLARE_TUNNEL_TOKEN` en `server/.env`.

Te queda una URL `https://algo.tudominio.com` con HTTPS válido. Cloudflare
termina el TLS, así que ve el tráfico (no las contraseñas de tus cuentas, que
van hasheadas, pero sí las URLs que sincronizas). Si eso te incomoda, usa B.

### Opción B — Tailscale (privado, cero exposición)

```bash
tailscale serve --bg 8787
```

Queda en `https://<maquina>.<tu-tailnet>.ts.net`. Solo entra quien esté en tu
Tailnet. Es lo que usa el dueño del proyecto para su familia.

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
