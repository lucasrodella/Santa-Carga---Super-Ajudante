// Consumo do mês (kWh), das leituras do monitor: o card de consumo da página principal.
const MIN = 60_000;

/** kWh: cada leitura vale até a próxima, no máximo 5 min (com o PC desligado não há leitura e nada é estimado). */
export function kwhDoPeriodo(leituras: { em: number; w: number }[], inicio: number, fim: number) {
  const l = leituras.filter((x) => x.em >= inicio && x.em < fim).sort((a, b) => a.em - b.em);
  const wattMs = l.reduce((s, x, k) => s + x.w * Math.min((l[k + 1]?.em ?? fim) - x.em, 5 * MIN), 0);
  return wattMs / 3600_000 / 1000;
}
