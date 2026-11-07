import { describe, expect, it } from 'vitest';
import { looksLikeBookmarks, parseBookmarksHtml } from './bookmarks';

const RAINDROP = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
    <DT><H3>Diseño</H3>
    <DL><p>
        <DT><A HREF="https://figma.com" ADD_DATE="1700000000">Figma</A>
        <DT><A HREF="https://dribbble.com" ADD_DATE="1700000001">Dribbble</A>
    </DL><p>
    <DT><H3>IA</H3>
    <DL><p>
        <DT><A HREF="https://chat.openai.com" ADD_DATE="1700000002">ChatGPT &amp; más</A>
        <DT><H3>Modelos</H3>
        <DL><p>
            <DT><A HREF="https://huggingface.co">Hugging Face</A>
        </DL><p>
    </DL><p>
    <DT><A HREF="https://suelto.com">Suelto</A>
</DL><p>
`;

const RAINDROP_CON_TAGS = `<DL><p>
    <DT><H3>Unsorted</H3>
    <DL><p>
        <DT><A HREF="https://github.com/homarr" ADD_DATE="1" TAGS="Dashboard,Arr" DATA-COVER="x">homarr</A>
        <DD>Panel de control moderno.
        <DD><blockquote COLOR="undefined">A modern and easy to use dashboard.</blockquote>
        <DT><A HREF="https://nextcloud.com/" TAGS="DIY,Nube">Nextcloud</A>
        <DD>Un iCloud propio.
        <DT><A HREF="https://sin-tags.com">Sin etiquetas</A>
    </DL><p>
</DL><p>`;

describe('importador de marcadores HTML', () => {
  it('lee las etiquetas de Raindrop (TAGS) y las separa por coma', () => {
    const [group] = parseBookmarksHtml(RAINDROP_CON_TAGS);
    expect(group?.items[0]?.tags).toEqual(['Dashboard', 'Arr']);
    expect(group?.items[1]?.tags).toEqual(['DIY', 'Nube']);
    expect(group?.items[2]?.tags).toEqual([]);
  });

  it('toma la primera descripción como nota y descarta la del blockquote', () => {
    const [group] = parseBookmarksHtml(RAINDROP_CON_TAGS);
    expect(group?.items[0]?.note).toBe('Panel de control moderno.');
    expect(group?.items[2]?.note).toBeNull();
  });

  it('reconoce un export de Raindrop o de un navegador', () => {
    expect(looksLikeBookmarks(RAINDROP)).toBe(true);
    expect(looksLikeBookmarks('{"format":"tabbitat.export"}')).toBe(false);
  });

  it('agrupa por carpeta y respeta el orden', () => {
    const groups = parseBookmarksHtml(RAINDROP);
    expect(groups.map((group) => group.path)).toEqual(['Diseño', 'IA', 'IA / Modelos', '']);
    expect(groups[0]?.items.map((item) => item.title)).toEqual(['Figma', 'Dribbble']);
  });

  it('usa el nombre de la última carpeta como título de la colección', () => {
    const groups = parseBookmarksHtml(RAINDROP);
    expect(groups.map((group) => group.name)).toEqual(['Diseño', 'IA', 'Modelos', 'Marcadores']);
  });

  it('desescapa entidades y conserva los enlaces sueltos', () => {
    const groups = parseBookmarksHtml(RAINDROP);
    const ia = groups.find((group) => group.path === 'IA');
    expect(ia?.items[0]?.title).toBe('ChatGPT & más');

    const root = groups.find((group) => group.path === '');
    expect(root?.items).toEqual([
      { title: 'Suelto', url: 'https://suelto.com', tags: [], note: null },
    ]);
  });

  it('ignora enlaces que no son http y carpetas vacías', () => {
    const html = `<DL><p>
      <DT><H3>Vacía</H3><DL><p></DL><p>
      <DT><A HREF="javascript:alert(1)">malo</A>
      <DT><A HREF="https://ok.com">bueno</A>
    </DL><p>`;

    const groups = parseBookmarksHtml(html);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.items).toEqual([
      { title: 'bueno', url: 'https://ok.com', tags: [], note: null },
    ]);
  });
});
