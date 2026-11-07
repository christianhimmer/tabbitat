import { useEffect, useState } from 'react';
import type { Connection } from '@/sync/connections';
import type { Invite, ServerSettings } from '@/sync/client';

interface WorkspaceOption {
  id: string;
  name: string;
}

interface Props {
  connection: Connection | null;
  workspaces: WorkspaceOption[];
  settings: ServerSettings | null;
  invites: Invite[];
  syncing: boolean;
  onConnect: () => void;
  onSync: () => void;
  onDisconnect: () => void;
  onToggleRegistration: (open: boolean) => void;
  onLoadInvites: (workspaceId: string) => void;
  onCreateInvite: (workspaceId: string, role: 'editor' | 'viewer') => void;
  onRevokeInvite: (code: string) => void;
  onReset: () => void;
}

/** Ajustes → Servidor: conexión, estado y (si eres admin) invitaciones. */
export function ServerSection({
  connection,
  workspaces,
  settings,
  invites,
  syncing,
  onConnect,
  onSync,
  onDisconnect,
  onToggleRegistration,
  onLoadInvites,
  onCreateInvite,
  onRevokeInvite,
  onReset,
}: Props) {
  const [workspaceId, setWorkspaceId] = useState('');

  useEffect(() => {
    if (!workspaceId && workspaces[0]) {
      setWorkspaceId(workspaces[0].id);
    }
  }, [workspaces, workspaceId]);

  useEffect(() => {
    if (settings?.isAdmin && workspaceId) onLoadInvites(workspaceId);
  }, [settings?.isAdmin, workspaceId, onLoadInvites]);

  if (!connection) {
    return (
      <>
        <p className="settings-note">
          Tabbitat funciona sin cuenta. Si quieres que tus pestañas estén en varios navegadores o
          compartir una mesa con alguien, conecta tu propio servidor.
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

        <h3 className="settings-sub">Datos de Tabbitat en este navegador</h3>
        <div className="settings-row">
          <div className="settings-row-text">
            <strong>Restablecer Tabbitat</strong>
            <span>
              Borra las mesas, colecciones, pestañas guardadas y etiquetas de Tabbitat. No toca los
              marcadores ni las pestañas abiertas de tu navegador.
            </span>
          </div>
          <button type="button" className="button is-danger" onClick={onReset}>
            Restablecer
          </button>
        </div>
      </>
    );
  }

  const updated = connection.lastSyncAt
    ? new Date(connection.lastSyncAt).toLocaleString('es', { dateStyle: 'short', timeStyle: 'short' })
    : 'nunca';

  return (
    <>
      <div className="profile-row">
        <span className="workspace-chip is-big" style={{ background: 'var(--accent)' }} aria-hidden="true" />
        <div className="profile-text">
          <strong>{connection.serverName}</strong>
          <span>{connection.serverUrl}</span>
        </div>
      </div>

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
          <span>Última: {updated} · cursor {connection.cursor}</span>
        </div>
        <button type="button" className="button" onClick={onSync} disabled={syncing}>
          {syncing ? 'Sincronizando…' : 'Sincronizar ahora'}
        </button>
      </div>

      <h3 className="settings-sub">Datos de Tabbitat en este navegador</h3>
      <div className="settings-row">
        <div className="settings-row-text">
          <strong>Restablecer Tabbitat</strong>
          <span>
            Borra los datos de Tabbitat en este navegador y la conexión con el servidor. El servidor
            no se toca.
          </span>
        </div>
        <button type="button" className="button is-danger" onClick={onReset}>
          Restablecer
        </button>
      </div>

      {settings?.isAdmin && (
        <>
          <h3 className="settings-sub">Administración</h3>

          <div className="settings-row">
            <div className="settings-row-text">
              <strong>Permitir registro libre</strong>
              <span>
                Si lo apagas, solo podrán entrar con una invitación. Ahora mismo:{' '}
                {settings.registrationOpen ? 'abierto' : 'cerrado'}.
              </span>
            </div>
            <button
              type="button"
              className={`toggle${settings.registrationOpen ? ' is-on' : ''}`}
              role="switch"
              aria-checked={settings.registrationOpen}
              onClick={() => onToggleRegistration(!settings.registrationOpen)}
            >
              <span />
            </button>
          </div>

          <div className="settings-row">
            <div className="settings-row-text">
              <strong>Invitar a alguien</strong>
              <span>Se genera un enlace para que lo mandes por donde quieras.</span>
            </div>
            <div className="invite-actions">
              {workspaces.length > 1 && (
                <select value={workspaceId} onChange={(event) => setWorkspaceId(event.target.value)}>
                  {workspaces.map((workspace) => (
                    <option key={workspace.id} value={workspace.id}>
                      {workspace.name}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                className="button ghost"
                disabled={!workspaceId}
                onClick={() => onCreateInvite(workspaceId, 'editor')}
              >
                Crear invitación
              </button>
            </div>
          </div>

          {invites.length > 0 && (
            <ul className="tag-list">
              {invites.map((invite) => (
                <li key={invite.code ?? invite.expiresAt} className="tag-row">
                  <span className="tag-name">{invite.email ?? 'Sin correo'}</span>
                  <span className="tag-usage">{invite.role === 'viewer' ? 'solo lectura' : 'editor'}</span>
                  {invite.link && (
                    <button
                      type="button"
                      className="button ghost"
                      onClick={() => void navigator.clipboard.writeText(invite.link!)}
                    >
                      Copiar enlace
                    </button>
                  )}
                  {invite.code && (
                    <button
                      type="button"
                      className="ghost-icon danger"
                      title="Revocar"
                      onClick={() => onRevokeInvite(invite.code!)}
                    >
                      ✕
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );
}
