import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clienteDaCampanha, lerRelatorioPdf } from '../src/veiculacao.ts';
import { relatorioFalso } from './pdf-falso.ts';

const T: [string, string][] = [['0648/01', 'Faculdade Toledo'], ['0648/02', 'Academia Atletic'], ['0648/04', 'Churrascaria Guaíba']];

test('lerRelatorioPdf: lê campanha, período, emissão e uma linha por dia e terminal', async () => {
  const pdf = relatorioFalso({ dias: [
    { dia: '01/10/2026', linhas: [[...T[0], 103], [...T[1], 124], [...T[2], 88]] },
    { dia: '02/10/2026', linhas: [[...T[0], 101], [...T[2], 65]] },
  ] });
  const r = await lerRelatorioPdf(pdf);
  assert.deepEqual(r.campanha, { id: '80342D80-2DBC-40B4-9C9A-19430B77724F', nome: 'Loja Teste - Anúncio', tipo: 'video/mp4' });
  assert.deepEqual([r.inicio, r.fim, r.emissao, r.total], ['2026-10-01', '2026-10-31', '5/11/26 1:01:25', 481]);
  assert.equal(r.linhas.length, 5);
  assert.deepEqual(r.linhas[0], { dia: '2026-10-01', terminal: '0648/01', nome: 'Faculdade Toledo', quantidade: 103 });
  assert.deepEqual(r.linhas[2], { dia: '2026-10-01', terminal: '0648/04', nome: 'Churrascaria Guaíba', quantidade: 88 });
  assert.deepEqual(r.linhas[4], { dia: '2026-10-02', terminal: '0648/04', nome: 'Churrascaria Guaíba', quantidade: 65 });
});

test('lerRelatorioPdf: dia que começa no fim de uma página e continua na seguinte', async () => {
  const dias = Array.from({ length: 9 }, (_, i) => ({ dia: `${String(i + 6).padStart(2, '0')}/10/2026`, linhas: T.map(([t, n], k) => [t, n, 10 * i + k + 1] as [string, string, number]) }));
  const r = await lerRelatorioPdf(relatorioFalso({ dias, quebrar: ['14/10/2026'] }));
  assert.equal(r.linhas.length, 27);
  assert.deepEqual(r.linhas.filter((l) => l.dia === '2026-10-14').map((l) => l.quantidade), [81, 82, 83]);
});

test('lerRelatorioPdf: total que não bate e PDF de outro modelo são recusados', async () => {
  const dias = [{ dia: '01/10/2026', linhas: [[...T[0], 10]] as [string, string, number][] }];
  await assert.rejects(lerRelatorioPdf(relatorioFalso({ dias, total: 11 })), (e: any) => /não bate/.test(e.message) && e.statusCode === 422);
  await assert.rejects(lerRelatorioPdf(relatorioFalso({ dias, titulo: 'Fatura do mês' })), (e: any) => /não é um Relatório de Inserções/.test(e.message) && e.statusCode === 422);
  await assert.rejects(lerRelatorioPdf(new TextEncoder().encode('isto não é PDF')), (e: any) => /não é um Relatório de Inserções/.test(e.message) && e.statusCode === 422);
});

test('lerRelatorioPdf: modelo antigo (2025), terminal sem o nome do totem', async () => {
  const r = await lerRelatorioPdf(relatorioFalso({ dias: [{ dia: '21/08/2025', linhas: [['0648/04', '', 19]] }] }));
  assert.deepEqual(r.linhas, [{ dia: '2025-08-21', terminal: '0648/04', nome: '', quantidade: 19 }]);
});

test('clienteDaCampanha: texto antes do primeiro " - "', () => {
  assert.equal(clienteDaCampanha('Bongos - Anúncio'), 'Bongos');
  assert.equal(clienteDaCampanha('Faculdade Toledo - Parceiro - Video 1 - 06/2026'), 'Faculdade Toledo');
  assert.equal(clienteDaCampanha('  Sem traço '), 'Sem traço');
});
