// Relatório mensal por totem: tempo no ar dentro do horário de funcionamento e consumo (kWh), das leituras do monitor.
import { ligada, type Horarios } from './horarios.ts';

const MIN = 60_000;

/**
 * Minuto a minuto: conta só os minutos em que o totem devia estar ligado. O estado de cada minuto é o do último
 * evento até ali; sem nenhum evento antes, o minuto vai para "sem dados" (fora do %).
 */
export function resumoDoPeriodo(eventos: { em: number; no_ar: boolean }[], h: Horarios | null, feriados: Set<string>, inicio: number, fim: number) {
  const ev = [...eventos].sort((a, b) => a.em - b.em);
  let i = -1, minutosHorario = 0, minutosNoAr = 0, minutosSemDados = 0;
  for (let t = inicio; t < fim; t += MIN) {
    while (i + 1 < ev.length && ev[i + 1].em <= t) i++;
    if (!ligada(h, feriados, t)) continue;
    if (i < 0) minutosSemDados++;
    else {
      minutosHorario++;
      if (ev[i].no_ar) minutosNoAr++;
    }
  }
  return { minutosHorario, minutosNoAr, minutosSemDados };
}

/** kWh: cada leitura vale até a próxima, no máximo 5 min (com o PC desligado não há leitura e nada é estimado). */
export function kwhDoPeriodo(leituras: { em: number; w: number }[], inicio: number, fim: number) {
  const l = leituras.filter((x) => x.em >= inicio && x.em < fim).sort((a, b) => a.em - b.em);
  const wattMs = l.reduce((s, x, k) => s + x.w * Math.min((l[k + 1]?.em ?? fim) - x.em, 5 * MIN), 0);
  return wattMs / 3600_000 / 1000;
}
