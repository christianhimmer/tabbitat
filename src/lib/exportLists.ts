/**
 * Exportar una selección de colecciones en tres formatos.
 *
 * - **JSON**: mismo formato que el respaldo completo, para poder reimportarlo.
 * - **HTML**: formato de marcadores de navegador (Netscape), universal.
 * - **TXT**: legible y editable a mano.
 */

import { EXPORT_FORMAT, EXPORT_VERSION, type ExportFile } from '@/db/backup';
import { cardTitle, type Card, type TabList } from '@/db/types';

export type ExportFormat = 'json' | 'html' | 'txt';

function toExportFile(lists: TabList[], cards: Record<string, Card[]>, spaceName: string): ExportFile {
  return {
    format: EXPORT_FORMAT,
    version: EXPORT_VERSION,
    generator: 'Tabbitat',
    exportedAt: Date.now(),
    spaces: [
      {
        name: spaceName,
        kind: 'personal',
        labels: [],
        lists: lists.map((list) => ({
          name: list.name,
          kind: list.kind,
          icon: list.icon,
          color: list.color,
          position: list.position,
          cards: (cards[list.id] ?? []).map((card) => ({
            url: card.url,
            title: card.title,
            customTitle: card.customTitle,
            favIconUrl: card.favIconUrl,
            note: card.note,
            labels: [],
            position: card.position,
          })),
        })),
      },
    ],
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildExport(
  format: ExportFormat,
  lists: TabList[],
  cards: Record<string, Card[]>,
  spaceName: string,
): { content: string; filename: string; type: string } {
  const stamp = new Date().toISOString().slice(0, 10);

  if (format === 'json') {
    return {
      content: JSON.stringify(toExportFile(lists, cards, spaceName), null, 2),
      filename: `tabbitat-seleccion-${stamp}.json`,
      type: 'application/json',
    };
  }

  if (format === 'html') {
    const body = lists
      .map((list) => {
        const links = (cards[list.id] ?? [])
          .map(
            (card) =>
              `      <DT><A HREF="${escapeHtml(card.url)}">${escapeHtml(cardTitle(card))}</A>\n`,
          )
          .join('');
        return `    <DT><H3>${escapeHtml(list.name)}</H3>\n    <DL><p>\n${links}    </DL><p>\n`;
      })
      .join('');

    return {
      content: `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Marcadores</TITLE>
<H1>Marcadores</H1>
<DL><p>
${body}</DL><p>
`,
      filename: `tabbitat-marcadores-${stamp}.html`,
      type: 'text/html',
    };
  }

  const text = lists
    .map((list) => {
      const rows = (cards[list.id] ?? []).map((card) => `  ${cardTitle(card)}\n    ${card.url}`);
      return `# ${list.name}\n\n${rows.join('\n')}\n`;
    })
    .join('\n');

  return {
    content: text,
    filename: `tabbitat-${stamp}.txt`,
    type: 'text/plain',
  };
}

export function downloadFile(content: string, filename: string, type: string): void {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
