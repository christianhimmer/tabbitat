import { useEffect, useState } from 'react';
import type { Connection } from '@/sync/connections';
import type { Invite, ServerSettings } from '@/sync/client';
import { timeAgo } from '@/lib/time';
import { fileToImage } from '@/lib/image';
import { COLOR_OPTIONS } from '@/lib/tabColors';
import { colorFor } from './Favicon';

interface Props {
  connection: Connection | null;
  settings: ServerSettings | null;
  invites: Invite[];
  onConnect: () => void;
  onDisconnect: () => void;
  onToggleRegistration: (open: boolean) => void;
  onCreateInvite: () => void;
  onCopyInvite: (link: string | null) => void;
  onRevokeInvite: (code: string) => void;
  /** Nombre, color e icono del servidor (solo administrador). */
  onChangeIdentity: (changes: {
    serverName?: string;
    serverColor?: string | null;
    serverLogo?: string | null;
  }) => void;
  /** Filas que el servidor rechaza (y el detalle del fallo, si lo hay). */
  problem: { count: number; label: string; message?: string } | null;
  /** Mesas que solo existen en este navegador. */
  localWorkspaces: number;
  onRemoveLocalWorkspaces: () => void;
  onResetCache: () => void;
}

/** Ajustes → Servidor: conexión, estado e invitaciones. */
export function ServerSection({
  connection,
  settings,
  invites,
  onConnect,
  onDisconnect,
  onToggleRegistration,
  onCreateInvite,
  onCopyInvite,
  onRevokeInvite,
  onChangeIdentity,
  problem,
  localWorkspaces,
  onRemoveLocalWorkspaces,
  onResetCache,
}: Props) {
  // "hace 2 min" se queda obsoleto si no se refresca: un reloj de 30 s.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const name = settings?.serverName ?? connection?.serverName ?? '';
  const [draftName, setDraftName] = useState(name);

  useEffect(() => {
    setDraftName(name);
  }, [name]);

  const [palette, setPalette] = useState(false);
  const isAdmin = settings?.isAdmin === true;
  const updated = timeAgo(connection?.lastSyncAt ?? null, now);

  if (!connection) {
    return (
      <>
        <p className="settings-note">
          Tabbitat necesita un servidor: ahí viven tus pestañas y desde ahí las ven todos tus
          navegadores.
        </p>
        <div className="settings-row">
          <div className="settings-row-text">
            <strong>Conectar con un servidor</strong>
            <span>Necesitas la dirección, tu correo y tu contraseña.</span>
          </div>
          <button type="button" className="button" onClick={onConnect}>
            Iniciar sesión
          </button>
        </div>
        <p className="settings-note">
          ¿No tienes servidor? Se instala con Docker en dos comandos. Instrucciones en el README del
          proyecto.
        </p>
      </>
    );
  }

  return (
    <>
      <div className="profile-row">
        {settings?.serverLogo ? (
          <img className="workspace-logo is-big" src={settings.serverLogo} alt="" />
        ) : (
          <span
            className="workspace-chip is-big"
            style={{ background: settings?.serverColor ?? colorFor(name || 'Tabbitat') }}
            aria-hidden="true"
          />
        )}
        <div className="profile-text">
          <strong>{name}</strong>
          <span>{connection.serverUrl}</span>
        </div>
        {isAdmin && (
          <label className="button ghost">
            Cambiar icono
            <input
              type="file"
              accept="image/*"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (!file) return;
                void fileToImage(file)
                  .then((serverLogo) => onChangeIdentity({ serverLogo }))
                  .catch(() => undefined);
              }}
            />
          </label>
        )}
      </div>

      {isAdmin && (
        <>
          {settings?.serverLogo ? (
            <button
              type="button"
              className="link-button"
              onClick={() => onChangeIdentity({ serverLogo: null })}
            >
              Quitar icono
            </button>
          ) : (
            <button type="button" className="link-button" onClick={() => setPalette((open) => !open)}>
              {palette ? 'Ocultar colores' : 'Elegir color'}
            </button>
          )}

          {palette && !settings?.serverLogo && (
            <div className="space-palette">
              <button
                type="button"
                className={`swatch-btn is-none${!settings?.serverColor ? ' is-checked' : ''}`}
                title="Sin color"
                onClick={() => {
                  onChangeIdentity({ serverColor: null });
                  setPalette(false);
                }}
              >
                <span className="swatch is-none" aria-hidden="true" />
              </button>
              {COLOR_OPTIONS.map((option) => (
                <button
                  key={option.hex}
                  type="button"
                  className={`swatch-btn${settings?.serverColor === option.hex ? ' is-checked' : ''}`}
                  title={option.label}
                  onClick={() => {
                    onChangeIdentity({ serverColor: option.hex });
                    setPalette(false);
                  }}
                >
                  <span className="swatch" style={{ background: option.hex }} aria-hidden="true" />
                </button>
              ))}
            </div>
          )}

          <label className="field">
            <span>Nombre del servidor</span>
            <input
              value={draftName}
              onChange={(event) => setDraftName(event.target.value)}
              onBlur={() => {
                const trimmed = draftName.trim();
                if (trimmed && trimmed !== name) onChangeIdentity({ serverName: trimmed });
                else setDraftName(name);
              }}
            />
          </label>
        </>
      )}

      <div className="settings-row">
        <div className="settings-row-text">
          <strong>Cuenta</strong>
          <span>{connection.email}</span>
        </div>
        <button type="button" className="button ghost" onClick={onDisconnect}>
          Desconectar
        </button>
      </div>

      <div className="settings-row">
        <div className="settings-row-text">
          <strong>Sincronización</strong>
          <span>Automática · actualizado {updated}</span>
        </div>
      </div>

      {problem && (
        <div className="settings-row is-warning">
          <div className="settings-row-text">
            <strong>{problem.label}</strong>
            <span>
              El servidor no acepta {problem.count === 1 ? 'esa fila' : 'esas filas'} y se
              reintenta sola. {problem.message ? `Detalle: ${problem.message}` : ''}
            </span>
          </div>
        </div>
      )}

      <div className="settings-row">
        <div className="settings-row-text">
          <strong>Volver a bajar del servidor</strong>
          <span>Vacía la copia de este navegador y la descarga otra vez. El servidor no se toca.</span>
        </div>
        <button type="button" className="button ghost" onClick={onResetCache}>
          Resincronizar
        </button>
      </div>

      {localWorkspaces > 0 && (
        <>
          <h3 className="settings-sub">Mesas locales</h3>
          <div className="settings-row">
            <div className="settings-row-text">
              <strong>{localWorkspaces} mesa(s) solo en este navegador</strong>
              <span>No están en el servidor, así que no se ven en otros navegadores.</span>
            </div>
            <button type="button" className="button is-danger" onClick={onRemoveLocalWorkspaces}>
              Eliminarlas
            </button>
          </div>
        </>
      )}

      {isAdmin && (
        <>
          <h3 className="settings-sub">Administración</h3>

          <div className="settings-row">
            <div className="settings-row-text">
              <strong>Dejar que cualquiera cree una cuenta</strong>
              <span>
                Si está apagado (recomendado), solo entra quien tenga una invitación. Ahora mismo:{' '}
                {settings?.registrationOpen ? 'cualquiera' : 'solo con invitación'}.
              </span>
            </div>
            <button
              type="button"
              className={`toggle${settings?.registrationOpen ? ' is-on' : ''}`}
              role="switch"
              aria-checked={settings?.registrationOpen === true}
              onClick={() => onToggleRegistration(!settings?.registrationOpen)}
            >
              <span />
            </button>
          </div>

          <div className="settings-row">
            <div className="settings-row-text">
              <strong>Invitar al servidor</strong>
              <span>
                Se genera un enlace para enviar y la persona crea su cuenta. Es solo para entrar al
                servidor: tendrá su propia mesa y no verá las tuyas.
              </span>
            </div>
            <button type="button" className="button" onClick={onCreateInvite}>
              Crear invitación
            </button>
          </div>

          {invites.length > 0 && (
            <ul className="invite-list">
              {invites.map((invite, index) => {
                const expired = invite.expiresAt <= now;

                return (
                <li
                  key={invite.code ?? invite.expiresAt}
                  className={`invite-row${expired ? ' is-expired' : ''}`}
                >
                  <div className="invite-text">
                    <strong>Invitación {String(index + 1).padStart(2, '0')}</strong>
                    <span>
                      {invite.email ? `${invite.email} · ` : ''}
                      {expired
                        ? 'Caducada'
                        : `Caduca el ${new Date(invite.expiresAt).toLocaleDateString('es', {
                            day: 'numeric',
                            month: 'short',
                          })}`}
                    </span>
                  </div>

                  <button
                    type="button"
                    className="button ghost invite-copy"
                    disabled={expired}
                    onClick={() => onCopyInvite(invite.link)}
                  >
                    Copiar enlace
                  </button>

                  {invite.code && (
                    <button
                      type="button"
                      className="ghost-icon danger"
                      title="Revocar invitación"
                      onClick={() => onRevokeInvite(invite.code!)}
                    >
                      ✕
                    </button>
                  )}
                </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </>
  );
}
