// Tabbitat — tres detalles y nada más. Sin dependencias.
(() => {
  const raiz = document.documentElement;
  const CLAVE = 'tabbitat-tema';

  // ── Tema: respeta el sistema hasta que alguien elige ──────
  const botonTema = document.querySelector('.tema');
  const aplica = (tema) => {
    if (tema) raiz.dataset.tema = tema;
    else delete raiz.dataset.tema;
    if (botonTema) {
      const oscuro = tema
        ? tema === 'oscuro'
        : matchMedia('(prefers-color-scheme: dark)').matches;
      botonTema.setAttribute('aria-pressed', String(oscuro));
      botonTema.title = oscuro ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro';
    }
  };

  let guardado = null;
  try {
    guardado = localStorage.getItem(CLAVE);
  } catch {
    /* almacenamiento bloqueado: se sigue el sistema */
  }
  aplica(guardado);

  botonTema?.addEventListener('click', () => {
    const oscuroAhora = raiz.dataset.tema
      ? raiz.dataset.tema === 'oscuro'
      : matchMedia('(prefers-color-scheme: dark)').matches;
    const nuevo = oscuroAhora ? 'claro' : 'oscuro';
    aplica(nuevo);
    try {
      localStorage.setItem(CLAVE, nuevo);
    } catch {
      /* sin persistencia */
    }
  });

  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (!raiz.dataset.tema) aplica(null);
  });

  // ── Aparición suave al bajar ──────────────────────────────
  const piezas = document.querySelectorAll('.animar');
  if ('IntersectionObserver' in window) {
    const observador = new IntersectionObserver(
      (entradas) => {
        for (const entrada of entradas) {
          if (entrada.isIntersecting) {
            entrada.target.classList.add('visible');
            observador.unobserve(entrada.target);
          }
        }
      },
      { rootMargin: '0px 0px -6% 0px', threshold: 0.06 },
    );
    piezas.forEach((pieza) => observador.observe(pieza));
  } else {
    piezas.forEach((pieza) => pieza.classList.add('visible'));
  }

  // ── Copiar los comandos ──────────────────────────────────
  document.querySelectorAll('[data-copiar]').forEach((boton) => {
    boton.addEventListener('click', async () => {
      const destino = document.querySelector(boton.dataset.copiar);
      if (!destino) return;
      const texto = destino.innerText;
      const etiqueta = boton.querySelector('span');
      try {
        await navigator.clipboard.writeText(texto);
        boton.classList.add('copiado');
        if (etiqueta) etiqueta.textContent = 'Copiado';
        setTimeout(() => {
          boton.classList.remove('copiado');
          if (etiqueta) etiqueta.textContent = 'Copiar';
        }, 1800);
      } catch {
        // Sin permiso de portapapeles: se selecciona para copiar a mano.
        const rango = document.createRange();
        rango.selectNodeContents(destino);
        const seleccion = getSelection();
        seleccion.removeAllRanges();
        seleccion.addRange(rango);
      }
    });
  });
})();
