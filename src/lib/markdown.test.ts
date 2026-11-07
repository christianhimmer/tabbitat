import { describe, expect, it } from 'vitest';
import { renderMarkdown, stripMarkdown } from './markdown';

describe('markdown de notas', () => {
  it('aplica negrita, cursiva y código', () => {
    expect(renderMarkdown('**hola**')).toBe('<strong>hola</strong>');
    expect(renderMarkdown('*hola*')).toBe('<em>hola</em>');
    expect(renderMarkdown('`npm test`')).toBe('<code>npm test</code>');
  });

  it('convierte listas', () => {
    expect(renderMarkdown('- uno\n- dos')).toBe('<ul><li>uno</li><li>dos</li></ul>');
  });

  it('convierte enlaces http y deja texto el resto', () => {
    expect(renderMarkdown('[OpenAI](https://openai.com)')).toBe(
      '<a href="https://openai.com" target="_blank" rel="noreferrer">OpenAI</a>',
    );
    expect(renderMarkdown('[malo](javascript:alert(1))')).not.toContain('<a');
  });

  it('escapa el HTML en vez de interpretarlo', () => {
    const html = renderMarkdown('<script>alert(1)</script>');
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('respeta saltos de línea', () => {
    expect(renderMarkdown('uno\ndos')).toBe('uno<br>dos');
  });

  it('stripMarkdown deja texto limpio', () => {
    expect(stripMarkdown('**hola** y `código`')).toBe('hola y código');
  });
});
