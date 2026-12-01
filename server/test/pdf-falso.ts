// PDFs falsos para os testes: os relatórios de verdade são de clientes e nunca vão para o git.
type Texto = { x: number; y: number; texto: string };

/** PDF 1.4 com fonte Helvetica: um texto por item, na posição dada (A4, origem embaixo à esquerda). */
export function pdfFalso(paginas: Texto[][]): Uint8Array {
  const esc = (s: string) => s.replace(/[\\()]/g, (c) => '\\' + c);
  const objs: string[] = [];
  const n = paginas.length;
  // 1 catálogo, 2 páginas, 3 fonte, depois página e conteúdo de cada uma
  objs.push('<< /Type /Catalog /Pages 2 0 R >>');
  objs.push(`<< /Type /Pages /Count ${n} /Kids [${paginas.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] >>`);
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  for (const [i, itens] of paginas.entries()) {
    const fluxo = itens.map((t) => `BT /F1 9 Tf ${t.x} ${t.y} Td (${esc(t.texto)}) Tj ET`).join('\n');
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`);
    objs.push(`<< /Length ${Buffer.byteLength(fluxo, 'latin1')} >>\nstream\n${fluxo}\nendstream`);
  }
  let pdf = '%PDF-1.4\n';
  const pos: number[] = [];
  objs.forEach((o, i) => { pos.push(Buffer.byteLength(pdf, 'latin1')); pdf += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${pos.map((p) => `${String(p).padStart(10, '0')} 00000 n \n`).join('')}`;
  pdf += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(pdf, 'latin1'));
}

export type DiaFalso = { dia: string /* DD/MM/AAAA */; linhas: [terminal: string, nome: string, quantidade: number][] };

/**
 * "Relatório de Inserções Analítico" no layout do sistema da Santa Carga. `total` diferente da soma simula PDF errado;
 * `quebrar`: dias cuja data fica no fim de uma página e as linhas começam na seguinte.
 */
export function relatorioFalso(o: {
  campanha?: string; id?: string; inicio?: string; fim?: string; dias: DiaFalso[]; total?: number; quebrar?: string[]; titulo?: string;
}): Uint8Array {
  const { campanha = 'Loja Teste - Anúncio', id = '80342D80-2DBC-40B4-9C9A-19430B77724F', inicio = '01/10/2026', fim = '31/10/2026' } = o;
  const paginas: Texto[][] = [[
    { x: 62, y: 793, texto: o.titulo ?? 'Relatório de Inserções Analítico' },
    { x: 258, y: 772, texto: 'Emissão:' }, { x: 305, y: 772, texto: '5/11/26 1:01:25' },
    { x: 258, y: 754, texto: 'Período:' }, { x: 305, y: 754, texto: inicio }, { x: 366, y: 754, texto: 'até' }, { x: 386, y: 754, texto: fim },
    { x: 258, y: 735, texto: 'Campanha:' }, { x: 319, y: 735, texto: campanha },
    { x: 23, y: 681, texto: 'FQ - 0648' }, { x: 101, y: 681, texto: 'PRESIDENTE PRUDENTE/SP' },
    { x: 20, y: 667, texto: 'ID Campanha' }, { x: 217, y: 667, texto: 'Tipo' }, { x: 306, y: 667, texto: 'Nome Campanha' },
    { x: 20, y: 655, texto: id }, { x: 217, y: 655, texto: 'video/mp4' }, { x: 307, y: 655, texto: campanha },
  ]];
  let pag = paginas[0], y = 631;
  const novaPagina = () => { pag = []; paginas.push(pag); y = 816; };
  let soma = 0;
  for (const d of o.dias) {
    if (y < 150) novaPagina();
    for (const [x, t] of [[19, 'Data'], [82, 'Monitor'], [125, 'IP'], [221, 'Terminal'], [524, 'Exibições']] as const) pag.push({ x, y, texto: t });
    pag.push({ x: 19, y: y - 13, texto: d.dia });
    y -= 25;
    if (o.quebrar?.includes(d.dia)) novaPagina();
    let sub = 0;
    for (const [terminal, nome, q] of d.linhas) {
      // como no PDF real: o número fica 1 a 2 pontos abaixo do resto da linha
      pag.push({ x: 95, y, texto: '1' }, { x: 123, y: y - 2, texto: '192.168.40.254' }, { x: 217, y, texto: `FQ - ${terminal}${nome ? ` - ${nome}` : ''}` }, { x: 554, y: y - 2, texto: String(q) });
      sub += q;
      y -= 16;
    }
    pag.push({ x: 471, y: y - 5, texto: 'Subtotal:' }, { x: 554, y: y - 5, texto: String(sub) });
    soma += sub;
    y -= 40;
  }
  if (y < 80) novaPagina();
  pag.push({ x: 420, y, texto: 'Total de Exibições:' }, { x: 540, y, texto: String(o.total ?? soma) });
  return pdfFalso(paginas);
}
