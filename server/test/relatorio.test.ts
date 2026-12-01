// Consumo em kWh do mês (página principal).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kwhDoPeriodo } from '../src/relatorio.ts';

test('kwhDoPeriodo: W × tempo até a próxima leitura, no máximo 5 min (PC desligado não é estimado)', () => {
  const leituras = [{ em: 0, w: 100 }, { em: 2 * 60_000, w: 100 }, { em: 3600_000, w: 100 }];
  assert.ok(Math.abs(kwhDoPeriodo(leituras, 0, 3600_000) - 0.011667) < 1e-6);
  assert.equal(kwhDoPeriodo([], 0, 3600_000), 0);
  // A última leitura vale até o fim do período (até 5 min)
  assert.ok(Math.abs(kwhDoPeriodo([{ em: 0, w: 60 }], 0, 120_000) - 0.002) < 1e-9);
});
