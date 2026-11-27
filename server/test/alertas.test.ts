// Regras dos alertas do monitor: qual é o problema, quando abrir, lembrar e fechar, e o texto do Telegram.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decidirAlerta, mensagem, problemaDa, type Problema } from '../src/alertas.ts';

const agora = 1_000_000_000_000, min = 60_000;

test('problemaDa: offline, desligada e sem consumo', () => {
  assert.equal(problemaDa({ online: false, ligada: null, potencia_w: null }, 5), 'offline');
  assert.equal(problemaDa({ online: true, ligada: false, potencia_w: 0 }, 5), 'desligada');
  assert.equal(problemaDa({ online: true, ligada: true, potencia_w: 3 }, 5), 'sem_consumo');
  assert.equal(problemaDa({ online: true, ligada: true, potencia_w: 62 }, 5), null);
  assert.equal(problemaDa({ online: true, ligada: true, potencia_w: null }, 5), null); // tomada sem medidor
});

test('decidirAlerta: limiar por tipo, tolerância depois de abrir, lembrete, volta ao normal e fora do horário', () => {
  const d = (problema: Problema | null, problemaMin: number | null, horarioMin: number | null, aberto: { tipo: Problema; avisadoEm: number | null } | null = null) =>
    decidirAlerta({ problema, problemaDesde: problemaMin === null ? null : agora - problemaMin * min, horarioDesde: horarioMin === null ? null : agora - horarioMin * min, aberto, agora });
  const aberto = (tipo: Problema, avisadoMin: number | null) => ({ tipo, avisadoEm: avisadoMin === null ? null : agora - avisadoMin * min });
  assert.equal(d('offline', 9, 30), null);
  assert.equal(d('offline', 10, 30), 'abrir');
  assert.equal(d('offline', 30, 5), null); // o horário abriu há 5 min: ainda na tolerância
  assert.equal(d('desligada', 4, 30), null);
  assert.equal(d('desligada', 5, 30), 'abrir');
  assert.equal(d('sem_consumo', 9, 30), null);
  assert.equal(d('sem_consumo', 10, 30), 'abrir');
  assert.equal(d('offline', 60, null), null); // fora do horário: tomada desligada é o esperado
  assert.equal(d(null, null, 30), null);
  assert.equal(d('offline', 200, 300, aberto('offline', 119)), null);
  assert.equal(d('offline', 200, 300, aberto('offline', 120)), 'lembrar');
  assert.equal(d('offline', 200, 300, aberto('offline', null)), 'lembrar'); // o aviso não saiu (Telegram fora): tenta de novo
  assert.equal(d(null, null, 300, aberto('offline', 30)), 'fechar');
  assert.equal(d('offline', 200, null, aberto('offline', 30)), 'fechar_sem_aviso');
  assert.equal(d('desligada', 5, 300, aberto('offline', 30)), 'abrir'); // problema trocou de tipo
  assert.equal(d('desligada', 2, 300, aberto('offline', 30)), null); // a troca espera o limiar do novo problema
});

test('mensagem: abrir, lembrar e fechar no Telegram', () => {
  const t = { nome: 'Churrascaria Guaíba', id: 4, faixa: '11:00–23:00', limite_w: 5 };
  assert.equal(mensagem('abrir', t, 'offline', 10, 'https://pc.ts.net'),
    '⚠ Churrascaria Guaíba — tomada OFFLINE há 10 min\nDeveria estar ligada (11:00–23:00). Provável: sem energia ou sem Wi‑Fi no local.\nAbrir painel: https://pc.ts.net/totens/totem/?id=4');
  const [l1, l2] = mensagem('abrir', t, 'desligada', 6, 'https://pc.ts.net/').split('\n');
  assert.equal(l1, '⚠ Churrascaria Guaíba — tomada DESLIGADA há 6 min');
  assert.ok(l2.endsWith('Tomada online e DESLIGADA. Alguém desligou no botão ou no app?'), l2);
  const [s1, s2] = mensagem('abrir', t, 'sem_consumo', 12, 'https://pc.ts.net').split('\n');
  assert.equal(s1, '⚠ Churrascaria Guaíba — TV SEM CONSUMO há 12 min');
  assert.ok(s2.endsWith('Tomada ligada, mas a TV não está puxando energia (abaixo de 5 W).'), s2);
  assert.ok(mensagem('lembrar', t, 'offline', 130, 'https://pc.ts.net').startsWith('⏰ Continua: Churrascaria Guaíba — tomada OFFLINE há 130 min\n'));
  assert.equal(mensagem('fechar', t, 'offline', 10, 'https://pc.ts.net'),
    '✅ Churrascaria Guaíba voltou ao normal (problema durou 10 min)\nAbrir painel: https://pc.ts.net/totens/totem/?id=4');
});
