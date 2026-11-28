// Banco em SQLite: tipos que voltam certos e espera pelo Google Drive.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { abrirBanco, pastaPronta } from '../src/banco.ts';

test('pastaPronta: espera o Drive montar a pasta do banco', () => {
  const raiz = mkdtempSync(path.join(tmpdir(), 'superajudante-banco-'));
  assert.equal(pastaPronta(path.join(raiz, 'drive-nao-montado', 'superajudante.sqlite')), false);
  assert.equal(pastaPronta(path.join(raiz, 'superajudante.sqlite')), true);
});

test('abrirBanco: datas, booleanos e JSON voltam no tipo certo; listas, linhas e colunas viram SQL', async (t) => {
  const sql = abrirBanco(path.join(mkdtempSync(path.join(tmpdir(), 'superajudante-banco-')), 'b.sqlite'));
  t.after(() => sql.end());
  await sql.unsafe('create table x (id integer primary key, em text, online integer, horarios text, nome text unique)');
  const em = new Date('2026-11-27T12:00:00.000Z');
  await sql`insert into x ${sql([{ em, online: true, horarios: { dias: [], feriado: null }, nome: 'a' }, { em: null, online: false, horarios: null, nome: 'b' }])}`;
  assert.deepEqual(await sql`select em, online, horarios, nome from x where nome in ${sql(['a', 'b'])} order by id`, [
    { em, online: true, horarios: { dias: [], feriado: null }, nome: 'a' },
    { em: null, online: false, horarios: null, nome: 'b' },
  ]);
  assert.equal((await sql`update x set ${sql({ nome: 'c' })} where nome = ${'b'}`).count, 1);
  assert.deepEqual(await sql`select id from x where nome in ${sql([])}`, []);
  await assert.rejects(sql`insert into x (nome) values ('a')`, (e: any) => e.code === '23505'); // repetido, como no Postgres
  // Transação desfeita no erro
  await assert.rejects(sql.begin(async (tx) => { await tx`delete from x`; throw new Error('falhou'); }), /falhou/);
  assert.equal((await sql`select count(*) as n from x`)[0].n, 2);
});
