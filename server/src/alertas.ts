// Regras dos alertas do monitor: qual é o problema da tomada, o que fazer com o alerta do totem e o texto do Telegram.
// Só dentro do horário de funcionamento, com 10 min de tolerância depois de abrir; um alerta por incidente.

export type Problema = 'offline' | 'desligada' | 'sem_consumo';
/** Minutos seguidos com o problema até avisar. */
export const LIMIAR_MIN: Record<Problema, number> = { offline: 10, desligada: 5, sem_consumo: 10 };
export const TOLERANCIA_ABRIR_MIN = 10;
export const LEMBRETE_MIN = 120;
const MIN = 60_000;

export function problemaDa(l: { online: boolean; ligada: boolean | null; potencia_w: number | null }, limiteW: number): Problema | null {
  if (!l.online) return 'offline';
  if (l.ligada === false) return 'desligada';
  if (l.ligada && l.potencia_w !== null && l.potencia_w < limiteW) return 'sem_consumo';
  return null;
}

/**
 * horarioDesde: início do período ligado de agora (null = fora do horário).
 * aberto.avisadoEm null = o aviso ainda não chegou no Telegram: 'lembrar' manda de novo.
 */
export function decidirAlerta(a: {
  problema: Problema | null; problemaDesde: number | null; horarioDesde: number | null;
  aberto: { tipo: Problema; avisadoEm: number | null } | null; agora: number;
}): 'abrir' | 'lembrar' | 'fechar' | 'fechar_sem_aviso' | null {
  const { problema, problemaDesde, horarioDesde, aberto, agora } = a;
  if (aberto && horarioDesde === null) return 'fechar_sem_aviso'; // fechou o horário: tomada desligada é o esperado
  if (aberto && !problema) return 'fechar';
  if (aberto && problema === aberto.tipo) return aberto.avisadoEm === null || agora - aberto.avisadoEm >= LEMBRETE_MIN * MIN ? 'lembrar' : null;
  const passou = problema !== null && problemaDesde !== null && horarioDesde !== null
    && agora - problemaDesde >= LIMIAR_MIN[problema] * MIN && agora - horarioDesde >= TOLERANCIA_ABRIR_MIN * MIN;
  return passou ? 'abrir' : null; // com outro tipo aberto, o novo só abre (e troca) depois do próprio limiar
}

const TITULO: Record<Problema, string> = { offline: 'tomada OFFLINE', desligada: 'tomada DESLIGADA', sem_consumo: 'TV SEM CONSUMO' };

export function mensagem(acao: 'abrir' | 'lembrar' | 'fechar', t: { nome: string; id: number; faixa: string; limite_w?: number }, tipo: Problema, minutos: number, painelUrl: string) {
  const link = `Abrir painel: ${painelUrl.replace(/\/+$/, '')}/totens/totem/?id=${t.id}`;
  if (acao === 'fechar') return `✅ ${t.nome} voltou ao normal (problema durou ${minutos} min)\n${link}`;
  const motivo = tipo === 'offline' ? 'Provável: sem energia ou sem Wi‑Fi no local.'
    : tipo === 'desligada' ? 'Tomada online e DESLIGADA. Alguém desligou no botão ou no app?'
    : `Tomada ligada, mas a TV não está puxando energia (abaixo de ${(t.limite_w ?? 20).toLocaleString('pt-BR')} W).`;
  const texto = `${t.nome} — ${TITULO[tipo]} há ${minutos} min\nDeveria estar ligada (${t.faixa}). ${motivo}\n${link}`;
  return acao === 'lembrar' ? `⏰ Continua: ${texto}` : `⚠ ${texto}`;
}
