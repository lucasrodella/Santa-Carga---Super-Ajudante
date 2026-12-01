// Os últimos 12 meses, do atual para trás (AAAA-MM no horário de Brasília)
export const meses = Array.from({ length: 12 }, (_, i) => {
  const d = new Date(Date.now() - 3 * 36e5);
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - i);
  return d.toISOString().slice(0, 7);
});
/** '2026-10' → 'Outubro de 2026' */
export const nomeMes = (m: string) => {
  const s = new Date(m + '-15T12:00').toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  return s[0].toUpperCase() + s.slice(1);
};
