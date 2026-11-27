'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card, Erro } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/input';
import { api } from '@/lib/api';

export default function Login() {
  const router = useRouter();
  const [erro, setErro] = useState('');
  const [entrando, setEntrando] = useState(false);

  async function entrar(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setEntrando(true);
    setErro('');
    try {
      const { token, nome } = await api('/login', { method: 'POST', json: { usuario: f.get('usuario'), senha: f.get('senha'), lembrar: f.has('lembrar') } });
      localStorage.setItem('token', token);
      localStorage.setItem('nome', nome);
      router.replace('/');
    } catch (err: any) {
      setErro(err.message);
      setEntrando(false);
    }
  }

  return (
    <Card className="w-full max-w-[380px] sm:p-8">
      <img src="/logo.png" alt="" className="size-12 object-contain" />
      <h1 className="m-0 mt-5 text-[26px] font-semibold tracking-[-0.03em]">Entrar no Super Ajudante</h1>
      <p className="m-0 mt-1 text-[13px] text-muted-foreground">Painel dos totens da Santa Carga Prudente.</p>
      <form onSubmit={entrar} className="mt-6 grid gap-4">
        <Field label="Usuário"><Input name="usuario" defaultValue="admin" required autoComplete="username" /></Field>
        <Field label="Senha"><Input name="senha" type="password" required autoFocus autoComplete="current-password" /></Field>
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" name="lembrar" className="size-4 accent-foreground" />
          Manter conectado por 30 dias
        </label>
        <Erro>{erro}</Erro>
        <Button type="submit" className="h-10" disabled={entrando}>{entrando ? 'Entrando…' : 'Entrar'}</Button>
      </form>
    </Card>
  );
}
