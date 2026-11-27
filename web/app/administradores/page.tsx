'use client';
import { useEffect, useState } from 'react';
import { Info, Pencil, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { confirmar } from '@/components/ui/confirmar';
import { Card, CardTitle, Erro, Vazio } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/input';
import { api, dataHora } from '@/lib/api';

const VAZIO = { nome: '', usuario: '', senha: '' };

export default function Administradores() {
  const [lista, setLista] = useState<any[] | null>(null);
  const [form, setForm] = useState<any>(null);
  const [erro, setErro] = useState('');
  const carregar = () => api('/admin/administradores').then(setLista).catch((e) => setErro(e.message));
  useEffect(() => { carregar(); }, []);

  async function acao(fn: () => Promise<unknown>) {
    setErro('');
    try { await fn(); await carregar(); return true; } catch (e: any) { setErro(e.message); return false; }
  }

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    const { id, nome, usuario, senha } = form;
    const primeiro = !id && lista?.length === 0;
    try {
      setErro('');
      await api(id ? `/admin/administradores/${id}` : '/admin/administradores', { method: id ? 'PUT' : 'POST', json: { nome, usuario, senha } });
    } catch (err: any) { return setErro(err.message); }
    if (primeiro) {
      // O login padrão do .env acabou de ser desativado: entra de novo com o usuário novo
      await confirmar({ titulo: 'Administrador cadastrado', mensagem: 'O usuário padrão foi desativado. Entre de novo com o usuário e a senha que você acabou de criar.', botao: 'Entrar de novo', perigo: false, cancelar: false });
      localStorage.removeItem('token');
      localStorage.removeItem('nome');
      location.href = '/login/';
      return;
    }
    setForm(null);
    carregar();
  }

  const campo = (k: string) => ({ value: form?.[k] ?? '', onChange: (e: any) => setForm({ ...form, [k]: e.target.value }) });

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button className="w-full sm:w-auto" onClick={() => setForm({ ...VAZIO })}><Plus /> Novo administrador</Button>
      </div>

      {lista?.length === 0 && (
        <Card className="flex gap-3 text-sm">
          <Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
          <p className="m-0 text-muted-foreground">
            Você está usando o <b className="text-foreground">usuário padrão</b> do sistema. Ao cadastrar o primeiro administrador, o usuário padrão é
            desativado e só entra quem estiver nesta lista.
          </p>
        </Card>
      )}

      {form && (
        <Card>
          <CardTitle>{form.id ? 'Editar administrador' : 'Novo administrador'}</CardTitle>
          <form onSubmit={salvar} className="mt-5 grid gap-3 sm:grid-cols-3 sm:items-end">
            <Field label="Nome"><Input required autoFocus maxLength={100} {...campo('nome')} /></Field>
            <Field label="Usuário (para entrar)">
              <Input required minLength={3} maxLength={50} pattern="\S+" title="Sem espaços" autoComplete="off" autoCapitalize="none" {...campo('usuario')} />
            </Field>
            <Field label={form.id ? 'Nova senha (vazio = não muda)' : 'Senha (mínimo 6)'}>
              <Input type="password" required={!form.id} minLength={6} maxLength={200} autoComplete="new-password" {...campo('senha')} />
            </Field>
            <div className="flex gap-2 sm:col-span-3 sm:justify-end">
              <Button type="button" variant="ghost" onClick={() => setForm(null)}>Cancelar</Button>
              <Button type="submit">{form.id ? 'Salvar' : 'Adicionar'}</Button>
            </div>
          </form>
        </Card>
      )}

      <Erro>{erro}</Erro>

      <Card className="overflow-hidden p-0 sm:p-0">
        <div className="flex items-center justify-between border-b border-border px-5 py-4 sm:px-6">
          <CardTitle>Administradores</CardTitle>
          <span className="num text-xs text-muted-foreground">{lista?.length ?? ''}</span>
        </div>
        {lista && !lista.length ? (
          <Vazio icone={<ShieldCheck />} titulo="Nenhum administrador cadastrado">Cadastre quem vai usar o painel.</Vazio>
        ) : (
          <ul className="m-0 list-none divide-y divide-border p-0">
            {lista?.map((a) => (
              <li key={a.id} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-3 px-5 py-4 transition-colors hover:bg-muted/30 sm:flex sm:gap-x-5 sm:px-6">
                <div className="grid size-11 shrink-0 place-items-center rounded-2xl bg-muted text-sm font-semibold">{a.nome[0]?.toUpperCase()}</div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[15px] font-semibold tracking-[-0.02em]">
                    {a.nome} {a.eu && <span className="ml-1 rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">Você</span>}
                  </div>
                  <div className="mt-1 text-[13px] text-muted-foreground">
                    Usuário <b className="font-medium text-foreground">{a.usuario}</b>
                    <span className="block sm:ml-3 sm:inline">Desde {dataHora(a.criado_em)}</span>
                  </div>
                </div>
                <div className="col-span-2 flex justify-end gap-1 sm:contents">
                  <Button variant="ghost" size="icon-sm" aria-label={`Editar ${a.nome}`}
                    onClick={() => { setForm({ ...a, senha: '' }); window.scrollTo({ top: 0, behavior: 'smooth' }); }}><Pencil /></Button>
                  <Button variant="destrutivo" size="icon-sm" aria-label={`Excluir ${a.nome}`}
                    onClick={async () => (await confirmar({ titulo: `Excluir o administrador "${a.nome}"?`, mensagem: 'Ele não vai mais conseguir entrar no painel.' })) && acao(() => api(`/admin/administradores/${a.id}`, { method: 'DELETE' }))}>
                    <Trash2 />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
