interface Props {
  onConnect: () => void;
  onReset: () => void;
  busy: boolean;
  error: string | null;
}

/**
 * Pantalla de arranque cuando no hay servidor conectado.
 *
 * Tabbitat no funciona suelto a propósito: los datos viven en tu servidor para
 * que todos los navegadores vean lo mismo.
 */
export function Onboarding({ onConnect, onReset, busy, error }: Props) {
  return (
    <div className="onboarding">
      <div className="onboarding-card">
        <div className="brand is-centered">
          <span className="brand-mark is-big" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <span className="brand-name">Tabbitat</span>
        </div>

        <h1>Conecta tu servidor</h1>
        <p className="onboarding-text">
          Tus pestañas viven en tu servidor, no en un solo navegador. Así Chrome, Edge y Firefox ven
          exactamente lo mismo, y puedes compartir una mesa con quien tú decidas.
        </p>

        <button type="button" className="button is-wide" onClick={onConnect} disabled={busy}>
          {busy ? 'Conectando…' : 'Iniciar sesión'}
        </button>

        {error && <p className="form-error">{error}</p>}

        <ol className="onboarding-steps">
          <li>Dirección del servidor, por ejemplo <code>https://tu-servidor.com</code></li>
          <li>Tu correo y contraseña</li>
          <li>Si es la primera cuenta de ese servidor, quedas como administrador</li>
        </ol>

        <p className="onboarding-foot">
          ¿No tienes servidor? Se instala con Docker en dos comandos.
          <a
            className="onboarding-link"
            href="https://github.com/christianhimmer/tabbitat"
            target="_blank"
            rel="noreferrer"
          >
            Toda la documentación está en el repositorio
          </a>
        </p>

        <button type="button" className="link-button is-centered" onClick={onReset}>
          Borrar todos los datos locales y empezar de cero
        </button>
      </div>
    </div>
  );
}
