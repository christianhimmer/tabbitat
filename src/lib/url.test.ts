import { describe, expect, it } from 'vitest';
import { duplicateKey, normalizeUrl, urlKey } from './url';

describe('normalizeUrl', () => {
  it('agrega https:// cuando falta el protocolo', () => {
    expect(normalizeUrl('  github.com/foo  ')).toBe('https://github.com/foo');
  });

  it('respeta el protocolo existente', () => {
    expect(normalizeUrl('http://example.com')).toBe('http://example.com');
    expect(normalizeUrl('https://example.com/a')).toBe('https://example.com/a');
  });

  it('devuelve cadena vacía si no hay texto', () => {
    expect(normalizeUrl('   ')).toBe('');
  });

  it('una URL normalizada comparte clave con la original', () => {
    expect(urlKey(normalizeUrl('example.com/'))).toBe(urlKey('https://example.com'));
  });
});

describe('duplicateKey', () => {
  it('trata igual http/https, www, barra final y mayúsculas del dominio', () => {
    expect(duplicateKey('http://WWW.Example.com/')).toBe(duplicateKey('https://example.com'));
    expect(duplicateKey('https://example.com/a/')).toBe('example.com/a');
    expect(duplicateKey('https://example.com/a')).toBe('example.com/a');
  });

  it('ignora el hash y los parámetros de seguimiento', () => {
    expect(duplicateKey('https://example.com/a?utm_source=x&utm_medium=y#inicio')).toBe(
      'example.com/a',
    );
    expect(duplicateKey('https://example.com/a?fbclid=123&gclid=456')).toBe('example.com/a');
  });

  it('conserva parámetros útiles sin importar su orden', () => {
    expect(duplicateKey('https://example.com/buscar?q=tabs&page=2&utm_campaign=z')).toBe(
      duplicateKey('https://example.com/buscar?page=2&q=tabs'),
    );
  });

  it('distingue páginas diferentes', () => {
    expect(duplicateKey('https://example.com/a')).not.toBe(duplicateKey('https://example.com/b'));
  });
});
