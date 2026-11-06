import { useState } from 'react';
import { browser } from 'wxt/browser';
import type { Label, Space } from '@/db/types';
import type { ThemeMode } from '@/db/uiState';
import { COLOR_OPTIONS } from '@/lib/tabColors';
import { colorFor } from './Favicon';

export type SettingsSection =
  | 'profile'
  | 'preferences'
  | 'tags'
  | 'workspace'
  | 'members'
  | 'shortcuts'
  | 'about';

interface Props {
  section: SettingsSection;
  onSection: (section: SettingsSection) => void;
  onClose: () => void;

  profile: { name: string; avatarColor: string | null };
  onProfile: (changes: { name?: string; avatarColor?: string | null }) => void;

  theme: ThemeMode;
  openInBackground: boolean;
  onTheme: (theme: ThemeMode) => void;
  onOpenInBackground: (value: boolean) => void;

  labels: Label[];
  onCreateLabel: (name: string) => void;
  onRenameLabel: (id: string, name: string) => void;
  onColorLabel: (id: string, color: string | null) => void;
  onDeleteLabel: (id: string) => void;
  labelUsage: Record<string, number>;

  space: Space | null;
  onSpace: (changes: { name?: string; color?: string | null }) => void;
  onDeleteSpace: () => void;

  onExport: () => void;
  onImport: (file: File) => void;
}

const NAV: Array<{ group: string; items: Array<{ id: SettingsSection; label: string }> }> = [
  {
    group: 'Cuenta',
    items: [
      { id: 'profile', label: 'Perfil' },
      { id: 'preferences', label: 'Preferencias' },
      { id: 'tags', label: 'Etiquetas' },
    ],
  },
  {
    group: 'Mesa de trabajo',
    items: [
      { id: 'workspace', label: 'Preferencias' },
      { id: 'members', label: 'Miembros' },
    ],
  },
  {
    group: 'Acerca de',
    items: [
      { id: 'shortcuts', label: 'Atajos' },
      { id: 'about', label: 'Acerca de Tabbitat' },
    ],
  },
];

/** Ventana de ajustes con navegación lateral. */
export function SettingsModal(props: Props) {
  const { section, onSection, onClose } = props;

  return (
    <div
      className="modal-overlay"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="settings" role="dialog" aria-modal="true" aria-label="Ajustes">
        <nav className="settings-nav">
          {NAV.map((group) => (
            <div key={group.group} className="settings-group">
              <span className="settings-group-title">{group.group}</span>
              {group.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`settings-link${section === item.id ? ' is-active' : ''}`}
                  onClick={() => onSection(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          ))}
        </nav>

        <section className="settings-body">
          <header className="settings-head">
            <h2>{TITLES[section]}</h2>
            <button type="button" className="ghost-icon" title="Cerrar" onClick={onClose}>
              ✕
            </button>
          </header>

          <div className="settings-content">
            {section === 'profile' && <ProfileSection {...props} />}
            {section === 'preferences' && <PreferencesSection {...props} />}
            {section === 'tags' && <TagsSection {...props} />}
            {section === 'workspace' && <WorkspaceSection {...props} />}
            {section === 'members' && <MembersSection {...props} />}
            {section === 'shortcuts' && <ShortcutsSection />}
            {section === 'about' && <AboutSection />}
          </div>
        </section>
      </div>
    </div>
  );
}

const TITLES: Record<SettingsSection, string> = {
  profile: 'Perfil',
  preferences: 'Preferencias',
  tags: 'Etiquetas',
  workspace: 'Mesa de trabajo',
  members: 'Miembros',
  shortcuts: 'Atajos',
  about: 'Acerca de Tabbitat',
};

function ProfileSection({ profile, onProfile }: Props) {
  return (
    <>
      <div className="profile-row">
        <span
          className="avatar is-big"
          style={{ background: profile.avatarColor ?? colorFor(profile.name) }}
          aria-hidden="true"
        >
          {profile.name.trim().charAt(0).toUpperCase() || '?'}
        </span>
        <div className="profile-text">
          <strong>{profile.name || 'Sin nombre'}</strong>
          <span>Sin cuenta: tus datos viven solo en este navegador.</span>
        </div>
      </div>

      <label className="field">
        <span>Nombre</span>
        <input
          value={profile.name}
          placeholder="Tu nombre"
          onChange={(event) => onProfile({ name: event.target.value })}
        />
      </label>

      <div className="field">
        <span>Color del avatar</span>
        <div className="swatch-row">
          <button
            type="button"
            className={`swatch-btn is-none${profile.avatarColor === null ? ' is-checked' : ''}`}
            title="Automático"
            onClick={() => onProfile({ avatarColor: null })}
          />
          {COLOR_OPTIONS.map((option) => (
            <button
              key={option.name}
              type="button"
              className={`swatch-btn${profile.avatarColor === option.hex ? ' is-checked' : ''}`}
              title={option.label}
              style={{ background: option.hex }}
              onClick={() => onProfile({ avatarColor: option.hex })}
            />
          ))}
        </div>
      </div>

      <p className="settings-note">
        Foto, correo y contraseña llegan cuando exista el servidor propio: ahí la cuenta sirve para
        sincronizar entre navegadores y compartir espacios con tu familia.
      </p>
    </>
  );
}

function PreferencesSection({ theme, openInBackground, onTheme, onOpenInBackground }: Props) {
  return (
    <>
      <h3 className="settings-sub">Apariencia</h3>
      <div className="settings-row">
        <div className="settings-row-text">
          <strong>Tema</strong>
          <span>Automático sigue al navegador.</span>
        </div>
        <div className="segmented">
          {(
            [
              ['auto', 'Automático'],
              ['light', 'Claro'],
              ['dark', 'Oscuro'],
            ] as Array<[ThemeMode, string]>
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={theme === value ? 'is-active' : ''}
              onClick={() => onTheme(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <h3 className="settings-sub">Pestañas</h3>
      <div className="settings-row">
        <div className="settings-row-text">
          <strong>Abrir en segundo plano</strong>
          <span>Abre las pestañas guardadas sin cambiar de pestaña.</span>
        </div>
        <button
          type="button"
          className={`toggle${openInBackground ? ' is-on' : ''}`}
          role="switch"
          aria-checked={openInBackground}
          onClick={() => onOpenInBackground(!openInBackground)}
        >
          <span />
        </button>
      </div>
    </>
  );
}

function TagsSection({ labels, labelUsage, onCreateLabel, onRenameLabel, onColorLabel, onDeleteLabel }: Props) {
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [colorsFor, setColorsFor] = useState<string | null>(null);

  const submit = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    onCreateLabel(trimmed);
    setName('');
  };

  return (
    <>
      <div className="tags-head">
        <input
          value={name}
          placeholder="Nombre de la etiqueta"
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') submit();
          }}
        />
        <button type="button" className="button" onClick={submit} disabled={!name.trim()}>
          Crear etiqueta
        </button>
      </div>

      {labels.length === 0 ? (
        <p className="settings-note">
          Todavía no hay etiquetas. Se crean aquí o desde el editor de una pestaña (lápiz).
        </p>
      ) : (
        <ul className="tag-list">
          {labels.map((label) => (
            <li key={label.id} className="tag-row">
              <span className="tag-dot" style={{ background: label.color ?? colorFor(label.name) }} />

              {editing === label.id ? (
                <input
                  autoFocus
                  className="tag-rename"
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  onBlur={() => {
                    const trimmed = draft.trim();
                    if (trimmed) onRenameLabel(label.id, trimmed);
                    setEditing(null);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') event.currentTarget.blur();
                    if (event.key === 'Escape') setEditing(null);
                  }}
                />
              ) : (
                <button
                  type="button"
                  className="tag-name"
                  title="Renombrar"
                  onClick={() => {
                    setEditing(label.id);
                    setDraft(label.name);
                  }}
                >
                  {label.name}
                </button>
              )}

              <span className="tag-usage">
                {labelUsage[label.id] ? `${labelUsage[label.id]} pestañas` : 'Sin usar'}
              </span>

              <button
                type="button"
                className="ghost-icon"
                title="Color"
                onClick={() => setColorsFor(colorsFor === label.id ? null : label.id)}
              >
                ◐
              </button>
              <button
                type="button"
                className="ghost-icon danger"
                title="Borrar etiqueta"
                onClick={() => onDeleteLabel(label.id)}
              >
                ✕
              </button>

              {colorsFor === label.id && (
                <div className="tag-colors">
                  <button
                    type="button"
                    className={`swatch-btn is-none${label.color === null ? ' is-checked' : ''}`}
                    onClick={() => {
                      onColorLabel(label.id, null);
                      setColorsFor(null);
                    }}
                  />
                  {COLOR_OPTIONS.map((option) => (
                    <button
                      key={option.name}
                      type="button"
                      className={`swatch-btn${label.color === option.hex ? ' is-checked' : ''}`}
                      style={{ background: option.hex }}
                      title={option.label}
                      onClick={() => {
                        onColorLabel(label.id, option.hex);
                        setColorsFor(null);
                      }}
                    />
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function WorkspaceSection({ space, onSpace, onDeleteSpace, onExport, onImport }: Props) {
  const [name, setName] = useState(space?.name ?? '');

  return (
    <>
      <div className="profile-row">
        <span
          className="workspace-chip is-big"
          style={{ background: space?.color ?? colorFor(space?.name ?? 'Tabbitat') }}
          aria-hidden="true"
        />
        <div className="profile-text">
          <strong>{space?.name ?? 'Sin espacio'}</strong>
          <span>Solo en este navegador hasta que exista el servidor.</span>
        </div>
      </div>

      <label className="field">
        <span>Nombre de la mesa de trabajo</span>
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          onBlur={() => {
            const trimmed = name.trim();
            if (trimmed && trimmed !== space?.name) onSpace({ name: trimmed });
          }}
        />
      </label>

      <div className="field">
        <span>Color</span>
        <div className="swatch-row">
          <button
            type="button"
            className={`swatch-btn is-none${(space?.color ?? null) === null ? ' is-checked' : ''}`}
            title="Automático"
            onClick={() => onSpace({ color: null })}
          />
          {COLOR_OPTIONS.map((option) => (
            <button
              key={option.name}
              type="button"
              className={`swatch-btn${space?.color === option.hex ? ' is-checked' : ''}`}
              title={option.label}
              style={{ background: option.hex }}
              onClick={() => onSpace({ color: option.hex })}
            />
          ))}
        </div>
      </div>

      <h3 className="settings-sub">Datos</h3>
      <div className="settings-row">
        <div className="settings-row-text">
          <strong>Importar</strong>
          <span>Respaldo de Tabbitat o export de Toby (.json).</span>
        </div>
        <label className="button ghost">
          Elegir archivo
          <input
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) onImport(file);
            }}
          />
        </label>
      </div>

      <div className="settings-row">
        <div className="settings-row-text">
          <strong>Exportar</strong>
          <span>Descarga todo en un JSON abierto.</span>
        </div>
        <button type="button" className="button ghost" onClick={onExport}>
          Exportar
        </button>
      </div>

      <h3 className="settings-sub">Eliminar</h3>
      <div className="settings-row">
        <div className="settings-row-text">
          <strong>Eliminar esta mesa de trabajo</strong>
          <span>Borra sus colecciones y pestañas. No se puede deshacer.</span>
        </div>
        <button type="button" className="button is-danger" onClick={onDeleteSpace}>
          Eliminar
        </button>
      </div>
    </>
  );
}

function MembersSection({ space }: Props) {
  return (
    <>
      <p className="settings-note">
        Compartir una mesa de trabajo necesita el servidor propio: es lo que permite invitar a tu
        esposa, a tu hijo o a un equipo y que todos vean los mismos cambios.
      </p>

      <ul className="tag-list">
        <li className="tag-row">
          <span className="avatar" style={{ background: colorFor('Tú') }} aria-hidden="true">
            T
          </span>
          <span className="tag-name">Tú</span>
          <span className="tag-usage">Propietario</span>
        </li>
      </ul>

      <div className="settings-row">
        <div className="settings-row-text">
          <strong>Invitar miembros</strong>
          <span>Se activa cuando exista el servidor (fase 3).</span>
        </div>
        <button type="button" className="button ghost" disabled>
          Invitar
        </button>
      </div>

      <p className="settings-note">
        Mesa actual: <strong>{space?.name ?? '—'}</strong>
      </p>
    </>
  );
}

const SHORTCUTS: Array<[string, string]> = [
  ['Buscar', '/'],
  ['Cerrar ventanas', 'Esc'],
  ['Guardar en el editor', 'Ctrl + Enter'],
  ['Espacio siguiente', 'Alt + ]'],
  ['Espacio anterior', 'Alt + ['],
];

function ShortcutsSection() {
  return (
    <ul className="shortcut-list">
      {SHORTCUTS.map(([label, keys]) => (
        <li key={label}>
          <span>{label}</span>
          <kbd>{keys}</kbd>
        </li>
      ))}
    </ul>
  );
}

function AboutSection() {
  const version = browser.runtime.getManifest().version;

  return (
    <>
      <div className="about-hero">
        <span className="brand-mark is-big" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <div>
          <strong>Tabbitat</strong>
          <span>El hábitat de tus pestañas · v{version}</span>
        </div>
      </div>

      <p className="settings-note">
        Gestor de pestañas local-first: sin cuenta, sin límite y sin telemetría. Tus datos viven en
        tu navegador y se exportan en JSON abierto cuando quieras.
      </p>

      <ul className="shortcut-list">
        <li>
          <span>Licencia</span>
          <kbd>MIT</kbd>
        </li>
        <li>
          <span>Código</span>
          <kbd>github.com/christianhimmer/tabbitat</kbd>
        </li>
        <li>
          <span>Reimplementación</span>
          <kbd>clean-room, sin código de terceros</kbd>
        </li>
      </ul>
    </>
  );
}
