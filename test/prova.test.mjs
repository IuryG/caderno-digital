// Prova com IA: material, conferência das questões, correção e histórico.
//
// O peso está na conferência: uma questão com gabarito errado é pior que
// questão nenhuma — o aluno decora o erro. Por isso a IA é tratada como fonte
// não confiável e cada regra de descarte tem um teste.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  montarMaterial, montarPedidoProva, extrasPara, trechoNoMaterial, sortearOrdem, lerQuestoes,
  segundosRestantes, formatarRelogio, corrigir, finalizarProva, guardarNoHistorico,
  enunciadosRecentes, resumoDasProvas, questaoParaCartao, N_ALTERNATIVAS,
} from '../src/prova.js';

const MATERIAS = [
  { codigo: 'M1', id: 'mat-1', nome: 'Direito Penal Militar' },
  { codigo: 'M2', id: 'mat-2', nome: 'Constituição' },
];
const MATERIAL = montarMaterial([
  { ...MATERIAS[0], blocos: ['Crime consumado: quando nele se reúnem todos os elementos de sua definição legal.', 'Tentativa: iniciada a execução, não se consuma por circunstâncias alheias à vontade do agente.'] },
  { ...MATERIAS[1], blocos: ['A segurança pública é dever do Estado, direito e responsabilidade de todos.'] },
]);

const questao = (extra = {}) => ({
  materia: 'M1', assunto: 'Consumação', dificuldade: 'facil',
  enunciado: 'Quando o crime se diz consumado?',
  alternativas: [
    'Quando nele se reúnem todos os elementos de sua definição legal',
    'Quando o agente apenas planeja o crime',
    'Quando a execução é interrompida pela polícia',
    'Quando o agente desiste voluntariamente',
    'Quando a vítima perdoa o agente',
  ],
  correta: 0,
  trecho: 'quando nele se reúnem todos os elementos de sua definição legal',
  explicacao: 'É a definição de crime consumado.',
  ...extra,
});
const ler = (lista, opcoes = {}) => lerQuestoes(JSON.stringify({ questoes: lista }), { quantidade: 10, materias: MATERIAS, material: MATERIAL.texto, aleatorio: () => 0.5, ...opcoes });

test('material: cada matéria entra com o código e ninguém engole o limite', () => {
  assert.match(MATERIAL.texto, /### \[M1\] Direito Penal Militar\nCrime consumado/);
  assert.match(MATERIAL.texto, /### \[M2\] Constituição\nA segurança pública/);
  assert.equal(MATERIAL.cortado, false);

  const grande = 'x'.repeat(900);
  const pequeno = 'y'.repeat(100);
  const r = montarMaterial([
    { codigo: 'M1', nome: 'A', blocos: [grande] },
    { codigo: 'M2', nome: 'B', blocos: [pequeno] },
    { codigo: 'M3', nome: 'C', blocos: [grande] },
  ], 1000);
  assert.equal(r.cortado, true);
  assert.equal((r.texto.match(/y/g) || []).length, 100, 'a matéria pequena entra inteira');
  assert.equal((r.texto.match(/x/g) || []).length, 900, 'o que a pequena não usou é dividido entre as grandes');
  assert.ok(r.texto.includes('[M3]'), 'a última matéria não fica de fora');

  assert.equal(montarMaterial([{ codigo: 'M1', nome: 'A', blocos: ['  '] }]).vazio, true);
});

test('pedido: pede um pouco a mais, com as regras e o material cercado', () => {
  assert.equal(extrasPara(10), 3);
  assert.equal(extrasPara(20), 4);
  const p = montarPedidoProva({ quantidade: 10, dificuldade: 'dificil', materias: MATERIAS, material: MATERIAL, existentes: ['Questão já feita?'] });
  assert.match(p, /prova de 13 questões/);
  assert.match(p, /\[M1\] Direito Penal Militar, \[M2\] Constituição/);
  assert.match(p, /exatamente 5 alternativas/);
  assert.match(p, /A certa NÃO pode ser a mais longa/, 'alternativa certa mais longa entrega a resposta (visto na 1ª prova real)');
  assert.match(p, /DIFÍCEIS: cobram aplicar o conteúdo a um caso concreto/);
  assert.match(p, /Use SOMENTE o que está no material/);
  assert.match(p, /• Questão já feita\?/);
  assert.match(p, /<<<\n### \[M1\]/);
});

test('trecho: aceita pontuação e acento diferentes; recusa o que não está no material', () => {
  const plano = 'crime consumado quando nele se reunem todos os elementos de sua definicao legal';
  assert.equal(trechoNoMaterial('Quando nele se reúnem, todos os elementos de sua definição legal.', plano), true);
  assert.equal(trechoNoMaterial('O crime impossível não é punido pela lei penal militar', plano), false);
  assert.equal(trechoNoMaterial('legal', plano), false, 'curto demais não prova nada');
});

test('questão boa passa, com as alternativas sorteadas e o gabarito acompanhando', () => {
  const { questoes, descartadas } = ler([questao()], { aleatorio: () => 0 });
  assert.equal(descartadas, 0);
  const q = questoes[0];
  assert.equal(q.alternativas.length, N_ALTERNATIVAS);
  assert.equal(q.alternativas[q.correta], 'Quando nele se reúnem todos os elementos de sua definição legal', 'a certa continua certa depois de embaralhar');
  assert.notEqual(q.correta, 0, 'a ordem foi trocada');
  assert.equal(q.materiaId, 'mat-1');
  assert.equal(q.materiaNome, 'Direito Penal Militar');
  assert.equal(q.dificuldade, 'facil');
});

test('sorteio: a certa cai em todas as posições, não sempre na mesma', () => {
  let semente = 1;
  const aleatorio = () => { semente = (semente * 16807) % 2147483647; return (semente - 1) / 2147483646; };
  const posicoes = new Set();
  for (let i = 0; i < 60; i++) posicoes.add(sortearOrdem(5, aleatorio).indexOf(0));
  assert.equal(posicoes.size, 5);
});

test('descarta: trecho inventado, alternativas ruins, gabarito fora, matéria desconhecida, repetida', () => {
  const ruins = [
    questao({ trecho: 'O código prevê pena de morte em tempo de guerra para traição' }),
    questao({ alternativas: ['a', 'b', 'c', 'd'] }),
    questao({ alternativas: ['Sim', 'Não', 'Talvez', 'Todas as anteriores', 'Nunca'] }),
    questao({ alternativas: ['Igual', 'igual!', 'Outra', 'Mais uma', 'Última'] }),
    questao({ correta: 5 }),
    questao({ correta: 'dois' }),
    questao({ materia: 'M9' }),
  ];
  const { questoes, motivos } = ler([questao(), ...ruins, questao()]);
  assert.equal(questoes.length, 1, 'só a primeira passa; a última é repetida');
  assert.deepEqual(motivos, { formato: 2, alternativas: 3, materia: 1, trecho: 1, repetida: 1 });
});

test('matéria pelo nome também vale; com uma matéria só, não precisa de código', () => {
  assert.equal(ler([questao({ materia: 'constituição', trecho: 'A segurança pública é dever do Estado' })]).questoes[0].materiaId, 'mat-2');
  const uma = lerQuestoes({ questoes: [questao({ materia: '' })] }, { quantidade: 5, materias: [MATERIAS[0]], material: MATERIAL.texto });
  assert.equal(uma.questoes.length, 1);
});

test('para na quantidade pedida e não repete questão de prova anterior', () => {
  const muitas = Array.from({ length: 8 }, (_, i) => questao({ enunciado: `Pergunta ${i}?` }));
  assert.equal(ler(muitas, { quantidade: 5 }).questoes.length, 5);
  assert.equal(ler([questao()], { existentes: ['Quando o crime se diz consumado'] }).questoes.length, 0);
  assert.throws(() => lerQuestoes('não é json', { materias: MATERIAS, material: '' }), /formato inesperado/);
});

test('cronômetro: conta pelo relógio, não por tique (janela escondida não atrasa)', () => {
  const prova = { inicio: 1_000_000, limiteSeg: 900 };
  assert.equal(segundosRestantes(prova, 1_000_000 + 60_000), 840);
  assert.equal(segundosRestantes(prova, 1_000_000 + 2_000_000), 0, 'nunca negativo');
  assert.equal(formatarRelogio(905), '15:05');
  assert.equal(formatarRelogio(3725), '1:02:05');
});

test('correção: sem resposta conta como erro; piores assuntos primeiro', () => {
  const qs = [
    { materiaId: 'a', materiaNome: 'A', assunto: 'Tentativa', correta: 1 },
    { materiaId: 'a', materiaNome: 'A', assunto: 'Tentativa', correta: 2 },
    { materiaId: 'a', materiaNome: 'A', assunto: 'Consumação', correta: 0 },
    { materiaId: 'b', materiaNome: 'B', assunto: 'Segurança', correta: 3 },
  ];
  const r = corrigir(qs, [1, 0, 0, null]);
  assert.equal(r.acertos, 2);
  assert.equal(r.respondidas, 3);
  assert.equal(r.pct, 50);
  assert.deepEqual(r.porMateria.map((m) => `${m.nome} ${m.acertos}/${m.total}`), ['A 2/3', 'B 0/1']);
  assert.deepEqual(r.porAssunto.map((a) => a.assunto), ['Segurança', 'Tentativa', 'Consumação']);
});

test('finalizar e guardar: tempo gasto limitado ao tempo da prova, a mais nova primeiro', () => {
  const andamento = { id: 'p2', inicio: 0, limiteSeg: 600, questoes: [{ materiaId: 'a', materiaNome: 'A', assunto: 'x', correta: 0 }], respostas: [0] };
  const fim = finalizarProva(andamento, 900_000, true);
  assert.equal(fim.gastoSeg, 600);
  assert.equal(fim.encerradaPorTempo, true);
  assert.equal(fim.pct, 100);
  assert.deepEqual(fim.porMateria, [{ materiaId: 'a', nome: 'A', acertos: 1, total: 1 }], 'o resumo por matéria fica guardado');
  const dados = guardarNoHistorico({ provas: [{ id: 'p1' }], emAndamento: andamento }, fim, 1);
  assert.deepEqual(dados.provas.map((p) => p.id), ['p2'], 'respeita o limite guardado');
  assert.equal(dados.emAndamento, null);
});

test('histórico: as mais antigas perdem as questões, mas não a nota nem o resumo', () => {
  const antigas = Array.from({ length: 3 }, (_, i) => ({ id: `p${i}`, pct: 50, porMateria: [{ materiaId: 'a', acertos: 1, total: 2 }], questoes: [{}], respostas: [0], marcadas: [] }));
  const nova = { id: 'nova', pct: 80, questoes: [{}], respostas: [0] };
  const dados = guardarNoHistorico({ provas: antigas }, nova, 300, 2);
  assert.deepEqual(dados.provas.map((p) => !!p.questoes), [true, true, false, false]);
  assert.equal(dados.provas[3].resumida, true);
  assert.equal(dados.provas[3].pct, 50);
  assert.deepEqual(dados.provas[3].porMateria, [{ materiaId: 'a', acertos: 1, total: 2 }]);
  assert.equal(dados.provas[3].respostas, undefined);
});

test('Desempenho: média das 5 últimas, série em ordem e acerto por matéria; sem provas, nada de 0%', () => {
  assert.deepEqual(resumoDasProvas([]), { total: 0, mediaRecente: null, serie: [], porMateria: [] });
  const prova = (id, inicio, pct, certaA, certaB) => ({
    id, inicio, pct, acertos: certaA + certaB, total: 2,
    porMateria: [{ materiaId: 'a', nome: 'Penal', acertos: certaA, total: 1 }, { materiaId: 'b', nome: 'CF', acertos: certaB, total: 1 }],
  });
  const provas = [prova('p3', 30, 100, 1, 1), prova('p1', 10, 0, 0, 0), prova('p2', 20, 50, 1, 0)];
  const r = resumoDasProvas(provas, (id) => (id === 'a' ? 'Direito Penal Militar' : null));
  assert.equal(r.total, 3);
  assert.equal(r.mediaRecente, 50);
  assert.deepEqual(r.serie.map((s) => s.id), ['p1', 'p2', 'p3']);
  assert.deepEqual(r.porMateria.map((m) => `${m.nome} ${m.acertos}/${m.total}`), ['CF 1/3', 'Direito Penal Militar 2/3']);
});

test('enunciados recentes só das matérias escolhidas; questão vira cartão com o gabarito no verso', () => {
  const provas = [{ questoes: [{ materiaId: 'a', enunciado: 'Q1?' }, { materiaId: 'b', enunciado: 'Q2?' }] }];
  assert.deepEqual(enunciadosRecentes(provas, ['b']), ['Q2?']);
  const c = questaoParaCartao({ enunciado: 'Quando?', alternativas: ['um', 'dois', 'três', 'quatro', 'cinco'], correta: 2, explicacao: 'Porque sim.' });
  assert.equal(c.frente, 'Quando?\n\nA) um\nB) dois\nC) três\nD) quatro\nE) cinco');
  assert.equal(c.verso, 'Resposta: C) três\n\nPorque sim.');
});
