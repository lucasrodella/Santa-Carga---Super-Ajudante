'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ChevronRight, FileChartColumn, House, LayoutDashboard, LogOut, Menu, MonitorPlay, Moon, Settings, ShieldCheck, Sun, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Confirmacao } from '@/components/ui/confirmar';
import { cn } from '@/lib/utils';

const MENU = [
  { titulo: null, itens: [{ href: '/', nome: 'Principal', icone: LayoutDashboard }] },
  { titulo: 'Operação', itens: [{ href: '/totens', nome: 'Totens', icone: MonitorPlay }, { href: '/relatorios', nome: 'Relatórios', icone: FileChartColumn }] },
  { titulo: 'Sistema', itens: [{ href: '/administradores', nome: 'Administradores', icone: ShieldCheck }, { href: '/configuracoes', nome: 'Configurações', icone: Settings }] },
];
const PAGINAS = Object.fromEntries(MENU.flatMap((g) => g.itens).map((i) => [i.href, i]));

export default function Moldura({ children }: { children: React.ReactNode }) {
  const rota = usePathname().replace(/(.)\/$/, '$1');
  const router = useRouter();
  const [logado, setLogado] = useState(false);
  const [nome, setNome] = useState('Administrador');
  const [menuAberto, setMenuAberto] = useState(false);
  const [escuro, setEscuro] = useState(false);
  const noLogin = rota === '/login';
  const secao = '/' + rota.split('/')[1]; // /totens/totem continua na seção Totens

  useEffect(() => {
    const ok = !!localStorage.getItem('token');
    setLogado(ok);
    setNome(localStorage.getItem('nome') || 'Administrador');
    setEscuro(document.documentElement.classList.contains('dark'));
    if (!ok && !noLogin) router.replace('/login');
  }, [rota, noLogin, router]);
  useEffect(() => setMenuAberto(false), [rota]);
  useEffect(() => {
    // Campo obrigatório vazio: o balão do navegador sai fora do visual e, nas listas e datas, aponta para o campo escondido.
    // No lugar dele, aviso vermelho embaixo do campo (CSS de [data-erro]) e o cursor vai para o primeiro que falta.
    let focou = false;
    const invalido = (e: Event) => {
      e.preventDefault();
      const el = e.target as HTMLInputElement;
      const label = el.closest('label');
      (label ?? el).setAttribute('data-erro', el.validationMessage);
      if (focou) return;
      focou = true;
      setTimeout(() => { focou = false; });
      (label?.querySelector<HTMLElement>('input:not([aria-hidden]):not([type=file]), textarea, button') ?? el).focus();
    };
    // Mexeu no campo: o aviso some
    const limpar = (e: Event) => (e.target as Element).closest?.('[data-erro]')?.removeAttribute('data-erro');
    document.addEventListener('invalid', invalido, true);
    for (const ev of ['input', 'change', 'pointerdown']) document.addEventListener(ev, limpar, true);
    return () => {
      document.removeEventListener('invalid', invalido, true);
      for (const ev of ['input', 'change', 'pointerdown']) document.removeEventListener(ev, limpar, true);
    };
  }, []);

  function alternarTema() {
    const novo = !escuro;
    document.documentElement.classList.toggle('dark', novo);
    try { localStorage.setItem('tema', novo ? 'escuro' : 'claro'); } catch {}
    setEscuro(novo);
  }

  if (noLogin) return <main className="fundo-pontos grid min-h-dvh place-items-center px-4 py-10">{children}</main>;
  if (!logado) return null;

  const pagina = PAGINAS[secao] ?? PAGINAS['/'];
  const Icone = pagina.icone;

  return (
    <div className="min-h-dvh lg:pl-[264px]">
      {/* Menu lateral */}
      <aside
        className={cn(
          'sem-impressao fixed inset-y-0 left-0 z-40 flex w-[264px] flex-col border-r border-border bg-card transition-transform duration-300 [transition-timing-function:cubic-bezier(.2,.9,.25,1)] lg:translate-x-0',
          menuAberto ? 'translate-x-0 shadow-2xl' : '-translate-x-full',
        )}
      >
        <div className="flex h-16 items-center gap-2.5 px-5">
          <img src="/logo.png" alt="" className="size-8 object-contain" />
          <div className="leading-tight">
            <div className="text-[15px] font-semibold tracking-[-0.03em]">Super Ajudante</div>
            <div className="text-[11px] text-muted-foreground">Santa Carga Prudente</div>
          </div>
          <Button variant="ghost" size="icon-sm" className="ml-auto lg:hidden" onClick={() => setMenuAberto(false)} aria-label="Fechar menu"><X /></Button>
        </div>

        <div className="mx-3 flex items-center gap-3 rounded-[18px] bg-muted/60 p-3">
          <div className="grid size-9 place-items-center rounded-full bg-foreground text-sm font-semibold text-background">{nome[0]?.toUpperCase()}</div>
          <div className="min-w-0 leading-tight">
            <div className="truncate text-sm font-medium">{nome}</div>
            <div className="mt-0.5 inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <i className="size-1.5 rounded-full bg-emerald-500" /> Conectado
            </div>
          </div>
        </div>

        <nav className="mt-5 flex-1 overflow-y-auto px-3" aria-label="Navegação">
          <div className="px-3 pb-2 text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground/80">Navegação</div>
          {MENU.map((g, gi) => (
            <div key={gi} className="mb-3">
              {g.titulo && <div className="px-3 pb-1 pt-2 text-xs text-muted-foreground">{g.titulo}</div>}
              {g.itens.map((i) => {
                const ativo = secao === i.href;
                return (
                  <Link
                    key={i.href}
                    href={i.href}
                    aria-current={ativo ? 'page' : undefined}
                    className={cn(
                      'group flex h-10 items-center gap-3 rounded-xl px-3 text-sm tracking-[-0.01em] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
                      ativo ? 'bg-muted font-medium text-foreground' : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                    )}
                  >
                    <i.icone className={cn('size-[18px]', ativo && 'text-emerald-600 dark:text-emerald-400')} aria-hidden />
                    {i.nome}
                    {ativo && <i className="ml-auto size-1.5 rounded-full bg-emerald-500" />}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="flex items-center gap-1 border-t border-border p-3">
          <Button variant="ghost" className="flex-1 justify-start" onClick={() => { localStorage.removeItem('token'); localStorage.removeItem('nome'); router.replace('/login'); }}>
            <LogOut /> Sair
          </Button>
          <Button variant="ghost" size="icon" onClick={alternarTema} aria-label={escuro ? 'Usar tema claro' : 'Usar tema escuro'}>
            {escuro ? <Sun /> : <Moon />}
          </Button>
        </div>
      </aside>
      {menuAberto && <div className="fixed inset-0 z-30 bg-black/30 backdrop-blur-[2px] lg:hidden" onClick={() => setMenuAberto(false)} />}

      {/* Conteúdo */}
      <div className="fundo-pontos min-h-dvh">
        <header className="sem-impressao sticky top-0 z-20 border-b border-border bg-background/80 backdrop-blur-md">
          <div className="mx-auto flex h-16 max-w-[1240px] items-center gap-3 px-4 sm:px-6">
            <Button variant="outline" size="icon" className="lg:hidden" onClick={() => setMenuAberto(true)} aria-label="Abrir menu"><Menu /></Button>
            <div className="hidden size-9 place-items-center rounded-xl border border-border bg-card shadow-sm sm:grid">
              <Icone className="size-[18px]" aria-hidden />
            </div>
            <h1 className="m-0 text-[22px] font-semibold tracking-[-0.03em]">{pagina.nome}</h1>
            <nav aria-label="Trilha" className="ml-auto hidden items-center gap-1.5 text-[13px] text-muted-foreground sm:flex">
              <Link href="/" className="inline-flex items-center gap-1.5 hover:text-foreground"><House className="size-3.5" aria-hidden /> Principal</Link>
              {rota !== '/' && <><ChevronRight className="size-3.5" aria-hidden /><span className="text-foreground">{pagina.nome}</span></>}
            </nav>
          </div>
        </header>
        <main className="mx-auto max-w-[1240px] px-4 py-6 sm:px-6 sm:py-8">{children}</main>
      </div>
      <Confirmacao />
    </div>
  );
}
