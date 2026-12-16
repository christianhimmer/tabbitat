import type { Card } from '@/db/types';
import { duplicateKey } from './url';

export interface DuplicateGroup {
  /** Clave normalizada que comparten las copias. */
  key: string;
  /** Dos o más pestañas con la misma URL normalizada. */
  cards: Card[];
}

/**
 * Agrupa las pestañas que apuntan al mismo destino. Solo devuelve grupos con
 * dos o más copias; dentro de cada grupo, la más reciente va primero.
 */
export function groupDuplicateCards(cards: readonly Card[]): DuplicateGroup[] {
  const groups = new Map<string, Card[]>();

  for (const card of cards) {
    if (card.deletedAt !== null) continue;
    const key = duplicateKey(card.url);
    const group = groups.get(key);
    if (group) group.push(card);
    else groups.set(key, [card]);
  }

  return [...groups.entries()]
    .filter(([, rows]) => rows.length > 1)
    .map(([key, rows]) => ({
      key,
      cards: [...rows].sort((a, b) => b.updatedAt - a.updatedAt),
    }))
    .sort((a, b) => b.cards.length - a.cards.length || a.key.localeCompare(b.key));
}
