'use client';
import { useEffect, useRef } from 'react';

/**
 * Lista que mostra no máximo `n` itens e rola o resto. A altura é medida até o fim do n-ésimo
 * item porque as linhas mudam de altura (celular, textos que quebram). A lista precisa de
 * `relative overflow-y-auto`; numa tabela, os itens são as linhas do tbody (o cabeçalho entra na conta).
 * `itens` faz medir de novo quando a lista muda.
 */
export function useRolagemDepoisDe<T extends HTMLElement>(n: number, itens: unknown) {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const medir = () => {
      const filhos = el.querySelector('tbody')?.children ?? el.children;
      const ultimo = filhos[n - 1] as HTMLElement | undefined;
      el.style.maxHeight = filhos.length > n && ultimo ? `${ultimo.offsetTop + ultimo.offsetHeight + parseFloat(getComputedStyle(el).paddingBottom)}px` : '';
    };
    const olho = new ResizeObserver(medir);
    olho.observe(el);
    medir();
    return () => olho.disconnect();
  }, [n, itens]);
  return ref;
}
