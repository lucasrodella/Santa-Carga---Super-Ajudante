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
  if (!r.ok) throw new Error(dados.erro ?? `Erro ${r.status}`);
  return dados;
}

export const dataHora = (s?: string | null) => (s ? new Date(s).toLocaleString('pt-BR') : 'Nunca');
export const data = (s?: string | null) => (s ? new Date(s.slice(0, 10) + 'T12:00').toLocaleDateString('pt-BR') : '');
