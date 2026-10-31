/** Identificadores: uuid v4, estable entre dispositivos. */
export function newId(): string {
  return crypto.randomUUID();
}
