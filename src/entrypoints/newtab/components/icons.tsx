/**
 * Iconos propios en SVG, trazo fino de 1.6 px, heredan el color del texto.
 * Dibujados desde cero: nada de assets de terceros (ADR-001).
 */

interface Props {
  className?: string;
}

const base = {
  className: 'icon',
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.6,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
};

/** Disquete: guardar sesión. */
export function SaveIcon({ className }: Props) {
  return (
    <svg {...base} className={`icon ${className ?? ''}`}>
      <path d="M5 3h11l3 3v15H5z" />
      <path d="M8 3v6h7V3" />
      <path d="M8 14h8v7H8z" />
    </svg>
  );
}

/** Capas apiladas: agrupar pestañas. */
export function StackIcon({ className }: Props) {
  return (
    <svg {...base} className={`icon ${className ?? ''}`}>
      <path d="M12 3 3 8l9 5 9-5z" />
      <path d="m3 13 9 5 9-5" />
    </svg>
  );
}

/** Panel con flecha hacia dentro: cerrar el panel. */
export function CollapseIcon({ className }: Props) {
  return (
    <svg {...base} className={`icon ${className ?? ''}`}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M15 4v16" />
      <path d="m10 9 3 3-3 3" />
    </svg>
  );
}

/** Riel lateral izquierdo con la flecha hacia dentro: ocultar espacios. */
export function RailCollapseIcon({ className }: Props) {
  return (
    <svg {...base} className={`icon ${className ?? ''}`}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16" />
      <path d="m14 9-3 3 3 3" />
    </svg>
  );
}

/** El mismo riel con la flecha hacia fuera: volver a mostrar espacios. */
export function RailExpandIcon({ className }: Props) {
  return (
    <svg {...base} className={`icon ${className ?? ''}`}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16" />
      <path d="m12 9 3 3-3 3" />
    </svg>
  );
}

/** Flecha hacia dentro: reabrir el panel. */
export function ExpandIcon({ className }: Props) {
  return (
    <svg {...base} className={`icon ${className ?? ''}`}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M15 4v16" />
      <path d="m13 9-3 3 3 3" />
    </svg>
  );
}

/** Flecha saliendo de una caja: abrir todas. */
export function OpenAllIcon({ className }: Props) {
  return (
    <svg {...base} className={`icon ${className ?? ''}`}>
      <path d="M14 4h6v6" />
      <path d="m20 4-9 9" />
      <path d="M19 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h4" />
    </svg>
  );
}

/** Más: añadir la pestaña actual. */
export function PlusIcon({ className }: Props) {
  return (
    <svg {...base} className={`icon ${className ?? ''}`}>
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </svg>
  );
}

/** Tres puntos: menú de la colección. */
export function DotsIcon({ className }: Props) {
  return (
    <svg {...base} className={`icon ${className ?? ''}`}>
      <circle cx="5" cy="12" r="1" />
      <circle cx="12" cy="12" r="1" />
      <circle cx="19" cy="12" r="1" />
    </svg>
  );
}

/** Puntos de arrastre: orden personalizado. */
export function DragIcon({ className }: Props) {
  return (
    <svg {...base} className={`icon ${className ?? ''}`}>
      <circle cx="9" cy="6" r="1" />
      <circle cx="15" cy="6" r="1" />
      <circle cx="9" cy="12" r="1" />
      <circle cx="15" cy="12" r="1" />
      <circle cx="9" cy="18" r="1" />
      <circle cx="15" cy="18" r="1" />
    </svg>
  );
}

/** Embudo: filtrar. */
export function FilterIcon({ className }: Props) {
  return (
    <svg {...base} className={`icon ${className ?? ''}`}>
      <path d="M3 5h18l-7 8v6l-4 2v-8z" />
    </svg>
  );
}

/** Cuadrícula: vista. */
export function ViewIcon({ className }: Props) {
  return (
    <svg {...base} className={`icon ${className ?? ''}`}>
      <rect x="3" y="3" width="7" height="7" rx="1" />
      <rect x="14" y="3" width="7" height="7" rx="1" />
      <rect x="3" y="14" width="7" height="7" rx="1" />
      <rect x="14" y="14" width="7" height="7" rx="1" />
    </svg>
  );
}

/** Dos rectángulos superpuestos: buscar pestañas duplicadas. */
export function DuplicatesIcon({ className }: Props) {
  return (
    <svg {...base} className={`icon ${className ?? ''}`}>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M15 9V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h3" />
    </svg>
  );
}

/** Lápiz: editar el nombre. */
export function PencilIcon({ className }: Props) {
  return (
    <svg {...base} className={`icon ${className ?? ''}`}>
      <path d="M4 20h4l10-10a2.8 2.8 0 0 0-4-4L4 16z" />
      <path d="m13.5 6.5 4 4" />
    </svg>
  );
}

/** Flecha a la derecha: ir a la colección donde vive la pestaña. */
export function ArrowRightIcon({ className }: Props) {
  return (
    <svg {...base} className={`icon ${className ?? ''}`}>
      <path d="M5 12h14" />
      <path d="m13 6 6 6-6 6" />
    </svg>
  );
}

/** Caja con flecha saliendo: abrir en una pestaña nueva del navegador. */
export function ExternalIcon({ className }: Props) {
  return (
    <svg {...base} className={`icon ${className ?? ''}`}>
      <path d="M13 5h6v6" />
      <path d="m19 5-8 8" />
      <path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4" />
    </svg>
  );
}

/** Papelera: quitar una pestaña de su colección. */
export function TrashIcon({ className }: Props) {
  return (
    <svg {...base} className={`icon ${className ?? ''}`}>
      <path d="M4 7h16" />
      <path d="M10 4h4" />
      <path d="M6 7v12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7" />
      <path d="M10 11v6M14 11v6" />
    </svg>
  );
}

/** Engranaje: ajustes. */
export function GearIcon({ className }: Props) {
  return (
    <svg {...base} className={`icon ${className ?? ''}`}>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.11-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1.11 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34H9a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87V9a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1z" />
    </svg>
  );
}
