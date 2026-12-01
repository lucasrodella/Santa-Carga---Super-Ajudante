// Cópia de segurança: o banco inteiro num arquivo .sqlite (VACUUM INTO), feita pela própria API.
// Os arquivos têm senhas (hash): nunca vão para o git.
import { copyFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { abrirBanco, type Sql } from './banco.ts';

/** Tabelas com dados do sistema. Tabela nova entra aqui ou em SEM_DADOS: o teste confere. */
export const TABELAS = ['totens', 'administradores', 'tomada_eventos', 'estado_eventos', 'consumo', 'alertas', 'config', 'anunciantes', 'campanhas', 'exibicoes', 'importacoes', 'imagens'];
/** A API baixa de novo sozinha: não contam para "banco vazio". */
export const SEM_DADOS = ['feriados', 'feriados_buscas'];

/**
 * Grava `pasta/superajudante-<dia da semana>.sqlite`: 7 cópias, a mais velha é substituída.
 * Não repete se a de hoje tem menos de 20 h. Retorna o arquivo gravado, ou null se não precisou.
 */
export async function copiarBanco(sql: Sql, pasta: string) {
  const arquivo = path.join(pasta, `superajudante-${new Date().getDay()}.sqlite`);
  if (existsSync(arquivo) && Date.now() - statSync(arquivo).mtimeMs < 20 * 3600_000) return null;
  mkdirSync(pasta, { recursive: true });
  const tmp = arquivo + '.tmp';
  rmSync(tmp, { force: true });
  await sql`vacuum into ${tmp}`; // cópia coerente do banco inteiro, mesmo com a API gravando
  renameSync(tmp, arquivo); // cópia pela metade (queda no meio) nunca substitui a anterior
  return arquivo;
}

/** Põe a cópia no lugar do banco. Só com o servidor fechado e banco VAZIO (ou inexistente): nunca escreve por cima de dados. */
export async function restaurarBanco(copia: string, destino: string) {
  if (!existsSync(copia)) throw new Error(`Cópia não encontrada: ${copia}`);
  if (existsSync(destino)) {
    const sql = abrirBanco(destino);
    try {
      for (const t of TABELAS) {
        const existe = (await sql`select 1 from sqlite_master where type = 'table' and name = ${t}`).length;
        if (existe && (await sql`select 1 from ${sql(t)} limit 1`).length) throw new Error(`A tabela ${t} já tem dados: a cópia só é restaurada em banco vazio.`);
      }
    } finally {
      await sql.end();
    }
  }
  copyFileSync(copia, destino);
}
