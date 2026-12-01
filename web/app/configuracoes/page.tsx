'use client';
import { useEffect, useState } from 'react';
import { Check, KeyRound, Plug, RefreshCw, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardTitle, Erro, Vazio } from '@/components/ui/card';
import { DateInput } from '@/components/ui/date-input';
import { Field } from '@/components/ui/input';
import { Imagens, type Imagem } from '@/components/imagens';
import { Situacao } from '@/components/situacao';
import { api } from '@/lib/api';

type Config = { tuya: boolean; telegram: boolean; tuya_expira_em: string | null };
type Tomada = { id: string; nome: string; online: boolean; totem: string | null };

const diasAte = (d: string) => Math.round((Date.parse(d + 'T00:00:00-03:00') - Date.parse(new Date(Date.now() - 3 * 36e5).toISOString().slice(0, 10) + 'T00:00:00-03:00')) / 864e5);

export default function Configuracoes() {
  const [config, setConfig] = useState<Config | null>(null);
  const [vence, setVence] = useState('');
  const [tomadas, setTomadas] = useState<Tomada[] | null>(null);
  const [ocupado, setOcupado] = useState('');
  const [aviso, setAviso] = useState('');
  const [erro, setErro] = useState('');
  const [imagens, setImagens] = useState<Imagem[]>([]);
  const recarregarImagens = () => { api<Imagem[]>('/admin/imagens').then(setImagens).catch((e) => setErro(e.message)); };

  useEffect(recarregarImagens, []);
  useEffect(() => {
    api<Config>('/admin/config').then((c) => { setConfig(c); setVence(c.tuya_expira_em ?? ''); }).catch((e) => setErro(e.message));
  }, []);

  async function tentar(qual: string, fn: () => Promise<unknown>, ok?: string) {
    setErro('');
    setAviso('');
    setOcupado(qual);
    try {
      await fn();
      if (ok) setAviso(ok);
    } catch (e: any) {
      setErro(e.message);
    } finally {
      setOcupado('');
    }
  }

  const salvarVencimento = (e: React.FormEvent) => {
    e.preventDefault();
    tentar('vence', async () => {
      await api('/admin/config', { method: 'PUT', json: { tuya_expira_em: vence || null } });
      setConfig({ ...config!, tuya_expira_em: vence || null });
    }, vence ? 'Vencimento salvo. O aviso no Telegram sai todo dia nos últimos 15 dias.' : 'Vencimento apagado: sem aviso no Telegram.');
  };
  const dias = config?.tuya_expira_em ? diasAte(config.tuya_expira_em) : null;

  return (
    <div className="grid gap-4">
      <Erro>{erro}</Erro>
      {aviso && <span role="status" className="inline-flex items-center gap-1.5 text-[13px] text-emerald-700 dark:text-emerald-300"><Check className="size-3.5" aria-hidden />{aviso}</span>}

      {config && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle>Tuya (tomadas)</CardTitle>
              <Situacao tom={config.tuya ? 'verde' : 'vermelho'}>{config.tuya ? 'Configurada' : 'Falta TUYA_ID e TUYA_SEGREDO no .env'}</Situacao>
            </div>
            <CardDescription className="mt-1">
              A conta de desenvolvedor da Tuya vence de tempos em tempos e precisa ser estendida em platform.tuya.com. Com a data aqui, o Telegram avisa nos últimos 15 dias.
            </CardDescription>
            <form onSubmit={salvarVencimento} className="mt-4 grid gap-3 sm:grid-cols-[200px_auto] sm:items-end">
              <Field label="Vencimento da conta"><DateInput value={vence} onChange={(e) => setVence(e.target.value)} /></Field>
              <div><Button type="submit" variant="outline" disabled={ocupado === 'vence' || vence === (config.tuya_expira_em ?? '')}><KeyRound /> Salvar</Button></div>
            </form>
            {dias !== null && (
              <p className={`mb-0 mt-3 text-[13px] ${dias <= 15 ? 'font-medium text-rose-600 dark:text-rose-400' : 'text-muted-foreground'}`}>
                {dias > 1 ? `Vence em ${dias} dias.` : dias === 1 ? 'Vence amanhã.' : dias === 0 ? 'Vence hoje.' : 'Já venceu: as tomadas param de responder ao painel até estender.'}
              </p>
            )}
          </Card>

          <Card>
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle>Telegram (alertas)</CardTitle>
              <Situacao tom={config.telegram ? 'verde' : 'vermelho'}>{config.telegram ? 'Configurado' : 'Falta TELEGRAM_TOKEN e TELEGRAM_CHAT_ID no .env'}</Situacao>
            </div>
            <CardDescription className="mt-1">
              Os alertas de totem offline, desligado ou sem consumo vão para o grupo do Telegram. Mande um teste para conferir se chegam.
            </CardDescription>
            <Button className="mt-4" variant="outline" disabled={!config.telegram || ocupado === 'telegram'}
              onClick={() => tentar('telegram', () => api('/admin/config/telegram-teste', { method: 'POST' }), 'Mensagem enviada. Confira o grupo do Telegram.')}>
              <Send /> Enviar mensagem de teste
            </Button>
          </Card>
        </div>
      )}

      {config?.tuya && (
        <Card className="overflow-hidden p-0 sm:p-0">
          <div className="flex flex-wrap items-center gap-2 border-b border-border px-5 py-4 sm:px-6">
            <div className="min-w-0">
              <CardTitle>Tomadas da conta</CardTitle>
              <CardDescription className="mt-0.5">As tomadas do Smart Life ligadas à conta da Tuya. Para usar uma, escolha na página do totem.</CardDescription>
            </div>
            <Button className="ml-auto" variant="outline" size="sm" disabled={ocupado === 'tomadas'}
              onClick={() => tentar('tomadas', async () => setTomadas(await api<Tomada[]>('/admin/tomadas')))}>
              <RefreshCw /> {tomadas ? 'Buscar de novo' : 'Buscar tomadas'}
            </Button>
          </div>
          {tomadas && (!tomadas.length
            ? <Vazio icone={<Plug />} titulo="Nenhuma tomada na conta">Pareie as tomadas no app Smart Life com a mesma conta ligada ao projeto da Tuya.</Vazio>
            : (
              <ul className="m-0 list-none divide-y divide-border p-0">
                {[...tomadas].sort((a, b) => Number(!!a.totem) - Number(!!b.totem) || a.nome.localeCompare(b.nome, 'pt-BR')).map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-5 py-3 sm:px-6">
                    <Plug className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="min-w-0 truncate text-sm font-medium">{t.nome}</span>
                    <span className="ml-auto flex flex-wrap gap-1.5">
                      <Situacao tom={t.online ? 'verde' : 'vermelho'}>{t.online ? 'Online' : 'Sem conexão'}</Situacao>
                      <Situacao tom="cinza">{t.totem ? `No totem ${t.totem}` : 'Livre'}</Situacao>
                    </span>
                  </li>
                ))}
              </ul>
            ))}
        </Card>
      )}

      <Card>
        <CardTitle>Imagem do relatório</CardTitle>
        <CardDescription className="mt-1">
          Vão em todo prompt do Google Flow, de todos os clientes: o mascote da Santa Carga e uma arte pronta como referência de estilo. O logo de cada cliente fica na página dele, em Relatórios.
        </CardDescription>
        <div className="mt-4"><Imagens tipos={['mascote', 'referencia']} imagens={imagens} onMudou={recarregarImagens} /></div>
      </Card>
    </div>
  );
}
