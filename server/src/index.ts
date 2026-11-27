import { criarApp } from './app.ts';

if (process.env.DB_EMBUTIDO === '1') await (await import('./db-dev.ts')).iniciarBancoDev();

const app = await criarApp();
await app.listen({
  // Só no próprio PC: quem leva o painel aos celulares é o `tailscale serve`
  port: Number(process.env.PORT ?? 2222), host: process.env.HOST ?? '127.0.0.1',
  listenTextResolver: (endereco) => `Servidor no ar em ${endereco}`, // padrão do Fastify é em inglês
});
