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

  it('convierte títulos, citas y listas numeradas', () => {
    expect(renderMarkdown('# Grande')).toBe('<h1>Grande</h1>');
    expect(renderMarkdown('### Pequeño')).toBe('<h3>Pequeño</h3>');
    expect(renderMarkdown('> cita')).toBe('<blockquote>cita</blockquote>');
    expect(renderMarkdown('1. uno\n2. dos')).toBe('<ol><li>uno</li><li>dos</li></ol>');
  });

  it('convierte listas de tareas con casilla', () => {
    const html = renderMarkdown('- [ ] pendiente\n- [x] hecha');
    expect(html).toContain('<input type="checkbox" disabled>');
    expect(html).toContain('<input type="checkbox" disabled checked>');
    expect(html).toContain('pendiente');
  });

  it('respeta los bloques de código y no interpreta dentro', () => {
    const html = renderMarkdown('```\n**no va en negrita**\n```');
    expect(html).toBe('<pre><code>**no va en negrita**</code></pre>');
  });

  it('acepta solo la etiqueta <u> y nada más de HTML', () => {
    expect(renderMarkdown('<u>subrayado</u>')).toBe('<u>subrayado</u>');
    const html = renderMarkdown('<u onclick="x()">malo</u>');
    expect(html).toContain('&lt;u onclick=');
    expect(html).not.toContain('<u ');
  });

  it('stripMarkdown deja texto limpio', () => {
    expect(stripMarkdown('**hola** y `código`')).toBe('hola y código');
  });

  it('stripMarkdown quita títulos, listas y citas', () => {
    expect(stripMarkdown('## Título\n- uno\n- [ ] dos\n> cita')).toBe('Título\nuno\ndos\ncita');
  });
});
