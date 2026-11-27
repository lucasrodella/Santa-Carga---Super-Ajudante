'use client';
import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, RectangleHorizontal, RectangleVertical, X } from 'lucide-react';
import { Button } from './button';

export type ItemPrevia = { titulo: string; src: string; tipo: 'video' | 'imagem'; vertical?: string | null };

/** Janela para ver o anúncio ou os cards de notícia sem sair do painel. Setas (tela ou teclado) passam os itens. */
export function Previa({ itens, inicio = 0, onFechar }: { itens: ItemPrevia[]; inicio?: number; onFechar: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [i, setI] = useState(inicio);
  const [emPe, setEmPe] = useState(false);
  const item = itens[i];
  const ir = (passo: number) => setI((atual) => (atual + passo + itens.length) % itens.length);

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  const src = emPe && item.vertical ? item.vertical : item.src;
  return (
    <dialog
      ref={ref}
      onCancel={(e) => { e.preventDefault(); onFechar(); }}
      onClick={(e) => e.target === ref.current && onFechar()}
      onKeyDown={(e) => {
        if (itens.length > 1 && e.key === 'ArrowRight') ir(1);
        if (itens.length > 1 && e.key === 'ArrowLeft') ir(-1);
      }}
      aria-label={item.titulo}
      className="m-auto w-[min(960px,calc(100vw-32px))] rounded-[22px] border border-border bg-card p-0 text-foreground shadow-xl backdrop:bg-black/60 backdrop:backdrop-blur-[2px]"
    >
      <div className="flex items-center gap-3 border-b border-border px-4 py-3 sm:px-5">
        <h2 className="m-0 min-w-0 flex-1 truncate text-[15px] font-semibold tracking-[-0.02em]" title={item.titulo}>{item.titulo}</h2>
        {item.vertical && (
          <Button variant="outline" size="sm" onClick={() => setEmPe(!emPe)} title="Como aparece na TV vertical ou na horizontal">
            {emPe ? <><RectangleHorizontal /> Horizontal</> : <><RectangleVertical /> Vertical</>}
          </Button>
        )}
        <Button variant="ghost" size="icon-sm" aria-label="Fechar" autoFocus onClick={onFechar}><X /></Button>
      </div>
      <div className="relative grid place-items-center bg-black">
        {item.tipo === 'video' ? (
          <video key={src} src={src} controls autoPlay playsInline className="max-h-[75vh] w-full" />
        ) : (
          <img key={src} src={src} alt={item.titulo} className="max-h-[75vh] w-auto max-w-full object-contain" />
        )}
        {itens.length > 1 && (
          <>
            <Button variant="outline" size="icon-sm" aria-label="Anterior" onClick={() => ir(-1)} className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full bg-card/90"><ChevronLeft /></Button>
            <Button variant="outline" size="icon-sm" aria-label="Próxima" onClick={() => ir(1)} className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-card/90"><ChevronRight /></Button>
          </>
        )}
      </div>
      {itens.length > 1 && (
        <div className="num px-4 py-2.5 text-center text-xs text-muted-foreground sm:px-5">{i + 1} de {itens.length}</div>
      )}
    </dialog>
  );
}
