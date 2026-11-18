import { useState } from 'react';
import type { Connection } from '@/sync/connections';
import type { Member, MemberRole } from '@/sync/client';
import { colorFor } from './Favicon';

interface SpaceOption {
  id: string;
  name: string;
  color: string | null;
}

interface Props {
  connection: Connection | null;
  workspaceName: string;
  members: Member[];
  meId: string | null;
  spaces: SpaceOption[];
  loading: boolean;
  busy: boolean;
  onInvite: () => void;
  onRole: (userId: string, role: MemberRole) => void;
  onRemove: (userId: string) => void;
  onSpaces: (userId: string, spaces: { restricted: boolean; spaceIds: string[] }) => void;
}

const ROLE_LABEL: Record<MemberRole, string> = {
  owner: 'Dueño',
  admin: 'Admin',
  member: 'Miembro',
};

/**
 * Gente de la mesa de trabajo, con el mismo modelo que Toby (ADR-059):
 * el dueño manda, los admins ayudan y los miembros usan la mesa.
 */
export function MembersSection({
  connection,
  workspaceName,
  members,
  meId,
  spaces,
  loading,
  busy,
  onInvite,
  onRole,
  onRemove,
  onSpaces,
}: Props) {
  const [openSpaces, setOpenSpaces] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);

  const myRole = members.find((member) => member.id === meId)?.role ?? 'member';
  const canManage = myRole === 'owner' || myRole === 'admin';

  if (!connection) {
    return (
      <p className="settings-note">
        Los miembros necesitan servidor: sin él no hay a quién invitar. Conecta tu servidor en
        <strong> Ajustes → Servidor</strong>.
      </p>
    );
  }

  return (
    <>
      <div className="members-head">
        <h3 className="settings-sub">Miembros</h3>
        <span className="members-count">{members.length}</span>
      </div>

      {canManage && (
        <button type="button" className="members-invite" onClick={onInvite} disabled={busy}>
          <span className="members-plus" aria-hidden="true">
            +
          </span>
          Invitar miembros
        </button>
      )}

      {loading && members.length === 0 && <p className="settings-note">Cargando miembros…</p>}

      <ul className="member-list">
        {members.map((member) => {
          const isOwner = member.role === 'owner';
          const isMe = member.id === meId;
          const grants =
            isOwner || !member.restricted
              ? 'Todos los espacios'
              : member.spaceIds.length === 0
                ? 'Sin espacios'
                : `${member.spaceIds.length} de ${spaces.length} espacios`;

          return (
            <li key={member.id} className="member-row">
              <span
                className="avatar"
                style={{ background: member.avatarColor ?? colorFor(member.name || member.email) }}
                aria-hidden="true"
              >
                {(member.name || member.email).trim().charAt(0).toUpperCase()}
              </span>

              <div className="member-text">
                <strong>
                  {member.name}
                  {isMe && <span className="member-you"> (tú)</span>}
                </strong>
                <span>{member.email}</span>

                {!isOwner && (
                  <button
                    type="button"
                    className="member-spaces"
                    onClick={() => setOpenSpaces(openSpaces === member.id ? null : member.id)}
                  >
                    {grants}
                  </button>
                )}
              </div>

              {isOwner || !canManage ? (
                <span className="member-role">{ROLE_LABEL[member.role]}</span>
              ) : (
                <div className="member-actions">
                  <select
                    className="member-role-select"
                    value={member.role}
                    onChange={(event) => onRole(member.id, event.target.value as MemberRole)}
                  >
                    <option value="admin">Admin</option>
                    <option value="member">Miembro</option>
                  </select>

                  <button
                    type="button"
                    className="ghost-icon danger"
                    title={isMe ? 'Salir de la mesa' : 'Quitar de la mesa'}
                    onClick={() => setConfirmRemove(member.id)}
                  >
                    ✕
                  </button>
                </div>
              )}

              {openSpaces === member.id && (
                <div className="member-spaces-pop">
                  <button
                    type="button"
                    className={`member-space-row${member.restricted ? '' : ' is-on'}`}
                    onClick={() => onSpaces(member.id, { restricted: false, spaceIds: [] })}
                  >
                    Todos los espacios
                    {!member.restricted && <span aria-hidden="true">✓</span>}
                  </button>

                  {spaces.map((space) => {
                    const checked = member.restricted && member.spaceIds.includes(space.id);

                    return (
                      <button
                        key={space.id}
                        type="button"
                        className={`member-space-row${checked ? ' is-on' : ''}`}
                        onClick={() =>
                          onSpaces(member.id, {
                            restricted: true,
                            spaceIds: checked
                              ? member.spaceIds.filter((id) => id !== space.id)
                              : [...member.spaceIds.filter((id) => id !== space.id), space.id],
                          })
                        }
                      >
                        <span
                          className="member-space-dot"
                          style={{ background: space.color ?? colorFor(space.name) }}
                          aria-hidden="true"
                        />
                        {space.name}
                        {checked && <span aria-hidden="true">✓</span>}
                      </button>
                    );
                  })}
                </div>
              )}

              {confirmRemove === member.id && (
                <div className="member-confirm">
                  <span>
                    {isMe
                      ? '¿Salir de esta mesa? Dejarás de ver sus colecciones.'
                      : `¿Quitar a ${member.name} de la mesa «${workspaceName}»?`}
                  </span>
                  <button type="button" className="button ghost" onClick={() => setConfirmRemove(null)}>
                    Cancelar
                  </button>
                  <button
                    type="button"
                    className="button is-danger"
                    onClick={() => {
                      setConfirmRemove(null);
                      onRemove(member.id);
                    }}
                  >
                    {isMe ? 'Salir' : 'Quitar'}
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <p className="settings-note">
        <strong>Dueño</strong>: manda en la mesa y no puede salir de ella. <strong>Admin</strong>:
        invita, quita gente y reparte espacios. <strong>Miembro</strong>: usa la mesa y puede crear
        colecciones. Las etiquetas son privadas de cada persona.
      </p>
    </>
  );
}
