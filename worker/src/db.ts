/** Consultas y ajustes sobre D1. Los ayudantes devuelven valores simples. */

export async function dbFirst<T>(
  db: D1Database,
  sql: string,
  ...params: unknown[]
): Promise<T | null> {
  const row = await db
    .prepare(sql)
    .bind(...params)
    .first<T>();
  return row ?? null;
}

export async function dbAll<T>(db: D1Database, sql: string, ...params: unknown[]): Promise<T[]> {
  const result = await db
    .prepare(sql)
    .bind(...params)
    .all<T>();
  return result.results ?? [];
}

export async function dbRun(db: D1Database, sql: string, ...params: unknown[]) {
  return db
    .prepare(sql)
    .bind(...params)
    .run();
}

export async function getSetting(db: D1Database, key: string, fallback: string): Promise<string> {
  const row = await dbFirst<{ value: string }>(db, 'select value from settings where key = ?', key);
  return row?.value ?? fallback;
}

export async function setSetting(db: D1Database, key: string, value: string): Promise<void> {
  await dbRun(
    db,
    'insert into settings (key, value) values (?, ?) on conflict(key) do update set value = excluded.value',
    key,
    value,
  );
}

/** Reserva `count` números de secuencia de una sola vez (atómico en D1). */
export async function nextSeqBlock(db: D1Database, count: number): Promise<number> {
  if (count <= 0) return 0;

  await dbRun(db, "insert or ignore into settings (key, value) values ('__seq', '0')");
  const row = await dbFirst<{ value: number }>(
    db,
    `update settings set value = cast(value as integer) + ?
      where key = '__seq' returning cast(value as integer) as value`,
    count,
  );
  const total = Number(row?.value ?? count);
  return total - count + 1;
}

export async function currentSeq(db: D1Database): Promise<number> {
  const row = await dbFirst<{ value: string }>(db, "select value from settings where key = '__seq'");
  if (row) return Number(row.value) || 0;

  const max = await dbFirst<{ seq: number | null }>(
    db,
    `select max(server_seq) as seq from (
       select server_seq from workspaces
       union all select server_seq from spaces
       union all select server_seq from lists
       union all select server_seq from cards
       union all select server_seq from notes
       union all select server_seq from labels
     )`,
  );
  const value = max?.seq ?? 0;
  await setSetting(db, '__seq', String(value));
  return value;
}
