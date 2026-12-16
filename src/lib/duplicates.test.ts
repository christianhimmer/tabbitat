import { describe, expect, it } from 'vitest';
import type { Card } from '@/db/types';
import { groupDuplicateCards } from './duplicates';

function card(id: string, url: string, updatedAt = 1): Card {
  return {
    id,
    spaceId: 'space',
    listId: 'list',
    url,
    title: id,
    customTitle: null,
    favIconUrl: null,
    note: null,
    labelIds: [],
    position: 1000,
    createdAt: updatedAt,
    updatedAt,
    rev: `rev-${id}`,
    deletedAt: null,
  };
}

describe('groupDuplicateCards', () => {
  it('agrupa urls equivalentes y deja fuera las únicas', () => {
    const groups = groupDuplicateCards([
      card('a', 'https://example.com/x?utm_source=uno'),
      card('b', 'http://www.example.com/x/'),
      card('c', 'https://otra.com'),
    ]);

    expect(groups).toHaveLength(1);
    expect(groups[0]?.key).toBe('example.com/x');
    expect(groups[0]?.cards.map((row) => row.id).sort()).toEqual(['a', 'b']);
  });

  it('ignora tombstones', () => {
    const deleted = { ...card('b', 'https://example.com/x'), deletedAt: 123 };
    const groups = groupDuplicateCards([card('a', 'https://example.com/x'), deleted]);
    expect(groups).toEqual([]);
  });

  it('ordena por cantidad de copias y luego por clave', () => {
    const groups = groupDuplicateCards([
      card('a', 'https://b.com/1'),
      card('b', 'https://b.com/1'),
      card('c', 'https://a.com/1'),
      card('d', 'https://a.com/1'),
      card('e', 'https://a.com/1'),
    ]);

    expect(groups.map((group) => group.key)).toEqual(['a.com/1', 'b.com/1']);
  });
});
