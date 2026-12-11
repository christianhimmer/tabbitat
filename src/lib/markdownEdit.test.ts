import { describe, expect, it } from 'vitest';
import { applyFormat } from './markdownEdit';

describe('applyFormat', () => {
  it('envuelve la selección en negrita', () => {
    const result = applyFormat({ text: 'hola mundo', start: 0, end: 4 }, 'bold');
    expect(result.text).toBe('**hola** mundo');
    expect(result.text.slice(result.start, result.end)).toBe('hola');
  });

  it('quita la negrita si ya estaba puesta', () => {
    const result = applyFormat({ text: '**hola** mundo', start: 0, end: 8 }, 'bold');
    expect(result.text).toBe('hola mundo');
  });

  it('sin selección inserta los marcadores y deja el cursor dentro', () => {
    const result = applyFormat({ text: 'hola', start: 4, end: 4 }, 'italic');
    expect(result.text).toBe('hola**');
    expect(result.start).toBe(1 + 4);
  });

  it('convierte la línea en título y vuelve a texto normal', () => {
    const heading = applyFormat({ text: 'un texto', start: 0, end: 0 }, 'h2');
    expect(heading.text).toBe('## un texto');

    const plain = applyFormat(heading, 'paragraph');
    expect(plain.text).toBe('un texto');
  });

  it('cambia de título a otro nivel sin duplicar el prefijo', () => {
    const result = applyFormat({ text: '## un texto', start: 3, end: 3 }, 'h3');
    expect(result.text).toBe('### un texto');
  });

  it('aplica viñetas a todas las líneas seleccionadas y las alterna', () => {
    const state = { text: 'uno\ndos', start: 0, end: 7 };
    const bullets = applyFormat(state, 'ul');
    expect(bullets.text).toBe('- uno\n- dos');

    const back = applyFormat(bullets, 'ul');
    expect(back.text).toBe('uno\ndos');
  });

  it('numera las líneas de una lista ordenada', () => {
    const result = applyFormat({ text: 'uno\ndos\ntres', start: 0, end: 12 }, 'ol');
    expect(result.text).toBe('1. uno\n2. dos\n3. tres');
  });

  it('marca tareas', () => {
    const result = applyFormat({ text: 'comprar pan', start: 0, end: 0 }, 'task');
    expect(result.text).toBe('- [ ] comprar pan');
  });

  it('crea un enlace con la URL seleccionada para escribir', () => {
    const result = applyFormat({ text: 'ver docs', start: 4, end: 8 }, 'link');
    expect(result.text).toBe('ver [docs](https://)');
    expect(result.text.slice(result.start, result.end)).toBe('https://');
  });

  it('envuelve en bloque de código', () => {
    const result = applyFormat({ text: 'const a = 1;', start: 0, end: 12 }, 'codeblock');
    expect(result.text).toBe('```\nconst a = 1;\n```');
  });
});
