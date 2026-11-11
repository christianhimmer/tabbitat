/**
 * Avisos en vivo (SSE) del servidor.
 *
 * En vez de preguntar cada pocos segundos "¿hay algo nuevo?", se deja una
 * petición abierta y el servidor escribe cuando alguien guarda algo. Así el
 * gasto en reposo es cero y un cambio hecho en otro navegador aparece al
 * instante.
 *
 * Se hace con `fetch` + lectura por trozos, y no con `EventSource`, porque
 * `EventSource` no permite mandar cabeceras: el token iría en la URL, y una URL
 * acaba en logs e historiales.
 */

/** Vuelve a intentarlo si el servidor no responde, con espera creciente. */
const RETRY_MIN = 1_000;
const RETRY_MAX = 30_000;

export interface EventsHandle {
  close: () => void;
}

/**
 * Deja una conexión abierta. `onEvent` se llama cada vez que el servidor avisa
 * de un cambio. Devuelve la forma de cerrarla.
 */
export function openEvents(serverUrl: string, token: string, onEvent: () => void): EventsHandle {
  const controller = new AbortController();
  let stopped = false;
  let retry = RETRY_MIN;
  let keepAlive: number | undefined;

  const sleep = (ms: number) =>
    new Promise<void>((resolve) => {
      keepAlive = window.setTimeout(resolve, ms);
    });

  const run = async () => {
    while (!stopped) {
      try {
        const response = await fetch(`${serverUrl}/sync/events`, {
          headers: { authorization: `Bearer ${token}`, accept: 'text/event-stream' },
          signal: controller.signal,
          cache: 'no-store',
        });

        if (!response.ok || !response.body) throw new Error(`SSE ${response.status}`);

        retry = RETRY_MIN;
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!stopped) {
          const { value, done } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const blocks = buffer.split('\n\n');
          buffer = blocks.pop() ?? '';

          for (const block of blocks) {
            const line = block
              .split('\n')
              .find((row) => row.startsWith('data:'));

            if (!line) continue;
            const data = line.slice(5).trim();
            if (data) onEvent();
          }
        }
      } catch {
        // Se reintenta abajo: puede ser la red, un reinicio del servidor o que
        // el túnel haya cortado la conexión.
      }

      if (stopped) break;
      await sleep(retry);
      retry = Math.min(retry * 2, RETRY_MAX);
    }
  };

  void run();

  return {
    close: () => {
      stopped = true;
      controller.abort();
      if (keepAlive !== undefined) window.clearTimeout(keepAlive);
    },
  };
}
