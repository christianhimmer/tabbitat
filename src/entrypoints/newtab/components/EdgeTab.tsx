import { useRef, type PointerEvent, type ReactNode } from 'react';

interface Props {
  side: 'left' | 'right';
  title: string;
  /** Posición vertical: porcentaje del alto de la ventana. */
  top: number;
  /** Se llama al arrastrar, con la posición nueva (para pintarla ya). */
  onMove: (top: number) => void;
  /** Se llama al soltar: aquí se guarda. */
  onMoveEnd: () => void;
  onOpen: () => void;
  children: ReactNode;
}

/** Que no se pueda dejar pegada al borde de arriba o de abajo. */
const MIN = 6;
const MAX = 94;

/** Cuánto hay que mover para que cuente como arrastre y no como clic. */
const THRESHOLD = 4;

/**
 * Pestaña en el borde de la ventana para recuperar un panel cerrado.
 *
 * Se puede arrastrar arriba y abajo: al soltarla se queda donde la dejaste. Un
 * clic sin mover la abre.
 */
export function EdgeTab({ side, title, top, onMove, onMoveEnd, onOpen, children }: Props) {
  const drag = useRef<{ startY: number; startTop: number; moved: boolean } | null>(null);
  const movedRef = useRef(false);

  const clamp = (value: number) => Math.min(MAX, Math.max(MIN, value));

  return (
    <button
      type="button"
      className={`edge-tab is-${side}`}
      style={{ top: `${top}%` }}
      title={title}
      aria-label={title}
      onPointerDown={(event: PointerEvent<HTMLButtonElement>) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { startY: event.clientY, startTop: top, moved: false };
      }}
      onPointerMove={(event: PointerEvent<HTMLButtonElement>) => {
        const state = drag.current;
        if (!state) return;

        const delta = event.clientY - state.startY;
        if (!state.moved && Math.abs(delta) < THRESHOLD) return;
        state.moved = true;

        // Se mueve el centro de la pestaña, que es lo que ve el usuario.
        onMove(clamp(state.startTop + (delta / window.innerHeight) * 100));
      }}
      onPointerUp={(event: PointerEvent<HTMLButtonElement>) => {
        const state = drag.current;
        drag.current = null;
        movedRef.current = state?.moved ?? false;

        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }

        if (state?.moved) onMoveEnd();
      }}
      onPointerCancel={() => {
        drag.current = null;
      }}
      onClick={() => {
        // Tras arrastrar, el navegador también dispara un clic: se ignora.
        if (movedRef.current) {
          movedRef.current = false;
          return;
        }
        onOpen();
      }}
    >
      {children}
    </button>
  );
}
