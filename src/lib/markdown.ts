/**
 * Markdown mínimo y **seguro** para las notas.
 *
 * Escapa todo el HTML primero y después solo añade etiquetas propias. Así no
 * hay forma de inyectar `<script>` ni atributos: lo que el usuario escribe
 * nunca se interpreta como HTML.
 *
 * Soporta lo que se usa en una nota: negrita, cursiva, subrayado, código,
 * tachado, enlaces, títulos, citas, listas (con tareas) y bloques de código.
 * Nada más.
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
  const escaped = escapeHtml(input.replace(/\r\n/g, '\n'))
    // `<u>` es el único HTML que se acepta: lo escribe el botón Subrayado.
    // Se restaura después de escapar y solo en pareja exacta `<u>…</u>`, así
    // que no hay atributos posibles ni etiquetas sueltas.
    .replace(/&lt;u&gt;([\s\S]*?)&lt;\/u&gt;/g, '<u>$1</u>');

  const lines = escaped.split('\n');

  const out: string[] = [];
  let list: string[] = [];
  let ordered: string[] = [];
  let fence: string[] | null = null;

  const flush = () => {
    if (list.length > 0) {
      out.push(`<ul>${list.map((item) => `<li>${item}</li>`).join('')}</ul>`);
      list = [];
    }
    if (ordered.length > 0) {
      out.push(`<ol>${ordered.map((item) => `<li>${item}</li>`).join('')}</ol>`);
      ordered = [];
    }
  };

  for (const line of lines) {
    // Dentro de un bloque de código no se interpreta nada.
    if (fence !== null) {
      if (/^\s*```/.test(line)) {
        out.push(`<pre><code>${fence.join('\n')}</code></pre>`);
        fence = null;
      } else {
        fence.push(line);
      }
      continue;
    }

    if (/^\s*```/.test(line)) {
      flush();
      fence = [];
      continue;
    }

    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      flush();
      const level = heading[1]!.length;
      out.push(`<h${level}>${inline(heading[2] ?? '')}</h${level}>`);
      continue;
    }

    const quote = /^\s*&gt;\s?(.*)$/.exec(line);
    if (quote) {
      flush();
      out.push(`<blockquote>${inline(quote[1] ?? '')}</blockquote>`);
      continue;
    }

    const task = /^\s*[-*]\s+\[([ xX])\]\s+(.*)$/.exec(line);
    if (task) {
      if (ordered.length > 0) {
        out.push(`<ol>${ordered.map((item) => `<li>${item}</li>`).join('')}</ol>`);
        ordered = [];
      }
      const checked = task[1]!.toLowerCase() === 'x' ? ' checked' : '';
      list.push(
        `<label class="md-task"><input type="checkbox" disabled${checked}><span>${inline(
          task[2] ?? '',
        )}</span></label>`,
      );
      continue;
    }

    const item = /^\s*[-*]\s+(.*)$/.exec(line);
    if (item) {
      if (ordered.length > 0) {
        out.push(`<ol>${ordered.map((entry) => `<li>${entry}</li>`).join('')}</ol>`);
        ordered = [];
      }
      list.push(inline(item[1] ?? ''));
      continue;
    }

    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (numbered) {
      if (list.length > 0) {
        out.push(`<ul>${list.map((entry) => `<li>${entry}</li>`).join('')}</ul>`);
        list = [];
      }
      ordered.push(inline(numbered[1] ?? ''));
      continue;
    }

    flush();
    if (line.trim() === '') out.push('<br>');
    else out.push(`${inline(line)}<br>`);
  }

  // Un bloque de código sin cerrar se cierra al final.
  if (fence !== null) out.push(`<pre><code>${fence.join('\n')}</code></pre>`);
  flush();

  return out.join('').replace(/(<br>)+$/, '');
}

/** Texto plano para búsquedas o títulos: quita la sintaxis de Markdown. */
export function stripMarkdown(input: string): string {
  return input
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/[*_~]/g, '')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1')
    .replace(/<\/?u>/g, '')
    .replace(/^\s*#{1,6}\s+/gm, '')
    .replace(/^\s*&gt;\s?/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*[-*]\s+\[[ xX]\]\s+/gm, '')
    .replace(/^\s*[-*]\s+/gm, '')
    .replace(/^\s*\d+[.)]\s+/gm, '')
    .replace(/^\s*```.*$/gm, '');
}
