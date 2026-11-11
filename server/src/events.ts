/**
 * Avisos en vivo a las extensiones conectadas.
 *
 * El cliente no tiene por qué preguntar cada pocos segundos: cuando el servidor
 * aplica un cambio, avisa por aquí y cada navegador baja lo nuevo al momento.
 *
 * Es SSE (Server-Sent Events): una respuesta HTTP que no termina, con líneas
 * `data:`. Va sobre el mismo puerto y el mismo túnel que el resto, sin montar
 * websockets ni otro servicio.
 */

import type { Context } from 'hono';
import { streamSSE } from 'hono/streaming';

interface Client {
  id: number;
  token: string;
  userId: string;
  send: (payload: string) => void;
  close: () => void;
}

const clients = new Set<Client>();
let nextId = 1;

/** Cada cuánto se manda un latido para que nadie corte la conexión. */
const PING_MS = 25_000;

export function subscriberCount(): number {
  return clients.size;
}

/**
 * Avisa a todos los navegadores conectados, salvo al que provocó el cambio
 * (ese ya tiene los datos). Cada cliente baja lo suyo; el pull ya filtra por
 * mesa, así que avisar de más no enseña nada de nadie.
 */
export function broadcast(originToken: string, payload: Record<string, unknown>): void {
  const data = JSON.stringify(payload);

  for (const client of clients) {
    if (client.token === originToken) continue;
    try {
      client.send(data);
    } catch {
      clients.delete(client);
    }
  }
}

export function eventsRoute() {
  return async (c: Context) => {
    return streamSSE(c, async (stream) => {
      const client: Client = {
        id: nextId++,
        token: c.get('token') as string,
        userId: c.get('user').id as string,
        send: (payload) => void stream.writeSSE({ data: payload }),
        close: () => {
          clients.delete(client);
        },
      };

      clients.add(client);

      const ping = setInterval(() => {
        void stream.writeSSE({ event: 'ping', data: '1' });
      }, PING_MS);

      // Primero se manda el estado para que el cliente sepa que está enganchado.
      await stream.writeSSE({ event: 'ready', data: String(clients.size) });

      await new Promise<void>((resolve) => {
        stream.onAbort(() => {
          clearInterval(ping);
          clients.delete(client);
          resolve();
        });
      });
    });
  };
}
