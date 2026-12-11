/**
 * Formato de Markdown sobre una selección de texto.
 *
 * Sin editor enriquecido: el usuario escribe Markdown y la barra solo aplica
 * los símbolos alrededor de lo seleccionado (o de la línea, en títulos, citas
 * y listas). Todo es texto plano, así que se sincroniza y se exporta tal cual.
 */

export type FormatKind =
  | 'bold'
  | 'italic'
  | 'strike'
  | 'underline'
  | 'code'
  | 'link'
  | 'paragraph'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'quote'
  | 'codeblock'
  | 'ul'
  | 'ol'
  | 'task';

export interface EditState {
  text: string;
  start: number;
  end: number;
}

const INLINE: Partial<Record<FormatKind, [string, string]>> = {
  bold: ['**', '**'],
  italic: ['*', '*'],
  strike: ['~~', '~~'],
  underline: ['<u>', '</u>'],
  code: ['`', '`'],
};

const BLOCK: Partial<Record<FormatKind, string>> = {
  h1: '# ',
  h2: '## ',
  h3: '### ',
  quote: '> ',
  ul: '- ',
  ol: '1. ',
  task: '- [ ] ',
};

/** Prefijos de bloque que se quitan al volver a "texto normal". */
const ANY_BLOCK = /^(#{1,6}\s+|>\s?|[-*]\s+(\[[ xX]\]\s+)?|\d+[.)]\s+)/;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** Inicio de la línea que contiene `index`. */
function lineStartAt(text: string, index: number): number {
  return text.lastIndexOf('\n', Math.max(0, index - 1)) + 1;
}

/** Fin (sin el salto) de la línea que contiene `index`. */
function lineEndAt(text: string, index: number): number {
  const found = text.indexOf('\n', index);
  return found === -1 ? text.length : found;
}

/** Aplica un formato de línea a cada línea seleccionada. */
function applyBlock(state: EditState, prefix: string): EditState {
  const { text } = state;
  const start = lineStartAt(text, state.start);
  // Si la selección termina justo al inicio de una línea, esa línea no entra.
  const lastIndex = state.end > state.start ? state.end - 1 : state.end;
  const end = lineEndAt(text, clamp(lastIndex, 0, text.length));

  const block = text.slice(start, end);
  const lines = block.split('\n');

  // Si todas ya llevan el prefijo, se quita (alternar).
  const already = lines.every((line) => line.startsWith(prefix));
  const nextLines = lines.map((line, index) => {
    if (already) return line.slice(prefix.length);
    const clean = line.replace(ANY_BLOCK, '');
    if (prefix === '1. ') return `${index + 1}. ${clean}`;
    return `${prefix}${clean}`;
  });

  const replacement = nextLines.join('\n');
  const nextText = text.slice(0, start) + replacement + text.slice(end);
  return { text: nextText, start, end: start + replacement.length };
}

/** Quita cualquier prefijo de bloque de las líneas seleccionadas. */
function applyParagraph(state: EditState): EditState {
  const { text } = state;
  const start = lineStartAt(text, state.start);
  const lastIndex = state.end > state.start ? state.end - 1 : state.end;
  const end = lineEndAt(text, clamp(lastIndex, 0, text.length));
  const replacement = text
    .slice(start, end)
    .split('\n')
    .map((line) => line.replace(ANY_BLOCK, ''))
    .join('\n');

  const nextText = text.slice(0, start) + replacement + text.slice(end);
  return { text: nextText, start, end: start + replacement.length };
}

/** Envuelve (o desenvuelve) la selección con los símbolos del formato. */
function applyInline(state: EditState, before: string, after: string): EditState {
  const { text, start, end } = state;

  // Nada seleccionado: se insertan los símbolos y el cursor queda dentro.
  if (start === end) {
    const insert = `${before}${after}`;
    return {
      text: text.slice(0, start) + insert + text.slice(end),
      start: start + before.length,
      end: start + before.length,
    };
  }

  const selected = text.slice(start, end);
  if (
    selected.length >= before.length + after.length &&
    selected.startsWith(before) &&
    selected.endsWith(after)
  ) {
    const inner = selected.slice(before.length, selected.length - after.length);
    return {
      text: text.slice(0, start) + inner + text.slice(end),
      start,
      end: start + inner.length,
    };
  }

  const insert = `${before}${selected}${after}`;
  return {
    text: text.slice(0, start) + insert + text.slice(end),
    start: start + before.length,
    end: start + before.length + selected.length,
  };
}

/** Aplica un formato a una selección del texto y devuelve el resultado. */
export function applyFormat(state: EditState, kind: FormatKind): EditState {
  const { text } = state;
  const start = clamp(state.start, 0, text.length);
  const end = clamp(state.end, start, text.length);
  const safe: EditState = { text, start, end };

  const inline = INLINE[kind];
  if (inline) return applyInline(safe, inline[0], inline[1]);

  const block = BLOCK[kind];
  if (block) return applyBlock(safe, block);

  if (kind === 'paragraph') return applyParagraph(safe);

  if (kind === 'link') {
    const label = text.slice(start, end) || 'texto';
    const insert = `[${label}](https://)`;
    const urlStart = start + label.length + 3;
    return {
      text: text.slice(0, start) + insert + text.slice(end),
      start: urlStart,
      end: urlStart + 'https://'.length,
    };
  }

  // codeblock
  const selected = text.slice(start, end);
  const blockText = `\`\`\`\n${selected}\n\`\`\``;
  return {
    text: text.slice(0, start) + blockText + text.slice(end),
    start: start + 4,
    end: start + 4 + selected.length,
  };
}
