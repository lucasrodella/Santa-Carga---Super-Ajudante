// Restaura uma cópia de segurança num banco vazio. Uso (na pasta server/, com o banco no ar):
//   npm run restaurar -- copias/superajudante-3.json.gz
import { readFileSync } from 'node:fs';
import postgres from 'postgres';
import { restaurarBanco } from './backup.ts';

const arquivo = process.argv[2];
if (!arquivo) {
  console.error('Diga qual cópia restaurar. Exemplo: npm run restaurar -- copias/superajudante-3.json.gz');
  process.exit(1);
}
const sql = postgres(process.env.DATABASE_URL ?? 'postgres://postgres:postgres@localhost:5434/superajudante', { onnotice: () => {} });
try {
  await sql.unsafe(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8')); // banco recém-criado ainda não tem as tabelas
  await restaurarBanco(sql, arquivo);
  console.log(`Banco restaurado de ${arquivo}. Reinicie a API.`);
} catch (e: any) {
  console.error(`Não foi possível restaurar: ${e.message}`);
  process.exitCode = 1;
} finally {
  await sql.end();
}
