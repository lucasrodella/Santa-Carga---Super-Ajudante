'use client';
// Formulário do cadastro de empresa: cliente (anuncia) e/ou parceiro (onde ficam os totens), só contato.
import { useState } from 'react';
import { Save } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Erro } from '@/components/ui/card';
import { Field, Input, campo } from '@/components/ui/input';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

export type Empresa = {
  id: number; nome: string; cliente: boolean; parceiro: boolean;
  documento: string | null; responsavel: string | null; whatsapp: string | null; email: string | null; endereco: string | null; observacoes: string | null;
};
const VAZIA = { nome: '', cliente: true, parceiro: false, documento: '', responsavel: '', whatsapp: '', email: '', endereco: '', observacoes: '' };

export function EmpresaForm({ inicial, onSalvo, onCancelar }: { inicial?: Empresa; onSalvo: (id: number) => void; onCancelar: () => void }) {
  const [f, setF] = useState(() => (inicial ? Object.fromEntries(Object.entries({ ...VAZIA, ...inicial }).map(([k, v]) => [k, v ?? ''])) as typeof VAZIA : VAZIA));
  const [erro, setErro] = useState('');
  const [salvando, setSalvando] = useState(false);
  const mudar = (m: Partial<typeof VAZIA>) => setF((x) => ({ ...x, ...m }));
  const texto = (k: keyof typeof VAZIA, label: string, extra?: React.ComponentProps<'input'>) => (
    <Field label={label}><Input maxLength={200} value={f[k] as string} onChange={(e) => mudar({ [k]: e.target.value })} {...extra} /></Field>
  );

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    setErro('');
    setSalvando(true);
    const { nome, cliente, parceiro, documento, responsavel, whatsapp, email, endereco, observacoes } = f;
    const json = { nome, cliente, parceiro, documento, responsavel, whatsapp, email, endereco, observacoes };
    try {
      if (inicial) await api(`/admin/clientes/${inicial.id}`, { method: 'PUT', json });
      onSalvo(inicial ? inicial.id : (await api<{ id: number }>('/admin/clientes', { method: 'POST', json })).id);
    } catch (e: any) {
      setErro(e.message);
    } finally {
      setSalvando(false);
    }
  }

  return (
    <form onSubmit={salvar} className="grid gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        {texto('nome', 'Nome (vai na imagem do relatório)', { required: true, maxLength: 100, autoFocus: true })}
        <fieldset className="grid content-start gap-1.5 text-[13px] text-muted-foreground">
          <legend className="mb-1.5">Tipo</legend>
          <div className="flex h-9 flex-wrap items-center gap-x-5 gap-y-2 text-sm text-foreground">
            {(['cliente', 'parceiro'] as const).map((k) => (
              <label key={k} className="inline-flex items-center gap-2">
                <input type="checkbox" className="size-4 accent-foreground" checked={f[k]} onChange={(e) => mudar({ [k]: e.target.checked })} />
                {k === 'cliente' ? 'Cliente (anuncia)' : 'Parceiro (tem totem)'}
              </label>
            ))}
          </div>
        </fieldset>
        {texto('documento', 'CNPJ ou CPF')}
        {texto('responsavel', 'Responsável')}
        {texto('whatsapp', 'WhatsApp', { type: 'tel', inputMode: 'tel', placeholder: '(18) 99999-9999' })}
        {texto('email', 'E-mail', { type: 'email' })}
        <div className="sm:col-span-2">{texto('endereco', 'Endereço', { placeholder: 'Rua, número, bairro' })}</div>
        <Field label="Observações" className="sm:col-span-2">
          <textarea rows={3} maxLength={2000} value={f.observacoes} onChange={(e) => mudar({ observacoes: e.target.value })} className={cn(campo, 'h-auto resize-y py-2')} />
        </Field>
      </div>
      <Erro>{erro}</Erro>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={salvando || (!f.cliente && !f.parceiro)}><Save /> {salvando ? 'Salvando…' : 'Salvar'}</Button>
        <Button type="button" variant="ghost" onClick={onCancelar}>Cancelar</Button>
      </div>
    </form>
  );
}
