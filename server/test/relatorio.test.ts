// Relatório mensal: tempo no ar dentro do horário de funcionamento e consumo em kWh.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kwhDoPeriodo, resumoDoPeriodo } from '../src/relatorio.ts';

const em = (s: string) => Date.parse(s + '-03:00');
const so = (dia: number, lista: [string, string][]) => Array.from({ length: 7 }, (_, i) => (i === dia ? lista : []));
// 2026-11-09 é segunda-feira (dia 1)
const comercial = { dias: so(1, [['08:00', '12:00']]), feriado: null };
const inicio = em('2026-11-09T00:00:00'), fim = em('2026-11-10T00:00:00');

test('resumoDoPeriodo: minutos no horário, no ar e sem dados', () => {
  const eventos = [
    { em: em('2026-11-09T08:00:00'), no_ar: true },
    { em: em('2026-11-09T09:00:00'), no_ar: false },
    { em: em('2026-11-09T10:00:00'), no_ar: true },
  ];
  assert.deepEqual(resumoDoPeriodo(eventos, comercial, new Set(), inicio, fim), { minutosHorario: 240, minutosNoAr: 180, minutosSemDados: 0 });
  // Sem nenhuma leitura antes: não dá para saber (fica de fora da conta do %)
  assert.deepEqual(resumoDoPeriodo([], comercial, new Set(), inicio, fim), { minutosHorario: 0, minutosNoAr: 0, minutosSemDados: 240 });
  // Estado que vem de antes do período (o último evento antes do início vale)
  assert.deepEqual(resumoDoPeriodo([{ em: em('2026-11-01T10:00:00'), no_ar: true }], comercial, new Set(), inicio, fim), { minutosHorario: 240, minutosNoAr: 240, minutosSemDados: 0 });
  // Feriado com o totem fechado: nada de horário
  assert.equal(resumoDoPeriodo(eventos, { ...comercial, feriado: [] }, new Set(['2026-11-09']), inicio, fim).minutosHorario, 0);
  // Meia-noite: 22:00–02:00 de segunda conta 2 h no dia 09 e 2 h no dia 10
  const bar = { dias: so(1, [['22:00', '02:00']]), feriado: null };
  assert.equal(resumoDoPeriodo(eventos, bar, new Set(), inicio, fim).minutosHorario, 120);
});

test('kwhDoPeriodo: W × tempo até a próxima leitura, no máximo 5 min (PC desligado não é estimado)', () => {
  const leituras = [{ em: 0, w: 100 }, { em: 2 * 60_000, w: 100 }, { em: 3600_000, w: 100 }];
  assert.ok(Math.abs(kwhDoPeriodo(leituras, 0, 3600_000) - 0.011667) < 1e-6);
  assert.equal(kwhDoPeriodo([], 0, 3600_000), 0);
  // A última leitura vale até o fim do período (até 5 min)
  assert.ok(Math.abs(kwhDoPeriodo([{ em: 0, w: 60 }], 0, 120_000) - 0.002) < 1e-9);
});
