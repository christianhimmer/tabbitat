#!/usr/bin/env bash

# Despliegue del servidor de Tabbitat con una comprobación que de verdad sirve.
#
# Por qué se reinicia dos veces: el esquema y los índices se aplican al arrancar,
# y una migración puede dejar algo que solo falla en el SIGUIENTE arranque (pasó
# el 19-nov-2026: un índice sobre `space_id` cuando la columna ya se llamaba
# `workspace_id`). El contenedor se quedó en bucle de reinicio y la primera
# comprobación, recién desplegado, daba 200. Si arranca dos veces y las dos
# responde, está bien de verdad.

set -euo pipefail

cd "$(dirname "$0")/.."

LOCAL=http://127.0.0.1:8787/health
PUBLIC=${PUBLIC_URL:-https://tabbitat.christianhimmer.com/health}

echo "→ compilando y levantando"
docker compose up -d --build tabbitat-sync > /dev/null

echo "→ esperando el primer arranque"
sleep 6
curl -fsS -m 10 "$LOCAL" > /dev/null || {
  echo "✗ no responde tras el primer arranque"
  docker logs --tail 30 tabbitat-sync
  exit 1
}

echo "→ reiniciando (así se comprueba que el esquema aguanta un arranque limpio)"
docker restart tabbitat-sync > /dev/null
sleep 7
curl -fsS -m 10 "$LOCAL" > /dev/null || {
  echo "✗ no responde tras reiniciar"
  docker logs --tail 30 tabbitat-sync
  exit 1
}

echo "→ integridad de la base"
docker exec tabbitat-sync node --input-type=module -e "
import Database from 'better-sqlite3';
const db = new Database('/data/tabbitat.db', { readonly: true });
const check = db.pragma('integrity_check')[0].integrity_check;
if (check !== 'ok') { console.error('integridad:', check); process.exit(1); }
console.log('   base:', db.prepare('select count(*) n from cards').get().n, 'pestañas,',
            db.prepare('select count(*) n from labels').get().n, 'etiquetas');
" || exit 1

echo "→ salud pública"
curl -fsS -m 15 "$PUBLIC" > /dev/null || {
  echo "✗ el dominio público no responde (mira el túnel)"
  exit 1
}

echo "✓ servidor desplegado y comprobado"
