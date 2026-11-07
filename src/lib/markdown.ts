/**
 * Markdown mínimo y **seguro** para las notas.
 *
 * Escapa todo el HTML primero y después solo añade etiquetas propias. Así no
 * hay forma de inyectar `<script>` ni atributos: lo que el usuario escribe
 * nunca se interpreta como HTML.
 *
 * Soporta lo que se usa en una nota: negrita, cursiva, código, tachado,
 * enlaces, listas y saltos de línea. Nada más.
 */

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function inline(text: string): string {
  return text
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_]+)__/g, '<strong>$1</strong>')
    .replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,!?]|$)/g, '$1<em>$2</em>')
    .replace(/\*([^*\n]+)\*/g, '<em>$1</em>')
    .replace(/~~([^~]+)~~/g, '<del>$1</del>')
    // Solo http(s): nada de javascript: ni data:
    .replace(
      /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
      '<a href="$2" target="_blank" rel="noreferrer">$1</a>',
    )
    // Enlaces sueltos
    .replace(
      /(^|[\s>])(https?:\/\/[^\s<]+)/g,
      '$1<a href="$2" target="_blank" rel="noreferrer">$2</a>',
    );
}

/** Convierte el texto de una nota en HTML seguro. */
export function renderMarkdown(input: string): string {
  const escaped = escapeHtml(input.replace(/\r\n/g, '\n'));
  const lines = escaped.split('\n');

  const out: string[] = [];
  let list: string[] = [];

  const flushList = () => {
    if (list.length === 0) return;
    out.push(`<ul>${list.map((item) => `<li>${inline(item)}</li>`).join('')}</ul>`);
    list = [];
  };

  for (const line of lines) {
    const item = /^\s*[-*]\s+(.*)$/.exec(line);
    if (item) {
      list.push(item[1] ?? '');
      continue;
    }

    flushList();
    if (line.trim() === '') out.push('<br>');
    else out.push(`${inline(line)}<br>`);
  }

  flushList();

  return out.join('').replace(/(<br>)+$/, '');
}

/** Texto plano para búsquedas o títulos: quita la sintaxis de Markdown. */
export function stripMarkdown(input: string): string {
  return input
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/[*_~]/g, '')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1');
}
