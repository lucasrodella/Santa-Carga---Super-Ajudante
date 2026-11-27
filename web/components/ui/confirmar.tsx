'use client';
import { useEffect, useRef, useState } from 'react';
import { Info, Trash2 } from 'lucide-react';
import { Button } from './button';
import { cn } from '@/lib/utils';

type Opcoes = {
  titulo: string;
  mensagem?: React.ReactNode;
  botao?: string;      // texto do botão de confirmar
  perigo?: boolean;    // vermelho, para excluir (padrão)
  cancelar?: boolean;  // false = só um botão (aviso)
};
type Pedido = Opcoes & { responder: (ok: boolean) => void };

let abrir: ((p: Pedido) => void) | null = null;

/** Pergunta com a janela do painel no lugar do confirm() do navegador. Resolve true se confirmar. */
export function confirmar(opcoes: Opcoes): Promise<boolean> {
  return new Promise((responder) => (abrir ? abrir({ ...opcoes, responder }) : responder(window.confirm(opcoes.titulo))));
}

/** Fica montada uma vez na moldura do painel e mostra os pedidos do confirmar(). */
export function Confirmacao() {
  const ref = useRef<HTMLDialogElement>(null);
  const [pedido, setPedido] = useState<Pedido | null>(null);

  useEffect(() => {
    abrir = setPedido;
    return () => { abrir = null; };
  }, []);
  useEffect(() => {
    const d = ref.current;
    if (pedido && d && !d.open) d.showModal();
  }, [pedido]);

  function responder(ok: boolean) {
    pedido?.responder(ok);
    setPedido(null);
    ref.current?.close();
  }

  const perigo = pedido?.perigo ?? true;
  const Icone = perigo ? Trash2 : Info;
  return (
    <dialog
      ref={ref}
      onCancel={(e) => { e.preventDefault(); responder(false); }}
      onClick={(e) => e.target === ref.current && responder(false)}
      aria-labelledby="confirmar-titulo"
      className="m-auto w-[min(420px,calc(100vw-32px))] rounded-[22px] border border-border bg-card p-0 text-foreground shadow-xl backdrop:bg-black/40 backdrop:backdrop-blur-[2px]"
    >
      {pedido && (
        <div className="p-5 sm:p-6">
          <div className="flex gap-4">
            <div className={cn('grid size-10 shrink-0 place-items-center rounded-2xl [&_svg]:size-[18px]',
              perigo ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400' : 'bg-muted text-foreground')}>
              <Icone aria-hidden />
            </div>
            <div className="min-w-0 pt-0.5">
              <h2 id="confirmar-titulo" className="m-0 text-base font-semibold tracking-[-0.02em] [overflow-wrap:anywhere]">{pedido.titulo}</h2>
              {pedido.mensagem && <p className="m-0 mt-1.5 text-[13px] leading-relaxed text-muted-foreground">{pedido.mensagem}</p>}
            </div>
          </div>
          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            {pedido.cancelar !== false && (
              <Button variant="outline" autoFocus onClick={() => responder(false)}>Cancelar</Button>
            )}
            <Button
              autoFocus={pedido.cancelar === false}
              className={cn(perigo && 'bg-rose-600 text-white hover:bg-rose-600/90 dark:bg-rose-500 dark:hover:bg-rose-500/90')}
              onClick={() => responder(true)}
            >
              {pedido.botao ?? (perigo ? 'Excluir' : 'OK')}
            </Button>
          </div>
        </div>
      )}
    </dialog>
  );
}
