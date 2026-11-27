// Postgres SÓ para desenvolvimento (liga com DB_EMBUTIDO=1 no .env). Dados em server/.pgdata.
// Em produção use um PostgreSQL de verdade e aponte DATABASE_URL para ele.
import EmbeddedPostgres from 'embedded-postgres';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import postgres from 'postgres';

const PORTA = 5434; // o Visulora usa 5433

const portaEmUso = () => new Promise<boolean>((ok) => {
  const s = net.connect(PORTA, '127.0.0.1');
  s.once('connect', () => { s.destroy(); ok(true); });
  s.once('error', () => ok(false));
});

const responde = async () => {
  const sql = postgres(`postgres://postgres:postgres@localhost:${PORTA}/postgres`, { connect_timeout: 3, max: 1, onnotice: () => {} });
  try { await sql`select 1`; return true; } catch { return false; } finally { await sql.end({ timeout: 1 }); }
};
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * O --watch do Node no Windows mata a API sem deixar o banco desligar. Às vezes o processo principal do Postgres morre
 * e sobra um filho (io_worker, bgwriter) segurando a porta sem responder (BUGS.md, Bug 2). Encerra só os postgres.exe
 * desta pasta: o Postgres de outro projeto fica intacto.
 */
function encerrarPostgresOrfao() {
  // Pela linha de comando: no processo órfão o ExecutablePath vem vazio
  const pasta = path.resolve('node_modules', '@embedded-postgres').replaceAll("'", "''");
  execFileSync('powershell', ['-NoProfile', '-Command',
    `Get-CimInstance Win32_Process -Filter "Name='postgres.exe'" | Where-Object { ($_.CommandLine -replace '/', '\\') -like '*${pasta}*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`]);
}

/** Sobe o banco se ainda não estiver rodando. Retorna a função que o desliga (ou null se já estava no ar). */
export async function iniciarBancoDev() {
  if (await portaEmUso()) {
    // Já está rodando (ex.: reinício do --watch). Pode estar ligando ou desligando: espera até ~15 s responder.
    for (let i = 0; i < 5; i++) {
      if (await responde()) return null;
      await esperar(1000);
    }
    if (process.platform !== 'win32')
      throw new Error(`A porta ${PORTA} está ocupada por um Postgres travado. Encerre o processo "postgres" e rode de novo.`);
    console.warn(`Porta ${PORTA} presa por um Postgres travado: encerrando o que sobrou e ligando de novo.`);
    encerrarPostgresOrfao();
    for (let i = 0; i < 10 && (await portaEmUso()); i++) await esperar(500);
    if (await portaEmUso())
      throw new Error(`A porta ${PORTA} continua ocupada. Encerre os processos "postgres.exe" no Gerenciador de Tarefas e rode de novo.`);
  }
  const pg = new EmbeddedPostgres({
    databaseDir: '.pgdata', user: 'postgres', password: 'postgres', port: PORTA, persistent: true,
    // Sem isso o Windows cria em WIN1252 e o banco recusa emoji e vários símbolos (BUGS.md)
    initdbFlags: ['--encoding=UTF8'],
    onLog: () => {},
    // A conexão interna do embedded-postgres cai quando o banco desliga: esperado, não é erro
    onError: (e) => { if (!/ECONNRESET|terminated unexpectedly/.test(String(e))) console.error(e); },
  });
  if (!existsSync('.pgdata')) await pg.initialise();
  await pg.start();
  const adm = postgres(`postgres://postgres:postgres@localhost:${PORTA}/postgres`, { max: 1, onnotice: () => {} });
  for (const nome of ['superajudante', 'superajudante_teste'])
    await adm.unsafe(`create database ${nome} encoding 'UTF8' template template0`).catch(() => {}); // já existe
  await adm.end();
  const parar = () => pg.stop().finally(() => process.exit(0));
  process.once('SIGINT', parar);
  process.once('SIGTERM', parar);
  return () => pg.stop();
}
