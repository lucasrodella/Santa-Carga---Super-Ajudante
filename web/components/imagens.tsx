'use client';
// Imagens do prompt do Google Flow: logo e outras do cliente, ou mascote e referência de estilo (gerais).
import { useEffect, useState } from 'react';
import { Download, ImageIcon, Trash2, Upload } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Erro } from '@/components/ui/card';
import { confirmar } from '@/components/ui/confirmar';
import { api, arquivo, baixar } from '@/lib/api';

const TIPOS = ['image/png', 'image/jpeg', 'image/webp'];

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
  const [arrastando, setArrastando] = useState('');

  // Escolhidas ou arrastadas: "outra" aceita várias; logo, mascote e referência ficam com a última
  async function enviar(tipo: string, arquivos: FileList | null | undefined) {
    const lista = Array.from(arquivos ?? []);
    if (!lista.length) return;
    setErro('');
    if (lista.some((f) => !TIPOS.includes(f.type))) return setErro('Envie só imagens PNG, JPG ou WEBP.');
    setEnviando(tipo);
    try {
      for (const f of tipo === 'outra' ? lista : lista.slice(-1)) {
        const nome = f.name.replace(/\.[^.]+$/, '').slice(0, 100) || ROTULO[tipo];
        await api(`/admin/imagens?tipo=${tipo}&nome=${encodeURIComponent(nome)}${anunciante ? `&anunciante_id=${anunciante}` : ''}`, { method: 'POST', body: f });
      }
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
            <div className="min-w-0 text-sm font-medium">{ROTULO[tipo]}</div>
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
            {/* Igual ao envio dos PDFs: clicar escolhe o arquivo, ou arrastar para cá */}
            <label
              onDragOver={(e) => { e.preventDefault(); setArrastando(tipo); }}
              onDragLeave={() => setArrastando('')}
              onDrop={(e) => { e.preventDefault(); setArrastando(''); if (!enviando) enviar(tipo, e.dataTransfer.files); }}
              className={cn('grid cursor-pointer place-items-center gap-1.5 rounded-[14px] border border-dashed border-border px-4 py-5 text-center text-[13px] text-muted-foreground transition-colors hover:bg-muted/40 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring',
                arrastando === tipo && 'border-foreground/40 bg-muted/60', enviando && 'pointer-events-none opacity-60')}>
              <Upload className="size-5" aria-hidden />
              <span>
                {enviando === tipo ? 'Enviando…' : <><strong className="font-medium text-foreground">{lista.length && tipo !== 'outra' ? 'Trocar a imagem' : tipo === 'outra' ? 'Escolha as imagens' : 'Escolha a imagem'}</strong> ou arraste para cá</>}
              </span>
              <input type="file" accept={TIPOS.join(',')} multiple={tipo === 'outra'} className="sr-only" disabled={!!enviando}
                onChange={(e) => { enviar(tipo, e.target.files); e.target.value = ''; }} />
            </label>
          </div>
        );
      })}
      <Erro>{erro}</Erro>
    </div>
  );
}
