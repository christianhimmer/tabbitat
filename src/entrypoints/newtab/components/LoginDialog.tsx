import { useState } from 'react';

export interface ConnectInput {
  serverUrl: string;
  email: string;
  password: string;
  invite?: string;
  register: boolean;
}

interface Props {
  initialUrl?: string;
  onClose: () => void;
  onConnect: (input: ConnectInput) => Promise<void>;
}

/** Conexión a un servidor: iniciar sesión o crear cuenta. */
export function LoginDialog({ initialUrl = '', onClose, onConnect }: Props) {
  const [register, setRegister] = useState(false);
  const [serverUrl, setServerUrl] = useState(initialUrl);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [invite, setInvite] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);

    try {
      await onConnect({
        serverUrl,
        email,
        password,
        invite: invite.trim() || undefined,
        register,
      });
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'No se pudo conectar');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="modal-overlay"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal" role="dialog" aria-modal="true" aria-label="Conectar con el servidor">
        <header className="modal-head">
          <div className="modal-heading">
            <h2>{register ? 'Crear cuenta' : 'Iniciar sesión'}</h2>
            <span>Tu servidor de Tabbitat, con tus datos.</span>
          </div>
          <button type="button" className="ghost-icon" title="Cerrar" onClick={onClose}>
            ✕
          </button>
        </header>

        <form onSubmit={submit}>
          <div className="modal-body">
            <label className="field">
              <span>Servidor</span>
              <input
                autoFocus
                value={serverUrl}
                placeholder="https://rojelio.tailb4c596.ts.net"
                onChange={(event) => setServerUrl(event.target.value)}
                autoComplete="url"
              />
            </label>

            <label className="field">
              <span>Correo</span>
              <input
                type="email"
                value={email}
                placeholder="tu@correo.com"
                onChange={(event) => setEmail(event.target.value)}
                autoComplete="username"
              />
            </label>

            <label className="field">
              <span>Contraseña</span>
              <input
                type="password"
                value={password}
                placeholder={register ? 'Mínimo 8 caracteres' : ''}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete={register ? 'new-password' : 'current-password'}
              />
            </label>

            {register && (
              <label className="field">
                <span>Código de invitación (si te lo pidieron)</span>
                <input
                  value={invite}
                  placeholder="Opcional"
                  onChange={(event) => setInvite(event.target.value)}
                />
              </label>
            )}

            {error && <p className="form-error">{error}</p>}

            <p className="field-hint">
              La primera cuenta de un servidor nuevo queda como administradora. Después, el registro
              solo funciona con invitación.
            </p>
          </div>

          <footer className="modal-foot">
            <button
              type="button"
              className="link-button"
              onClick={() => {
                setRegister((value) => !value);
                setError(null);
              }}
            >
              {register ? 'Ya tengo cuenta' : 'Crear cuenta nueva'}
            </button>
            <button type="submit" className="button" disabled={busy || !serverUrl || !email || !password}>
              {busy ? 'Conectando…' : register ? 'Crear cuenta' : 'Entrar'}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}
