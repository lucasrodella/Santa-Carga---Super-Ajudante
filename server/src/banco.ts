// Banco em SQLite (node:sqlite, já vem com o Node): um arquivo só, dentro do Google Drive.
// `sql` imita o pedaço do postgres.js que o resto do código usa: sql`... ${valor}`, sql(lista ou tabela), sql.json, sql.begin.
// Datas são gravadas como texto ISO (UTC) e voltam como Date; booleanos e JSON também voltam no tipo certo.
import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import path from 'node:path';

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
// shortcut: tipos por nome de coluna (o SQLite não guarda boolean nem jsonb); coluna nova desses tipos entra aqui
const COLUNAS_JSON = new Set(['horarios', 'horarios_presets', 'tomada_pedido', 'valor']);
const COLUNAS_BOOL = new Set(['tomada_alvo', 'tomada_conferida', 'online', 'ligada', 'no_ar', 'tem', 'cliente', 'parceiro']);

class Json { valor: unknown; constructor(valor: unknown) { this.valor = valor; } }
class Trecho { texto: string; valores: unknown[]; constructor(texto: string, valores: unknown[]) { this.texto = texto; this.valores = valores; } }

const paraBanco = (v: unknown): any =>
  v === undefined ? null
    : v instanceof Date ? v.toISOString()
    : typeof v === 'boolean' ? Number(v)
    : v instanceof Json ? JSON.stringify(v.valor)
    : v !== null && typeof v === 'object' && !(v instanceof Uint8Array) ? JSON.stringify(v) // linha restaurada com JSON
    : v;

function lerLinha(r: Record<string, any>) {
  const o: Record<string, any> = { ...r }; // objeto comum (o node:sqlite devolve sem protótipo)
  for (const k in o) {
    const v = o[k];
    if (v === null) continue;
    if (COLUNAS_BOOL.has(k)) o[k] = Boolean(v);
    else if (COLUNAS_JSON.has(k) && typeof v === 'string') o[k] = JSON.parse(v);
    else if (typeof v === 'string' && ISO.test(v)) o[k] = new Date(v);
  }
  return o;
}

const nome = (s: string) => `"${s.replaceAll('"', '""')}"`;

/** sql(x): nome de tabela, lista para `in`, linhas para `insert` ou colunas para `update ... set`. */
function trechoDe(x: any): Trecho {
  if (typeof x === 'string') return new Trecho(nome(x), []);
  if (Array.isArray(x)) {
    if (!x.length) return new Trecho('(null)', []); // `in (null)`: nenhuma linha
    if (typeof x[0] === 'object' && x[0] !== null && !(x[0] instanceof Date)) {
      const cols = Object.keys(x[0]);
      return new Trecho(`(${cols.map(nome).join(', ')}) values ${x.map(() => `(${cols.map(() => '?').join(', ')})`).join(', ')}`,
        x.flatMap((l) => cols.map((c) => paraBanco(l[c]))));
    }
    return new Trecho(`(${x.map(() => '?').join(', ')})`, x.map(paraBanco));
  }
  const cols = Object.keys(x);
  return new Trecho(cols.map((c) => `${nome(c)} = ?`).join(', '), cols.map((c) => paraBanco(x[c])));
}

export type Sql = ReturnType<typeof abrirBanco>;

export function abrirBanco(arquivo: string) {
  const db = new DatabaseSync(arquivo);
  // journal_mode padrão (DELETE): fora de uma gravação o banco é um arquivo só, bom para o Google Drive
  db.exec('pragma foreign_keys = on; pragma busy_timeout = 5000;');

  function executar(t: Trecho): Promise<any[] & { count: number }> {
    try {
      const st = db.prepare(t.texto);
      if (st.columns().length) return Promise.resolve(st.all(...(t.valores as any[])).map(lerLinha) as any);
      return Promise.resolve(Object.assign([], { count: Number(st.run(...(t.valores as any[])).changes) })); // sem linhas: quantas mudou
    } catch (e: any) {
      if (/UNIQUE constraint failed/.test(e.message)) e.code = '23505'; // mesmo código do Postgres: usuário repetido vira 409
      return Promise.reject(e);
    }
  }

  function sql(partes: any, ...vals: unknown[]): any {
    if (!(Array.isArray(partes) && 'raw' in partes)) return trechoDe(partes);
    let texto = partes[0];
    const valores: unknown[] = [];
    vals.forEach((v, i) => {
      if (v instanceof Trecho) { texto += v.texto; valores.push(...v.valores); }
      else { texto += '?'; valores.push(paraBanco(v)); }
      texto += partes[i + 1];
    });
    return executar(new Trecho(texto, valores));
  }
  sql.json = (v: unknown) => new Json(v);
  /** Transação. O banco é um só e síncrono: quem chamar o `sql` enquanto ela está aberta entra nela. */
  sql.begin = async <T>(fn: (tx: typeof sql) => Promise<T>) => {
    db.exec('begin');
    try {
      const r = await fn(sql);
      db.exec('commit');
      return r;
    } catch (e) {
      db.exec('rollback');
      throw e;
    }
  };
  sql.unsafe = (texto: string) => { db.exec(texto); return Promise.resolve(); };
  sql.end = () => { if (db.isOpen) db.close(); return Promise.resolve(); };
  sql.arquivo = path.resolve(arquivo);
  return sql;
}

/** A pasta do banco (Google Drive) só aparece depois que o Drive monta: até lá, esperar. */
export const pastaPronta = (arquivo: string) => existsSync(path.dirname(path.resolve(arquivo)));
