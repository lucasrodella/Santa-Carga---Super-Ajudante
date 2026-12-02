// 502/503/504 sem texto vêm do Tailscale (servidor fechado ou reiniciando), não do sistema
const falha = (r: Response, dados: any) =>
  dados.erro ?? ([502, 503, 504].includes(r.status) ? 'Servidor fora do ar ou reiniciando. Tente de novo em alguns segundos.' : `Erro ${r.status}`);

// Chamada à API com o token do login. 401 → volta para o login.
export async function api<T = any>(caminho: string, opts: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...init } = opts;
  const headers: Record<string, string> = {};
  const token = localStorage.getItem('token');
  if (token) headers.Authorization = `Bearer ${token}`;
  if (json !== undefined) headers['Content-Type'] = 'application/json';
  const r = await fetch('/api' + caminho, { ...init, headers, body: json !== undefined ? JSON.stringify(json) : init.body });
  if (r.status === 401 && caminho !== '/login') {
    localStorage.removeItem('token');
    location.href = '/login/';
  }
  const dados = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(falha(r, dados));
  return dados;
}

export const dataHora = (s?: string | null) => (s ? new Date(s).toLocaleString('pt-BR') : 'Nunca');
export const data = (s?: string | null) => (s ? new Date(s.slice(0, 10) + 'T12:00').toLocaleDateString('pt-BR') : '');

/** Arquivo protegido (imagem do relatório), lido com o token. */
export async function arquivo(caminho: string): Promise<Blob> {
  const r = await fetch('/api' + caminho, { headers: { Authorization: `Bearer ${localStorage.getItem('token') ?? ''}` } });
  if (r.status === 401) {
    localStorage.removeItem('token');
    location.href = '/login/';
  }
  if (!r.ok) throw new Error(falha(r, await r.json().catch(() => ({}))));
  return r.blob();
}

/** Baixa um arquivo protegido com o nome dado (a extensão sai do tipo do arquivo). */
export async function baixar(caminho: string, nome: string) {
  const b = await arquivo(caminho);
  const ext = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' }[b.type] ?? '';
  const url = URL.createObjectURL(b);
  const a = Object.assign(document.createElement('a'), { href: url, download: ext ? `${nome}.${ext}` : nome });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
