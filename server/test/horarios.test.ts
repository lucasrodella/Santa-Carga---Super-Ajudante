// Regras de horário usadas pela tomada (temporizador e timers na nuvem) e pelos alertas.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { faixaDoHorario, ligadaDesde, segundosAteLigar, timersDoHorario } from '../src/horarios.ts';

const em = (s: string) => Date.parse(s + '-03:00');
const so = (dia: number, lista: [string, string][]) => Array.from({ length: 7 }, (_, i) => (i === dia ? lista : []));
const semana = (lista: [string, string][]) => Array.from({ length: 7 }, () => lista);
// 2026-11-09 é segunda-feira (dia 1)
const comercial = { dias: so(1, [['08:00', '12:00']] as [string, string][]), feriado: null };
const bar = { dias: semana([['22:00', '02:00']]), feriado: null };

test('segundosAteLigar: próxima abertura em até 24 h', () => {
  assert.equal(segundosAteLigar(comercial, new Set(), em('2026-11-09T07:59:00')), 60);
  assert.equal(segundosAteLigar(comercial, new Set(), em('2026-11-09T13:00:00')), null); // só na outra segunda
  assert.equal(segundosAteLigar(bar, new Set(), em('2026-11-10T03:00:00')), 19 * 3600);
  assert.equal(segundosAteLigar(comercial, new Set(), em('2026-11-09T09:00:00')), null); // já está ligado
  assert.equal(segundosAteLigar(null, new Set(), em('2026-11-09T09:00:00')), null); // sempre ligado
  // Feriado: sem lista própria segue o dia normal; com lista vazia fica desligado
  assert.equal(segundosAteLigar(comercial, new Set(['2026-11-09']), em('2026-11-09T07:00:00')), 3600); // feriado: null = dia normal
  assert.equal(segundosAteLigar({ ...comercial, feriado: [] }, new Set(['2026-11-09']), em('2026-11-09T07:00:00')), null);
});

test('ligadaDesde: início do período ligado atual', () => {
  assert.equal(ligadaDesde(comercial, new Set(), em('2026-11-09T09:30:00')), em('2026-11-09T08:00:00'));
  assert.equal(ligadaDesde(comercial, new Set(), em('2026-11-09T12:30:00')), null);
  assert.equal(ligadaDesde(bar, new Set(), em('2026-11-10T01:00:00')), em('2026-11-09T22:00:00')); // passou da meia-noite
  const agora = em('2026-11-09T09:30:00');
  assert.equal(ligadaDesde(null, new Set(), agora), agora - 864e5); // sem horário: ligado "desde sempre"
  assert.equal(ligadaDesde({ dias: semana([['00:00', '00:00']]), feriado: null }, new Set(), agora), agora - 864e5); // 24 h
});

test('timersDoHorario: um timer por hora e ação, dias juntos, meia-noite e 24 h', () => {
  // Dois intervalos colados: o desligar e o ligar das 12:00 se anulam
  assert.deepEqual(timersDoHorario({ dias: so(1, [['08:00', '12:00'], ['12:00', '18:00']]), feriado: null }),
    [{ hora: '08:00', loops: '0100000', ligar: true }, { hora: '18:00', loops: '0100000', ligar: false }]);
  // Sexta 22:00 até sábado 02:00
  assert.deepEqual(timersDoHorario({ dias: so(5, [['22:00', '02:00']]), feriado: null }),
    [{ hora: '02:00', loops: '0000001', ligar: false }, { hora: '22:00', loops: '0000010', ligar: true }]);
  assert.deepEqual(timersDoHorario({ dias: semana([['00:00', '00:00']]), feriado: null }), []); // 24 h: nunca desliga
  const segSex = Array.from({ length: 7 }, (_, i) => (i >= 1 && i <= 5 ? [['06:00', '22:00']] : [])) as [string, string][][];
  assert.deepEqual(timersDoHorario({ dias: segSex, feriado: null }),
    [{ hora: '06:00', loops: '0111110', ligar: true }, { hora: '22:00', loops: '0111110', ligar: false }]);
  assert.deepEqual(timersDoHorario(null), []);
  // Intervalos sobrepostos não desligam no meio
  assert.deepEqual(timersDoHorario({ dias: so(1, [['08:00', '14:00'], ['12:00', '18:00']]), feriado: null }),
    [{ hora: '08:00', loops: '0100000', ligar: true }, { hora: '18:00', loops: '0100000', ligar: false }]);
});

test('faixaDoHorario: o período ligado de agora, para o alerta', () => {
  assert.equal(faixaDoHorario(comercial, new Set(), em('2026-11-09T09:30:00')), '08:00–12:00');
  assert.equal(faixaDoHorario(bar, new Set(), em('2026-11-10T01:00:00')), '22:00–02:00');
  assert.equal(faixaDoHorario({ dias: so(1, [['08:00', '12:00'], ['12:00', '18:00']]), feriado: null }, new Set(), em('2026-11-09T10:00:00')), '08:00–18:00');
  assert.equal(faixaDoHorario(null, new Set(), em('2026-11-09T09:30:00')), '24 h');
  assert.equal(faixaDoHorario(comercial, new Set(), em('2026-11-09T13:00:00')), null); // fora do horário
});
