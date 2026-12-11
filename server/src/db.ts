/**
 * Base de datos SQLite. Un solo archivo: el respaldo es copiarlo.
 *
 * Cada fila sincronizable lleva `server_seq`, un contador monotónico que el
 * cliente usa como cursor. `updated_at`/`rev` son del cliente y sirven para el
 * last-write-wins; `server_seq` es del servidor y sirve para "dame lo nuevo".
 */

import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { env } from './env.js';

mkdirSync(dirname(env.dbPath), { recursive: true });

export const db = new Database(env.dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
create table if not exists users (
  id            text primary key,
  email         text not null unique,
  password_hash text not null,
  name          text not null,
  created_at    integer not null,
  is_admin      integer not null default 0
);

create table if not exists settings (
  key   text primary key,
  value text not null
);

create table if not exists tokens (
  token_hash text primary key,
  user_id    text not null references users(id) on delete cascade,
  created_at integer not null,
  expires_at integer not null
);

create table if not exists workspaces (
  id         text primary key,
  name       text not null,
  color      text,
  logo       text,
  owner_id   text not null references users(id),
  position   integer not null default 0,
  created_at integer not null,
  updated_at integer not null,
  rev        text not null,
  deleted_at integer,
  server_seq integer not null default 0
);

/* Quién pertenece a una mesa y con qué papel (los mismos tres que Toby:
 * Dueño, Admin y Miembro). restricted = 0 significa "ve todos los espacios";
 * con 1, solo los que estén en space_members (ADR-059). */
create table if not exists memberships (
  workspace_id text not null references workspaces(id) on delete cascade,
  user_id      text not null references users(id) on delete cascade,
  role         text not null check (role in ('owner','admin','member')),
  restricted   integer not null default 0,
  created_at   integer not null,
  primary key (workspace_id, user_id)
);

/* Espacios a los que una persona tiene acceso dentro de una mesa. */
create table if not exists space_members (
  space_id text not null references spaces(id) on delete cascade,
  user_id  text not null references users(id) on delete cascade,
  primary key (space_id, user_id)
);

create table if not exists invites (
  code_hash    text primary key,
  code         text,
  workspace_id text not null references workspaces(id) on delete cascade,
  email        text,
  role         text not null check (role in ('editor','viewer')),
  created_by   text not null references users(id),
  created_at   integer not null,
  expires_at   integer not null,
  accepted_by  text references users(id),
  accepted_at  integer
);

/* Invitaciones para crear una cuenta en el servidor.
 *
 * No dan acceso a ninguna mesa: solo dejan registrarse. Quien entra tiene su
 * propia cuenta y su propia mesa, y el administrador del servidor sigue siendo
 * quien lo creó (ADR-056).
 */
create table if not exists server_invites (
  code_hash   text primary key,
  code        text,
  email       text,
  created_by  text not null references users(id) on delete cascade,
  created_at  integer not null,
  expires_at  integer not null,
  accepted_by text references users(id),
  accepted_at integer
);

create table if not exists spaces (
  id           text primary key,
  workspace_id text not null references workspaces(id) on delete cascade,
  name         text not null,
  kind         text not null,
  color        text,
  position     integer not null default 0,
  created_at   integer not null,
  updated_at   integer not null,
  rev          text not null,
  deleted_at   integer,
  server_seq   integer not null default 0
);

create table if not exists lists (
  id         text primary key,
  space_id   text not null references spaces(id) on delete cascade,
  kind       text not null,
  name       text not null,
  icon       text,
  color      text,
  position   integer not null default 0,
  created_at integer not null,
  updated_at integer not null,
  rev        text not null,
  deleted_at integer,
  server_seq integer not null default 0
);

create table if not exists cards (
  id            text primary key,
  space_id      text not null references spaces(id) on delete cascade,
  list_id       text not null references lists(id) on delete cascade,
  url           text not null,
  title         text not null,
  custom_title  text,
  favicon_url   text,
  note          text,
  label_ids     text not null default '[]',
  position      integer not null default 0,
  created_at    integer not null,
  updated_at    integer not null,
  rev           text not null,
  deleted_at    integer,
  server_seq    integer not null default 0
);

/* Las etiquetas son de la mesa, no del espacio: la misma etiqueta sirve en
 * cualquier espacio (ADR-060). */
/* Notas libres dentro de una colección: texto en Markdown, sin URL. */
create table if not exists notes (
  id         text primary key,
  space_id   text not null references spaces(id) on delete cascade,
  list_id    text not null references lists(id) on delete cascade,
  title      text not null default '',
  body       text not null default '',
  position   integer not null default 0,
  created_at integer not null,
  updated_at integer not null,
  rev        text not null,
  deleted_at integer,
  server_seq integer not null default 0
);

create table if not exists labels (
  id           text primary key,
  workspace_id text not null references workspaces(id) on delete cascade,
  owner_id     text not null references users(id) on delete cascade,
  name       text not null,
  color      text,
  position   integer not null default 0,
  created_at integer not null,
  updated_at integer not null,
  rev        text not null,
  deleted_at integer,
  server_seq integer not null default 0
);

create index if not exists idx_memberships_user on memberships(user_id);
create index if not exists idx_spaces_workspace on spaces(workspace_id);
create index if not exists idx_lists_space on lists(space_id);
create index if not exists idx_cards_space on cards(space_id);
create index if not exists idx_cards_list on cards(list_id);
create index if not exists idx_notes_space on notes(space_id);
create index if not exists idx_notes_list on notes(list_id);
/* El índice de etiquetas se crea después de las migraciones: la columna por la
   que indexa cambió de space_id a workspace_id y aquí todavía podría no
   existir la definitiva. */
create index if not exists idx_spaces_seq on spaces(server_seq);
create index if not exists idx_lists_seq on lists(server_seq);
create index if not exists idx_cards_seq on cards(server_seq);
create index if not exists idx_notes_seq on notes(server_seq);
create index if not exists idx_labels_seq on labels(server_seq);
`);

/** Añade una columna si la base viene de una versión anterior. */
function ensureColumn(table: string, column: string, definition: string): void {
  const columns = db.prepare(`pragma table_info(${table})`).all() as Array<{ name: string }>;
  if (columns.some((row) => row.name === column)) return;
  db.exec(`alter table ${table} add column ${column} ${definition}`);
}

/**
 * Cambia los papeles viejos (`editor` / `viewer`) por los de Toby
 * (`admin` / `member`). SQLite no deja tocar un CHECK: hay que rehacer la tabla.
 */
function migrateMembershipRoles(): void {
  const row = db
    .prepare("select sql from sqlite_master where type = 'table' and name = 'memberships'")
    .get() as { sql: string } | undefined;

  if (!row || !row.sql.includes("'editor'")) return;

  db.pragma('foreign_keys = OFF');
  db.transaction(() => {
    db.exec(`
      alter table memberships rename to memberships_old;
      create table memberships (
        workspace_id text not null references workspaces(id) on delete cascade,
        user_id      text not null references users(id) on delete cascade,
        role         text not null check (role in ('owner','admin','member')),
        restricted   integer not null default 0,
        created_at   integer not null,
        primary key (workspace_id, user_id)
      );
      insert into memberships (workspace_id, user_id, role, created_at)
        select workspace_id, user_id,
               case role when 'owner' then 'owner' when 'editor' then 'member' else 'member' end,
               created_at
          from memberships_old;
      drop table memberships_old;
    `);
  })();
  db.pragma('foreign_keys = ON');
}

migrateMembershipRoles();

/**
 * Lo mismo con las invitaciones a una mesa: sus papeles pasan a ser
 * `admin` / `member` (las viejas eran editor/lector).
 */
function migrateInviteRoles(): void {
  const row = db
    .prepare("select sql from sqlite_master where type = 'table' and name = 'invites'")
    .get() as { sql: string } | undefined;

  if (!row || !row.sql.includes("'viewer'")) return;

  db.pragma('foreign_keys = OFF');
  db.transaction(() => {
    db.exec(`
      alter table invites rename to invites_old;
      create table invites (
        code_hash    text primary key,
        code         text,
        workspace_id text not null references workspaces(id) on delete cascade,
        email        text,
        role         text not null check (role in ('admin','member')),
        created_by   text not null references users(id),
        created_at   integer not null,
        expires_at   integer not null,
        accepted_by  text references users(id),
        accepted_at  integer
      );
      insert into invites (code_hash, code, workspace_id, email, role, created_by, created_at, expires_at, accepted_by, accepted_at)
        select code_hash, code, workspace_id, email, 'member', created_by, created_at, expires_at, accepted_by, accepted_at
          from invites_old;
      drop table invites_old;
    `);
  })();
  db.pragma('foreign_keys = ON');
}

migrateInviteRoles();

/**
 * Las etiquetas pasan de pertenecer a un espacio a pertenecer a su mesa.
 * Se rehace la tabla y se rellena la mesa a partir del espacio (ADR-060).
 */
function migrateLabelScope(): void {
  const columns = db.prepare('pragma table_info(labels)').all() as Array<{ name: string }>;
  if (!columns.some((column) => column.name === 'space_id')) return;

  db.pragma('foreign_keys = OFF');
  db.transaction(() => {
    db.exec(`
      alter table labels rename to labels_old;
      create table labels (
        id           text primary key,
        workspace_id text not null references workspaces(id) on delete cascade,
        owner_id     text not null references users(id) on delete cascade,
        name         text not null,
        color        text,
        position     integer not null default 0,
        created_at   integer not null,
        updated_at   integer not null,
        rev          text not null,
        deleted_at   integer,
        server_seq   integer not null default 0
      );
      insert into labels (id, workspace_id, owner_id, name, color, position, created_at, updated_at, rev, deleted_at, server_seq)
        select l.id, s.workspace_id, l.owner_id, l.name, l.color, l.position,
               l.created_at, l.updated_at, l.rev, l.deleted_at, l.server_seq
          from labels_old l join spaces s on s.id = l.space_id;
      delete from labels_old; /* las que quedaran sin espacio no tienen mesa */
      drop table labels_old;
      create index if not exists idx_labels_workspace on labels(workspace_id);
      create index if not exists idx_labels_seq on labels(server_seq);
    `);
  })();
  db.pragma('foreign_keys = ON');
}

migrateLabelScope();

// Ya con la forma definitiva de la tabla (nueva o migrada).
db.exec('create index if not exists idx_labels_workspace on labels(workspace_id)');

ensureColumn('users', 'is_admin', 'integer not null default 0');
ensureColumn('invites', 'code', 'text');

// Perfil compartido: el nombre, el color y la foto viajan con la cuenta para
// que todos los navegadores vean lo mismo (ADR-049).
ensureColumn('users', 'avatar_color', 'text');
ensureColumn('users', 'avatar_image', 'text');
ensureColumn('users', 'profile_updated_at', 'integer not null default 0');

/** Ajustes del servidor que el administrador puede cambiar en caliente. */
export function getSetting(key: string, fallback: string): string {
  const row = db.prepare('select value from settings where key = ?').get(key) as
    | { value: string }
    | undefined;
  return row?.value ?? fallback;
}

export function setSetting(key: string, value: string): void {
  db.prepare(
    'insert into settings (key, value) values (?, ?) on conflict(key) do update set value = excluded.value',
  ).run(key, value);
}

/** Siguiente valor del cursor global. Se llama dentro de la transacción de escritura. */
export function nextSeq(): number {
  const row = db
    .prepare(
      `select max(server_seq) as seq from (
         select server_seq from workspaces
         union all select server_seq from spaces
         union all select server_seq from lists
         union all select server_seq from cards
         union all select server_seq from notes
         union all select server_seq from labels
       )`,
    )
    .get() as { seq: number | null };

  return (row.seq ?? 0) + 1;
}

export function currentSeq(): number {
  const row = db
    .prepare(
      `select max(server_seq) as seq from (
         select server_seq from workspaces
         union all select server_seq from spaces
         union all select server_seq from lists
         union all select server_seq from cards
         union all select server_seq from notes
         union all select server_seq from labels
       )`,
    )
    .get() as { seq: number | null };

  return row.seq ?? 0;
}
