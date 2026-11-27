// Avisos no grupo do Telegram (bot criado no @BotFather). Só envia. Chaves só no .env: TELEGRAM_TOKEN e TELEGRAM_CHAT_ID.

export const telegramConfigurado = () => Boolean(process.env.TELEGRAM_TOKEN && process.env.TELEGRAM_CHAT_ID);

export async function enviarTelegram(texto: string) {
  const { TELEGRAM_TOKEN, TELEGRAM_CHAT_ID, TELEGRAM_URL = 'https://api.telegram.org' } = process.env;
  if (!TELEGRAM_TOKEN || !TELEGRAM_CHAT_ID) throw new Error('Telegram não configurado: falta TELEGRAM_TOKEN e TELEGRAM_CHAT_ID no .env do servidor.');
  // O endereço tem o token: os erros nunca o repetem
  const r = await fetch(`${TELEGRAM_URL}/bot${TELEGRAM_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: TELEGRAM_CHAT_ID, text: texto, disable_web_page_preview: true }),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => { throw new Error('Telegram: sem conexão com o servidor do Telegram.'); });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) throw new Error(`Telegram: ${j.description ?? `erro ${r.status}`}`);
}
