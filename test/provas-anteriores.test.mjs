// Provas anteriores: questões reais tiradas do PDF da prova, com a resposta do
// PDF do gabarito. Aqui o pior erro é uma resposta trocada (o aluno decora o
// erro) ou uma questão "copiada" que não está no PDF — cada regra de descarte
// tem um teste.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  nomeDoArquivo, limparTextoPdf, dividirEmPartes, estaNoTexto, lerParte, juntarPartes,
  normalizarResposta, lerGabarito, aplicarGabarito, montarBanco, sortearQuestoesReais,
  questoesFeitas, questoesDisponiveis, lerExplicacao, emParalelo, montarPedidoQuestoes,
  montarPedidoGabarito, montarPedidoExplicacao, rotuloTabela,
} from '../src/provas-anteriores.js';
import { guardarNoHistorico, questaoParaCartao, corrigir } from '../src/prova.js';

const PAGINA_1 = `CONCURSO PÚBLICO – POLÍCIA MILITAR
CARGO: SOLDADO PM – TIPO 1 – BRANCA
LÍNGUA PORTUGUESA
Leia o texto a seguir para responder às questões 1 e 2.
A segurança pública é dever do Estado, direito e responsabilidade de todos, e é exercida para a preservação da ordem pública.
1. De acordo com o texto, a segurança pública é
(A) dever do Estado.
(B) dever exclusivo da polícia.
(C) direito apenas dos cidadãos.
(D) responsabilidade dos municípios.
(E) tarefa das Forças Armadas.
2. No trecho "é exercida para a preservação", a palavra "preservação" é um
(A) verbo.
(B) substantivo.
(C) adjetivo.
(D) advérbio.
(E) pronome.`;

const PAGINA_2 = `MATEMÁTICA
3. Um soldado percorreu 12 km em 2 horas. Mantida a velocidade, em 5 horas ele percorrerá
(A) 24 km.
(B) 30 km.
(C) 36 km.
(D) 40 km.
(E) 60 km.
4. Observe o gráfico abaixo e assinale a alternativa correta.
(A) 10
(B) 20
(C) 30
(D) 40
(E) 50`;

const PAGINAS = [{ pagina: 1, texto: PAGINA_1 }, { pagina: 2, texto: PAGINA_2 }];

const q1 = {
  numero: 1, disciplina: 'Língua Portuguesa', assunto: 'Interpretação de texto', figura: false,
  enunciado: 'De acordo com o texto, a segurança pública é',
  alternativas: ['dever do Estado.', 'dever exclusivo da polícia.', 'direito apenas dos cidadãos.', 'responsabilidade dos municípios.', 'tarefa das Forças Armadas.'],
};
const q2 = {
  numero: 2, disciplina: 'Língua Portuguesa', assunto: 'Classes de palavras', figura: false,
  enunciado: 'No trecho "é exercida para a preservação", a palavra "preservação" é um',
  alternativas: ['verbo.', 'substantivo.', 'adjetivo.', 'advérbio.', 'pronome.'],
};
const q3 = {
  numero: 3, disciplina: 'Matemática', assunto: 'Regra de três', figura: false,
  enunciado: 'Um soldado percorreu 12 km em 2 horas. Mantida a velocidade, em 5 horas ele percorrerá',
  alternativas: ['24 km.', '30 km.', '36 km.', '40 km.', '60 km.'],
};
const q4 = {
  numero: 4, disciplina: 'Matemática', assunto: 'Gráficos', figura: true,
  enunciado: 'Observe o gráfico abaixo e assinale a alternativa correta.',
  alternativas: ['10', '20', '30', '40', '50'],
};
const TEXTO_1 = {
  de: 1, ate: 2,
  texto: 'A segurança pública é dever do Estado, direito e responsabilidade de todos, e é exercida para a preservação da ordem pública.',
};

const partes = () => dividirEmPartes(PAGINAS, 1);

test('nome sugerido a partir do arquivo', () => {
  assert.equal(nomeDoArquivo('PM-RO 2022 - prova.pdf'), 'PM-RO 2022');
  assert.equal(nomeDoArquivo('pm_ro_2022.pdf'), 'pm ro 2022');
  assert.equal(nomeDoArquivo('Soldado PMRR Caderno de Questões.PDF'), 'Soldado PMRR');
});

test('palavra quebrada no fim da linha volta a ser uma só', () => {
  assert.equal(limparTextoPdf('a consti-\ntuição  federal'), 'a constituição federal');
  // hífen de verdade com maiúscula depois fica
  assert.equal(limparTextoPdf('PM-\nRO'), 'PM-\nRO');
});

test('partes de N páginas, cada uma com a página seguinte para completar', () => {
  const p = dividirEmPartes([...PAGINAS, { pagina: 3, texto: '' }, { pagina: 4, texto: 'fim' }], 2);
  assert.equal(p.length, 2);
  assert.deepEqual([p[0].de, p[0].ate, p[1].de, p[1].ate], [1, 2, 4, 4]);
  assert.match(p[0].texto, /\[página 1\][\s\S]*\[página 2\]/);
  assert.match(p[0].seguinte, /\[página 4\]/);   // a 3 está vazia (escaneada) e é pulada
  assert.equal(p[1].seguinte, '');
});

test('conferência do texto: aceita pontuação, acento e linhas embaralhadas; recusa invenção', () => {
  const plano = 'a seguranca publica e dever do estado direito e responsabilidade de todos';
  assert.ok(estaNoTexto('A segurança pública é dever do Estado', plano));
  assert.ok(estaNoTexto('responsabilidade de todos; dever do Estado, segurança pública', plano));
  assert.ok(estaNoTexto('2', plano));   // curtinho: não dá para conferir sozinho
  assert.ok(!estaNoTexto('dever exclusivo da polícia militar estadual', plano));
  assert.ok(!estaNoTexto('Município', plano));
  assert.ok(!estaNoTexto('', plano));
});

test('uma parte: fica o que bate com o PDF; figura e invenção caem com o motivo', () => {
  const [p1, p2] = partes();
  const r1 = lerParte(JSON.stringify({ capa: { cargo: 'Soldado PM', tipo: 'Tipo 1 – Branca' }, textos: [TEXTO_1], questoes: [q1, q2] }), p1);
  assert.equal(r1.questoes.length, 2);
  assert.equal(r1.textos.length, 1);
  assert.deepEqual(r1.capa, { cargo: 'Soldado PM', tipo: 'Tipo 1 – Branca' });

  const inventada = { ...q3, alternativas: ['24 km.', '30 km.', '36 km.', '48 quilômetros por hora.', '60 km.'] };
  const r2 = lerParte({ capa: {}, textos: [], questoes: [inventada, q4] }, p2);
  assert.equal(r2.questoes.length, 0);
  assert.deepEqual(r2.problemas, [{ numero: 3, motivo: 'texto' }, { numero: 4, motivo: 'figura' }]);
});

test('uma parte: alternativas faltando, repetidas ou demais caem como formato', () => {
  const [p1] = partes();
  const r = lerParte({ capa: {}, textos: [], questoes: [
    { ...q1, alternativas: ['dever do Estado.'] },
    { ...q2, numero: 2, alternativas: ['verbo.', 'verbo.', 'adjetivo.', 'advérbio.', 'pronome.'] },
    { ...q2, numero: 5, alternativas: ['verbo.', 'substantivo.', 'adjetivo.', 'advérbio.', 'pronome.', 'artigo.'] },
    { ...q2, numero: 'dois' },
  ] }, p1);
  assert.equal(r.questoes.length, 0);
  assert.deepEqual(r.problemas.map((x) => [x.numero, x.motivo]), [[1, 'formato'], [2, 'formato'], [5, 'formato']]);
  assert.throws(() => lerParte('não é json', p1), /formato inesperado/);
});

test('texto de apoio inventado cai; o verdadeiro liga às questões do intervalo', () => {
  const [p1, p2] = partes();
  const r1 = lerParte({ capa: {}, textos: [TEXTO_1, { de: 1, ate: 2, texto: 'Um texto que a IA inventou e não está na prova de jeito nenhum.' }], questoes: [q1, q2] }, p1);
  assert.equal(r1.textos.length, 1);
  const r2 = lerParte({ capa: {}, textos: [], questoes: [q3, q4] }, p2);
  const junto = juntarPartes([r1, r2]);
  assert.deepEqual(junto.questoes.map((q) => [q.numero, q.textoId || null]), [[1, 't1'], [2, 't1'], [3, null]]);
  assert.deepEqual(Object.keys(junto.textos), ['t1']);
  assert.equal(junto.textos.t1, TEXTO_1.texto);
});

test('juntar: a questão repetida fica na versão mais completa e o problema de outra parte some', () => {
  const [p1] = partes();
  const a = { questoes: [{ ...q1, alternativas: q1.alternativas.slice(0, 4) }], textos: [], problemas: [{ numero: 2, motivo: 'formato' }], capa: { cargo: '', tipo: '' } };
  const b = { questoes: [q1, q2], textos: [], problemas: [], capa: { cargo: 'Soldado', tipo: '' } };
  const j = juntarPartes([a, b]);
  assert.equal(j.questoes.length, 2);
  assert.equal(j.questoes[0].alternativas.length, 5);
  assert.deepEqual(j.problemas, []);
  assert.equal(j.capa.cargo, 'Soldado');
  assert.ok(p1);
});

test('respostas do gabarito: letra, anulada ou nada', () => {
  assert.equal(normalizarResposta('c'), 'C');
  assert.equal(normalizarResposta('(B)'), 'B');
  assert.equal(normalizarResposta('X'), 'ANULADA');
  assert.equal(normalizarResposta('*'), 'ANULADA');
  assert.equal(normalizarResposta('Anulada'), 'ANULADA');
  assert.equal(normalizarResposta('NULA'), 'ANULADA');
  assert.equal(normalizarResposta('F'), null);
  assert.equal(normalizarResposta(''), null);
  assert.equal(normalizarResposta('Certo'), null);
});

test('gabarito com várias tabelas: a sugerida continua certa mesmo se uma tabela vazia cai', () => {
  const g = lerGabarito({
    tabelas: [
      { cargo: 'Oficial', tipo: '', respostas: [] },
      { cargo: 'Soldado', tipo: 'Tipo 1', respostas: [{ numero: 1, resposta: 'A' }, { numero: 2, resposta: 'b' }, { numero: 3, resposta: 'X' }, { numero: 4, resposta: '?' }] },
      { cargo: 'Soldado', tipo: 'Tipo 2', respostas: [{ numero: 1, resposta: 'C' }] },
    ],
    sugerida: 1, motivo: 'capa diz Tipo 1',
  });
  assert.equal(g.tabelas.length, 2);
  assert.equal(g.sugerida, 0);
  assert.deepEqual(g.tabelas[0].respostas, { 1: 'A', 2: 'B', 3: 'ANULADA' });
  assert.equal(rotuloTabela(g.tabelas[0]), 'Soldado · Tipo 1');
  assert.equal(rotuloTabela({ cargo: '', tipo: '' }), 'Gabarito');
  // uma tabela só: é ela, mesmo sem sugestão
  assert.equal(lerGabarito({ tabelas: [{ cargo: '', tipo: '', respostas: [{ numero: 1, resposta: 'E' }] }], sugerida: -1 }).sugerida, 0);
  assert.throws(() => lerGabarito({ tabelas: [], sugerida: -1 }), /Não achei nenhuma resposta/);
});

test('casar com o gabarito: anulada, fora do gabarito, letra impossível e questão não lida', () => {
  const lidas = {
    questoes: [q1, q2, q3, { ...q3, numero: 5, alternativas: ['1', '2', '3', '4'] }, { ...q3, numero: 6 }].map(({ figura, ...q }) => q),
    problemas: [{ numero: 4, motivo: 'figura' }],
  };
  const tabela = { respostas: { 1: 'A', 2: 'B', 3: 'ANULADA', 4: 'C', 5: 'E', 7: 'D' } };
  const r = aplicarGabarito(lidas, tabela);
  assert.deepEqual(r.questoes.map((q) => [q.numero, q.correta]), [[1, 0], [2, 1]]);
  assert.deepEqual(r.problemas.map((p) => [p.numero, p.motivo]), [
    [3, 'anulada'], [4, 'figura'], [5, 'letra'], [6, 'semGabarito'], [7, 'naoLida'],
  ]);
});

test('banco: índice leve com as disciplinas, documento só com os textos usados', () => {
  const { meta, doc } = montarBanco({
    id: 'b1', nome: 'PM-RO 2022', capa: { cargo: 'Soldado', tipo: 'Tipo 1' }, tabela: { cargo: '', tipo: '' },
    questoes: [{ ...q1, correta: 0, textoId: 't1' }, { ...q3, correta: 2 }],
    textos: { t1: 'texto um', t2: 'texto que nenhuma questão usa' }, agora: 5,
  });
  assert.deepEqual(meta, { id: 'b1', nome: 'PM-RO 2022', importadaEm: 5, cargo: 'Soldado', tipo: 'Tipo 1', total: 2, disciplinas: { 'Língua Portuguesa': 1, Matemática: 1 } });
  assert.deepEqual(doc.textos, { t1: 'texto um' });
});

const BANCOS = [
  { id: 'b1', nome: 'PM-RO 2022', textos: { t1: 'Texto base' }, questoes: [
    { ...q1, correta: 0, textoId: 't1' }, { ...q2, correta: 1, textoId: 't1' }, { ...q3, correta: 2 },
  ] },
  { id: 'b2', nome: 'PM-AC 2023', textos: {}, questoes: [{ ...q3, numero: 10, correta: 1 }] },
];

test('sortear: as nunca feitas primeiro, e na prova ficam na ordem original', () => {
  const feitas = new Map([['b1#1', 100], ['b1#2', 200]]);
  const { questoes, textos } = sortearQuestoesReais({ bancos: BANCOS, quantidade: 3, feitas, aleatorio: () => 0.3 });
  assert.deepEqual(questoes.map((q) => q.id), ['b1#1', 'b1#3', 'b2#10']);   // a b1#2 (feita depois) ficou de fora
  const primeira = questoes[0];
  assert.equal(primeira.textoId, 'b1#t1');
  assert.deepEqual(textos, { 'b1#t1': 'Texto base' });
  assert.deepEqual(primeira.origem, { bancoId: 'b1', nome: 'PM-RO 2022', numero: 1 });
  assert.equal(primeira.materiaNome, 'Língua Portuguesa');
  assert.equal(primeira.materiaId, 'disc:lingua portuguesa');
  assert.deepEqual(primeira.alternativas, q1.alternativas);   // ordem original, sem sortear
});

test('sortear por disciplina e contar o que há', () => {
  const so = new Set(['Matemática']);
  assert.equal(questoesDisponiveis(BANCOS, so), 2);
  assert.equal(questoesDisponiveis(BANCOS, new Set()), 4);
  const { questoes } = sortearQuestoesReais({ bancos: BANCOS, disciplinas: so, quantidade: 10 });
  assert.deepEqual(questoes.map((q) => q.id).sort(), ['b1#3', 'b2#10']);
});

test('questões feitas saem do histórico, com a data mais recente', () => {
  const provas = [
    { inicio: 50, questoes: [{ origem: { bancoId: 'b1', numero: 1 } }, { materiaId: 'x' }] },
    { inicio: 10, questoes: [{ origem: { bancoId: 'b1', numero: 1 } }] },
    { inicio: 20, resumida: true },
  ];
  assert.deepEqual([...questoesFeitas(provas)], [['b1#1', 50]]);
});

test('prova de questões reais: correção por disciplina e histórico sem os textos nas antigas', () => {
  const { questoes, textos } = sortearQuestoesReais({ bancos: BANCOS, quantidade: 4, aleatorio: () => 0.1 });
  const nota = corrigir(questoes, questoes.map((q) => q.correta));
  assert.equal(nota.pct, 100);
  assert.deepEqual(nota.porMateria.map((m) => m.nome).sort(), ['Língua Portuguesa', 'Matemática']);
  let dados = { provas: [] };
  dados = guardarNoHistorico(dados, { id: 'p1', inicio: 1, total: 4, pct: 100, questoes, respostas: [], marcadas: [], textos }, 10, 1);
  dados = guardarNoHistorico(dados, { id: 'p2', inicio: 2, total: 1, pct: 0, questoes: [], respostas: [], marcadas: [], textos: {} }, 10, 1);
  assert.equal(dados.provas[1].id, 'p1');
  assert.equal(dados.provas[1].textos, undefined);
  assert.equal(dados.provas[1].resumida, true);
});

test('flashcard de questão real leva o texto de apoio e a origem', () => {
  const q = { ...q1, correta: 0, explicacao: 'Está no texto.', origem: { bancoId: 'b1', nome: 'PM-RO 2022', numero: 1 } };
  const c = questaoParaCartao(q, 'Texto base curto.');
  assert.match(c.frente, /^Texto base curto\.\n\nDe acordo com o texto/);
  assert.match(c.frente, /\(PM-RO 2022, questão 1\)$/);
  assert.match(c.verso, /^Resposta: A\) dever do Estado\.\n\nEstá no texto\.$/);
  const longo = questaoParaCartao(q, 'x'.repeat(5000));
  assert.ok(longo.frente.length < 2300);
});

test('pedidos: a capa só na primeira parte; o gabarito leva a capa; a explicação, o gabarito oficial', () => {
  const [p1, p2] = partes();
  assert.match(montarPedidoQuestoes(p1), /copie o cargo/);
  assert.match(montarPedidoQuestoes(p2), /Deixe "capa" vazia/);
  assert.match(montarPedidoQuestoes(p1), /TRECHO SEGUINTE/);
  assert.doesNotMatch(montarPedidoQuestoes(p2), /TRECHO SEGUINTE \(/);
  const g = montarPedidoGabarito('1 A 2 B', PAGINA_1);
  assert.match(g, /COMEÇO DA PROVA DO ALUNO\n<<<\nCONCURSO PÚBLICO[\s\S]*TIPO 1 – BRANCA[\s\S]*GABARITO\n<<<\n1 A 2 B\n>>>$/);
  const e = montarPedidoExplicacao({ ...q1, correta: 0, origem: { nome: 'PM-RO 2022', numero: 1 } }, 'Texto base');
  assert.match(e, /gabarito oficial é a letra A/);
  assert.match(e, /Texto de apoio:\nTexto base/);
  assert.match(e, /\(PM-RO 2022, questão 1\)/);
});

test('explicação da IA', () => {
  assert.deepEqual(lerExplicacao('{"explicacao":"Porque sim.","concorda":true}'), { explicacao: 'Porque sim.', concorda: true });
  assert.equal(lerExplicacao({ explicacao: 'Acho que é a B.', concorda: false }).concorda, false);
  assert.throws(() => lerExplicacao({ explicacao: '' }), /não devolveu/);
});

test('em paralelo: respeita o limite e devolve na ordem', async () => {
  let rodando = 0;
  let maximo = 0;
  const r = await emParalelo([30, 10, 20, 5, 1], 2, async (ms, i) => {
    rodando++; maximo = Math.max(maximo, rodando);
    await new Promise((ok) => setTimeout(ok, ms));
    rodando--;
    return i;
  });
  assert.deepEqual(r, [0, 1, 2, 3, 4]);
  assert.equal(maximo, 2);
});
