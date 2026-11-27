// Cópia de segurança do banco em JSON (uma linha por registro), feita pela própria API:
// o Postgres embutido não traz o pg_dump. Os arquivos têm senhas (hash): nunca vão para o git.
import { once } from 'node:events';
import { createReadStream, createWriteStream, existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { createGunzip, createGzip } from 'node:zlib';
import type postgres from 'postgres';

/** Na ordem em que podem ser restauradas (quem é citado vem antes de quem cita). Tabela nova entra aqui: o teste confere. */
export const TABELAS = ['totens', 'administradores', 'tomada_eventos', 'estado_eventos', 'consumo', 'alertas', 'config'];
/** Ficam de fora: a API baixa de novo sozinha. */
export const SEM_COPIA = ['feriados', 'feriados_buscas'];

/**
 * Grava `pasta/<banco>-<dia da semana>.json.gz`: 7 cópias, a mais velha é substituída.
 * Não repete se a de hoje tem menos de 20 h. Retorna o arquivo gravado, ou null se não precisou.
 */
export async function copiarBanco(sql: postgres.Sql, pasta: string) {
  const arquivo = path.join(pasta, `${sql.options.database}-${new Date().getDay()}.json.gz`);
  if (existsSync(arquivo) && Date.now() - statSync(arquivo).mtimeMs < 20 * 3600_000) return null;
  mkdirSync(pasta, { recursive: true });
  const gz = createGzip();
  const saida = gz.pipe(createWriteStream(arquivo + '.tmp'));
  // Uma leitura só do banco inteiro (as tabelas saem coerentes entre si), aos poucos: não põe tudo na memória
  await sql.begin('isolation level repeatable read read only', async (tx) => {
    for (const tabela of TABELAS)
      await tx`select row_to_json(t) as l from ${tx(tabela)} t`.cursor(2000, async (linhas) => {
        if (!gz.write(linhas.map((r) => JSON.stringify({ t: tabela, l: r.l }) + '\n').join(''))) await once(gz, 'drain');
      });
  });
  gz.end();
  await once(saida, 'finish');
  renameSync(arquivo + '.tmp', arquivo); // cópia pela metade (queda no meio) nunca substitui a anterior
  return arquivo;
}

/** Restaura num banco VAZIO (tabelas criadas pelo schema.sql, sem registros). Nunca escreve por cima de dados. */
export async function restaurarBanco(sql: postgres.Sql, arquivo: string) {
  for (const t of TABELAS)
    if ((await sql`select 1 from ${sql(t)} limit 1`).length) throw new Error(`A tabela ${t} já tem dados: a cópia só é restaurada em banco vazio.`);
  await sql.begin(async (tx) => {
    let tabela = '';
    let lote: any[] = [];
    const gravar = async () => {
      // O próprio Postgres lê o JSON de volta para os tipos de cada coluna
      if (lote.length) await tx`insert into ${tx(tabela)} select * from json_populate_recordset(null::${tx(tabela)}, ${tx.json(lote)}::json)`;
      lote = [];
    };
    for await (const linha of createInterface({ input: createReadStream(arquivo).pipe(createGunzip()) })) {
      const { t, l } = JSON.parse(linha);
      if (!TABELAS.includes(t)) throw new Error(`Tabela desconhecida na cópia: ${t}`);
      if (t !== tabela || lote.length >= 1000) await gravar();
      tabela = t;
      lote.push(l);
    }
    await gravar();
    // Os contadores de id continuam de onde a cópia parou
    for (const { tabela: t, seq } of await tx`select table_name as tabela, pg_get_serial_sequence(table_name, 'id') as seq
      from information_schema.columns where table_schema = 'public' and column_name = 'id' and column_default like 'nextval%'`)
      await tx`select setval(${seq}, (select coalesce(max(id), 0) + 1 from ${tx(t)}), false)`;
  });
}
