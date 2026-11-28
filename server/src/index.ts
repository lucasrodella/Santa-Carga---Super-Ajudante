import { pastaPronta } from './banco.ts';
import { criarApp } from './app.ts';

// O banco fica no Google Drive, que só monta depois do logon: espera a pasta aparecer
const banco = process.env.BANCO ?? 'superajudante.sqlite';
while (!pastaPronta(banco)) {
  console.warn(`Pasta do banco ainda não está disponível (${banco}). O Google Drive já abriu? Tentando de novo em 10 s.`);
  await new Promise((ok) => setTimeout(ok, 10_000));
}

const app = await criarApp();
await app.listen({
  // Só no próprio PC: quem leva o painel aos celulares é o `tailscale serve`
  port: Number(process.env.PORT ?? 2222), host: process.env.HOST ?? '127.0.0.1',
  listenTextResolver: (endereco) => `Servidor no ar em ${endereco} (banco: ${banco})`, // padrão do Fastify é em inglês
});
// Ctrl+C: fecha o banco antes de sair (nada fica pela metade)
for (const sinal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.once(sinal, () => app.close().finally(() => process.exit(0)));
