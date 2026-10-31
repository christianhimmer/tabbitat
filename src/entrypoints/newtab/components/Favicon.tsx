import { useState } from 'react';
import { hostOf, initialOf } from '@/lib/url';

/** Color estable derivado del dominio, para el avatar de respaldo. */
export function colorFor(seed: string): string {
  let hue = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hue = (hue * 31 + seed.charCodeAt(i)) % 360;
  }
  return `hsl(${hue} 62% 46%)`;
}

interface Props {
  url: string;
  favIconUrl: string | null;
  size?: number;
  className?: string;
}

/**
 * Favicon sin red: usa el que entrega Chrome (o el que trae el archivo). Si
 * falta o falla, muestra la inicial sobre un color derivado del dominio.
 */
export function Favicon({ url, favIconUrl, size = 18, className = '' }: Props) {
  const [failed, setFailed] = useState(false);
  const host = hostOf(url);

  if (favIconUrl && !failed) {
    return (
      <img
        className={`favicon ${className}`}
        style={{ width: size, height: size }}
        src={favIconUrl}
        alt=""
        loading="lazy"
        onError={() => setFailed(true)}
      />
    );
  }

  return (
    <span
      className={`favicon favicon-fallback ${className}`}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.5), background: colorFor(host || url) }}
      aria-hidden="true"
    >
      {initialOf(host || url)}
    </span>
  );
}
