// Pasta do banco dentro do Google Drive: esperar o Drive montar, nunca criar banco por cima de arquivos estranhos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { situacaoDaPasta } from '../src/db-dev.ts';

test('situacaoDaPasta: espera o Drive, cria só em pasta vazia e nunca por cima de outros arquivos', () => {
  const raiz = mkdtempSync(path.join(tmpdir(), 'superajudante-banco-'));
  assert.equal(situacaoDaPasta(path.join(raiz, 'drive-nao-montado', 'pgdata')), 'esperar');
  const pgdata = path.join(raiz, 'pgdata');
  assert.equal(situacaoDaPasta(pgdata), 'criar');
  mkdirSync(pgdata);
  assert.equal(situacaoDaPasta(pgdata), 'criar'); // vazia
  writeFileSync(path.join(pgdata, 'PG_VERSION'), '18');
  assert.equal(situacaoDaPasta(pgdata), 'pronta');
  const estranha = path.join(raiz, 'outra');
  mkdirSync(estranha);
  writeFileSync(path.join(estranha, 'planilha.xlsx'), 'x');
  assert.throws(() => situacaoDaPasta(estranha), /arquivos estranhos/);
});
