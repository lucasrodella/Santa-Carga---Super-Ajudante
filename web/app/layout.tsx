import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import Moldura from './moldura';
import './globals.css';

const sans = Geist({ subsets: ['latin'], variable: '--font-geist-sans' });
const mono = Geist_Mono({ subsets: ['latin'], variable: '--font-geist-mono' });

export const metadata: Metadata = { title: 'Super Ajudante' };

// Aplica o tema salvo antes de pintar a tela (evita piscar claro→escuro)
const tema = `try{if(localStorage.getItem('tema')==='escuro')document.documentElement.classList.add('dark')}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={`${sans.variable} ${mono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: tema }} />
      </head>
      <body>
        <Moldura>{children}</Moldura>
      </body>
    </html>
  );
}
