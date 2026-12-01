// Leitura do "Relatório de Inserções Analítico" (PDF do sistema da Santa Carga): exibições por dia e terminal.
// O PDF tem texto (não precisa de OCR). A ordem dos textos muda de um PDF para outro, então as linhas são montadas
// pela posição: mesma altura (até 3 pontos de diferença, o número fica 1 a 2 pontos abaixo do nome) e da esquerda
// para a direita. A data de um dia pode ficar no fim de uma página e as linhas dele na seguinte.
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

export type LinhaLida = { dia: string; terminal: string; nome: string; quantidade: number };
export type RelatorioLido = { campanha: { id: string; nome: string; tipo: string }; inicio: string; fim: string; emissao: string | null; total: number; linhas: LinhaLida[] };

const recusa = (mensagem: string) => Object.assign(new Error(mensagem), { statusCode: 422 });
const NAO_E = 'Este PDF não é um Relatório de Inserções Analítico da Santa Carga.';
const iso = (d: string) => d.split('/').reverse().join('-'); // DD/MM/AAAA → AAAA-MM-DD

/** Cliente sugerido pelo nome da campanha: o texto antes do primeiro " - " ("Bongos - Anúncio" → "Bongos"). */
export const clienteDaCampanha = (nome: string) => nome.split(' - ')[0].trim();

async function linhasDoPdf(dados: Uint8Array) {
  const tarefa = getDocument({ data: dados.slice(), useWorkerFetch: false, isEvalSupported: false, disableFontFace: true, verbosity: 0 });
  try {
    return await linhasDe(await tarefa.promise.catch(() => { throw recusa(NAO_E); }));
  } finally {
    await tarefa.destroy();
  }
}

async function linhasDe(doc: any) {
  const linhas: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const itens = (await (await doc.getPage(p)).getTextContent()).items
      .flatMap((i: any) => (i.str?.trim() ? [{ x: i.transform[4] as number, y: i.transform[5] as number, s: i.str.trim() as string }] : []))
      .sort((a: any, b: any) => b.y - a.y);
    const grupos: { y: number; itens: typeof itens }[] = [];
    for (const i of itens) {
      const g = grupos.at(-1);
      if (g && g.y - i.y <= 3) g.itens.push(i);
      else grupos.push({ y: i.y, itens: [i] });
    }
    for (const g of grupos) linhas.push(g.itens.sort((a, b) => a.x - b.x).map((i) => i.s).join(' '));
  }
  return linhas;
}

export async function lerRelatorioPdf(dados: Uint8Array): Promise<RelatorioLido> {
  const linhas = await linhasDoPdf(dados);
  const texto = linhas.join('\n');
  const periodo = texto.match(/Período:\s*(\d{2}\/\d{2}\/\d{4})\s*até\s*(\d{2}\/\d{2}\/\d{4})/);
  const campanha = texto.match(/^([0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12})\s+(\S+\/\S+)\s+(.+)$/m);
  const total = texto.match(/Total de Exibições:\s*(\d+)/);
  if (!texto.includes('Relatório de Inserções Analítico') || !periodo || !campanha || !total) throw recusa(NAO_E);

  const lidas: LinhaLida[] = [];
  let dia: string | null = null;
  for (const l of linhas) {
    const data = l.match(/^(\d{2}\/\d{2}\/\d{4})$/);
    if (data) { dia = iso(data[1]); continue; }
    // Os PDFs de 2025 trazem só o código do terminal, sem o nome do totem: nome ''
    const linha = l.match(/FQ - (\d{4}\/\d{2})(?: - (.+?))?\s+(\d+)$/);
    if (linha && dia) lidas.push({ dia, terminal: linha[1], nome: linha[2]?.trim() ?? '', quantidade: Number(linha[3]) });
  }
  const soma = lidas.reduce((s, l) => s + l.quantidade, 0);
  if (soma !== Number(total[1])) throw recusa(`A soma lida (${soma}) não bate com o Total de Exibições do PDF (${total[1]}). O PDF não foi gravado.`);
  return {
    campanha: { id: campanha[1], tipo: campanha[2], nome: campanha[3].trim() },
    inicio: iso(periodo[1]), fim: iso(periodo[2]),
    emissao: texto.match(/Emissão:\s*(\d{1,2}\/\d{1,2}\/\d{2,4}\s+\d{1,2}:\d{2}:\d{2})/)?.[1] ?? null,
    total: soma, linhas: lidas,
  };
}
