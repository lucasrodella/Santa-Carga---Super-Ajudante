// Prompt para o Google Flow gerar a imagem do relatório mensal do cliente, no estilo da arte "Relatório de Outubro –
// Bongos Pet Company". Os textos vão entre aspas e exatos: a IA de imagem inventa números e erra nomes se deixar solto.
const PAPEL: Record<string, string> = {
  referencia: 'referência de layout: siga a disposição, a iluminação e o tipo de letra desta arte, mas não copie o mascote, as cores nem a quantidade de barras dela',
  logo: 'logo do cliente: use exatamente este logo, sem redesenhar nem mudar as cores',
  mascote: 'mascote da Santa Carga: mantenha o personagem igual, com as mesmas cores e proporções',
};

const num = (n: number) => n.toLocaleString('pt-BR');

export function promptDaImagem(d: { cliente: string; mes: string; totens: { nome: string; quantidade: number }[]; anexos: { tipo: string; nome: string }[] }): string {
  const nomeMes = new Date(`${d.mes}-15T12:00:00Z`).toLocaleDateString('pt-BR', { month: 'long', timeZone: 'UTC' }).toUpperCase();
  const ano = d.mes.slice(0, 4);
  const totens = [...d.totens].sort((a, b) => b.quantidade - a.quantidade);
  const total = totens.reduce((s, t) => s + t.quantidade, 0);
  const temLogo = d.anexos.some((a) => a.tipo === 'logo');
  const onde = totens.length === 1 ? 'NO TOTEM' : `NOS ${totens.length} TOTENS`;
  const mascote = d.anexos.findIndex((a) => a.tipo === 'mascote');

  return [
    `Crie uma arte de relatório mensal de veiculação para um cliente de totens publicitários da Santa Carga, em formato horizontal 4:3, em português do Brasil.`,
    '',
    d.anexos.length ? 'Imagens anexadas:' : 'Sem imagens anexadas: crie o visual seguindo a descrição abaixo.',
    ...d.anexos.map((a, i) => `- Imagem ${i + 1} (${a.nome}): ${PAPEL[a.tipo] ?? 'imagem do cliente: pode aparecer como elemento de apoio, sem cobrir os números'}.`),
    '',
    'Composição:',
    // Cores do site oficial da Santa Carga: verde-escuro, verde-limão e amarelo
    `- Cores da Santa Carga: fundo verde-escuro (#0B4F1E) com raios e linhas diagonais em verde-limão (#5DBB2E) e brilhos suaves; destaques em amarelo (#FFC72C); textos em branco.`,
    `- No topo, uma faixa amarela (#FFC72C) com o título em verde-escuro: "RELATÓRIO DE ${nomeMes} – ${d.cliente.toUpperCase()}".`,
    temLogo ? '- Logo do cliente logo abaixo do título, em destaque.' : `- Cliente sem logo anexado: escreva "${d.cliente}" em destaque abaixo do título, no lugar do logo.`,
    `- Abaixo, em letras amarelas: "${nomeMes} ${ano}".`,
    `- Exatamente ${totens.length} ${totens.length === 1 ? 'barra de totem' : 'barras de totem'}, uma por linha abaixo, sem repetir nenhuma e sem acrescentar outras. Barras em tons de verde da marca, alternando verde-limão e verde médio, com o nome à esquerda e o número à direita, em branco:`,
    ...totens.map((t) => `  "${t.nome} – ${num(t.quantidade)} EXIBIÇÕES"`),
    `- Uma barra final amarela (#FFC72C), com o texto em verde-escuro: "Total Geral: ${num(total)} EXIBIÇÕES".`,
    mascote >= 0 ? `- O mascote da Santa Carga à esquerda das barras, acenando, sorridente: copie o personagem da Imagem ${mascote + 1}, não o da referência.`
      : `- O mascote da Santa Carga à esquerda das barras, acenando, sorridente.`,
    `- No rodapé, em letras brancas, duas frases:`,
    `  "ESTES NÚMEROS REFLETEM A ALTA FREQUÊNCIA DE VEICULAÇÃO DO ANÚNCIO ${onde}!"`,
    `  "CUMPRINDO O OBJETIVO DE MASSIFICAR A IMAGEM DO CLIENTE PERANTE O PÚBLICO EM GERAL."`,
    '',
    'Regras: escreva todos os textos exatamente como estão entre aspas. Não mude nenhum número, não arredonde, não troque a grafia dos nomes e não acrescente outros textos.',
  ].join('\n');
}
