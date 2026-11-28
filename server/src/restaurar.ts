// Restaura uma cópia de segurança no lugar do banco vazio. Uso (na pasta server/, com o servidor FECHADO):
//   npm run restaurar -- "H:\Meu Drive\...\copias\superajudante-3.sqlite"
import { restaurarBanco } from './backup.ts';

const copia = process.argv[2];
if (!copia) {
  console.error('Diga qual cópia restaurar. Exemplo: npm run restaurar -- copias/superajudante-3.sqlite');
  process.exit(1);
}
const destino = process.env.BANCO ?? 'superajudante.sqlite';
try {
  await restaurarBanco(copia, destino);
  console.log(`Banco restaurado de ${copia} em ${destino}. Agora abra o servidor.`);
} catch (e: any) {
  console.error(`Não foi possível restaurar: ${e.message}`);
  process.exitCode = 1;
}
