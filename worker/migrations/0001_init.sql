-- Esquema de Tabbitat sync (D1). Equivale al esquema final del servidor Node.
create table if not exists users (
  id                  text primary key,
  email               text not null unique,
  password_hash       text not null,
  name                text not null,
  created_at          integer not null,
  is_admin            integer not null default 0,
  avatar_color        text,
  avatar_image        text,
  profile_updated_at  integer not null default 0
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

create table if not exists memberships (
  workspace_id text not null references workspaces(id) on delete cascade,
  user_id      text not null references users(id) on delete cascade,
  role         text not null check (role in ('owner','admin','member')),
  restricted   integer not null default 0,
  created_at   integer not null,
  primary key (workspace_id, user_id)
);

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
  role         text not null check (role in ('admin','member')),
  created_by   text not null references users(id),
  created_at   integer not null,
  expires_at   integer not null,
  accepted_by  text references users(id),
  accepted_at  integer
);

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
  id           text primary key,
  space_id     text not null references spaces(id) on delete cascade,
  list_id      text not null references lists(id) on delete cascade,
  url          text not null,
  title        text not null,
  custom_title text,
  favicon_url  text,
  note         text,
  label_ids    text not null default '[]',
  position     integer not null default 0,
  created_at   integer not null,
  updated_at   integer not null,
  rev          text not null,
  deleted_at   integer,
  server_seq   integer not null default 0
);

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
  name         text not null,
  color        text,
  position     integer not null default 0,
  created_at   integer not null,
  updated_at   integer not null,
  rev          text not null,
  deleted_at   integer,
  server_seq   integer not null default 0
);

create index if not exists idx_memberships_user on memberships(user_id);
create index if not exists idx_spaces_workspace on spaces(workspace_id);
create index if not exists idx_lists_space on lists(space_id);
create index if not exists idx_cards_space on cards(space_id);
create index if not exists idx_cards_list on cards(list_id);
create index if not exists idx_notes_space on notes(space_id);
create index if not exists idx_notes_list on notes(list_id);
create index if not exists idx_labels_workspace on labels(workspace_id);
create index if not exists idx_spaces_seq on spaces(server_seq);
create index if not exists idx_lists_seq on lists(server_seq);
create index if not exists idx_cards_seq on cards(server_seq);
create index if not exists idx_notes_seq on notes(server_seq);
create index if not exists idx_labels_seq on labels(server_seq);

insert or ignore into settings (key, value) values ('__seq', '0');
