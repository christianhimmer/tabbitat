import { describe, expect, it } from 'vitest';
import { normalizeUrl, urlKey } from './url';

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
