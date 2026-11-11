import { beforeEach, describe, expect, it } from 'vitest';
import { db, onLocalWrite } from './db';
import { createSpace, createWorkspace } from './repo';

beforeEach(async () => {
  await db.delete();
  await db.open();
});

/** Espera a que se resuelva la promesa y se dispare el aviso. */
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('aviso de escritura', () => {
  it('avisa cuando se guarda algo', async () => {
    let calls = 0;
    const off = onLocalWrite(() => {
      calls += 1;
    });

    await createWorkspace('Mesa');
    await tick();

    expect(calls).toBeGreaterThan(0);
    off();
  });

  it('deja de avisar al darse de baja', async () => {
    let calls = 0;
    const off = onLocalWrite(() => {
      calls += 1;
    });

    off();
    const workspace = await createWorkspace('Otra mesa');
    await createSpace('Espacio', workspace.id);
    await tick();

    expect(calls).toBe(0);
  });
});
