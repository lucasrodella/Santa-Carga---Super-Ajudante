'use client';
// Imagens do prompt do Google Flow: logo e outras do cliente, ou mascote e referência de estilo (gerais).
import { useEffect, useState } from 'react';
import { Download, ImageIcon, Trash2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Erro } from '@/components/ui/card';
import { confirmar } from '@/components/ui/confirmar';
import { api, arquivo, baixar } from '@/lib/api';

export type Imagem = { id: number; tipo: string; nome: string };
export const ROTULO: Record<string, string> = { logo: 'Logo do cliente', mascote: 'Mascote da Santa Carga', referencia: 'Referência de estilo', outra: 'Outra imagem do cliente' };

/** Miniatura de uma imagem protegida (lida com o token). */
export function Miniatura({ id, nome }: { id: number; nome: string }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let u = '';
    arquivo(`/admin/imagens/${id}`).then((b) => setUrl((u = URL.createObjectURL(b)))).catch(() => {});
    return () => { if (u) URL.revokeObjectURL(u); };
  }, [id]);
  return (
    <span className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-xl border border-border bg-muted/40 text-muted-foreground">
      {url ? <img src={url} alt={nome} className="size-full object-contain" /> : <ImageIcon className="size-5" aria-hidden />}
    </span>
  );
}

/** Uma linha por tipo: a imagem atual (ou as várias, em "outra") com baixar e apagar, e o botão de enviar. */
export function Imagens({ anunciante, tipos, imagens, onMudou }: { anunciante?: number; tipos: string[]; imagens: Imagem[]; onMudou: () => void }) {
  const [erro, setErro] = useState('');
  const [enviando, setEnviando] = useState('');

  async function enviar(tipo: string, f: File | undefined) {
    if (!f) return;
    setErro('');
    setEnviando(tipo);
    const nome = f.name.replace(/\.[^.]+$/, '').slice(0, 100) || ROTULO[tipo];
    try {
      await api(`/admin/imagens?tipo=${tipo}&nome=${encodeURIComponent(nome)}${anunciante ? `&anunciante_id=${anunciante}` : ''}`, { method: 'POST', body: f });
      onMudou();
    } catch (e: any) {
      setErro(e.message);
    } finally {
      setEnviando('');
    }
  }

  return (
    <div className="grid gap-3">
      {tipos.map((tipo) => {
        const lista = imagens.filter((i) => i.tipo === tipo);
        return (
          <div key={tipo} className="grid gap-3 rounded-[18px] border border-border p-3 sm:p-4">
            {/* Cabeçalho: nome do tipo e o botão de enviar na mesma linha; as imagens embaixo, cada uma com os ícones dela */}
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 text-sm font-medium">{ROTULO[tipo]}</div>
              <label className="inline-flex shrink-0">
                <input type="file" accept="image/png,image/jpeg,image/webp" className="peer sr-only" disabled={!!enviando}
                  onChange={(e) => { enviar(tipo, e.target.files?.[0]); e.target.value = ''; }} />
                <span className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-border px-3 text-[13px] font-medium transition-colors hover:bg-muted peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-disabled:cursor-default peer-disabled:opacity-60 [&_svg]:size-3.5">
                  <Upload aria-hidden /> {enviando === tipo ? 'Enviando…' : lista.length && tipo !== 'outra' ? 'Trocar' : 'Enviar'}
                </span>
              </label>
            </div>
            {!lista.length && <div className="text-[13px] text-muted-foreground">Nenhuma imagem enviada.</div>}
            {lista.map((i) => (
              <div key={i.id} className="flex min-w-0 items-center gap-3">
                <Miniatura id={i.id} nome={i.nome} />
                <span className="min-w-0 flex-1 truncate text-[13px]">{i.nome}</span>
                <span className="flex shrink-0 items-center gap-1">
                  <Button variant="ghost" size="icon-sm" aria-label={`Baixar ${i.nome}`} onClick={() => baixar(`/admin/imagens/${i.id}`, i.nome).catch((e) => setErro(e.message))}><Download /></Button>
                  <Button variant="destrutivo" size="icon-sm" aria-label={`Apagar ${i.nome}`}
                    onClick={async () => { if (await confirmar({ titulo: `Apagar "${i.nome}"?`, mensagem: 'A imagem sai do sistema e da pasta do banco.' })) api(`/admin/imagens/${i.id}`, { method: 'DELETE' }).then(onMudou).catch((e) => setErro(e.message)); }}>
                    <Trash2 />
                  </Button>
                </span>
              </div>
            ))}
          </div>
        );
      })}
      <Erro>{erro}</Erro>
    </div>
  );
}
