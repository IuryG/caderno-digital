// Busca em todos os cadernos: o índice, a busca por palavra e a resposta da IA.
//
// A resposta da IA é tratada como não confiável: um código de bloco inventado
// não pode virar um link que leva a lugar nenhum.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  textoDoBloco, indexar, termosDe, buscarTexto, trechoEmVolta,
  montarPedidoBusca, lerRespostaBusca, MAX_REFERENCIAS,
} from '../src/busca.js';

const CADERNOS = [
  { id: 'c1', name: 'Escola', materias: [{ id: 'm1', name: 'Biologia' }, { id: 'm2', name: 'História' }] },
  { id: 'c2', name: 'Cursinho', materias: [{ id: 'm3', name: 'Química' }] },
];
const NOTAS = {
  m1: [
    { id: 1, type: 'text', name: 'Organelas', content: 'A <b>mitocôndria</b> produz ATP pela respiração celular.' },
    { id: 2, type: 'sticky', content: 'Revisar fotossíntese no cloroplasto' },
    { id: 3, type: 'flashcard', front: 'O que faz o ribossomo?', back: 'Sintetiza proteínas' },
    { id: 4, type: 'text', content: '' },
  ],
  m2: [
    { id: 5, type: 'timeline', titulo: 'Brasil', trechos: [], marcos: [{ id: 'a', pos: 0.1, titulo: '1822', texto: 'Independência' }] },
    { id: 6, type: 'pdf', nome: 'apostila.pdf', anotacoes: [{ tipo: 'comentario', pagina: 3, texto: 'mitocôndria cai na prova' }, { tipo: 'destaque', pagina: 1 }] },
  ],
  m3: [
    { id: 7, type: 'table', rowIds: ['r1', 'r2'], colIds: ['a', 'b'], cellContent: { 'r1-a': 'Ácido', 'r1-b': 'pH < 7', 'r2-a': '', 'r2-b': '' } },
  ],
};
const blocos = indexar(CADERNOS, (id) => NOTAS[id]);

test('o índice tem todo bloco com texto, de todos os cadernos, e pula os vazios', () => {
  assert.equal(blocos.length, 6);
  assert.deepEqual(blocos.map((b) => b.ref), ['b1', 'b2', 'b3', 'b4', 'b5', 'b6']);
  const pdf = blocos.find((b) => b.tipo === 'pdf');
  assert.equal(pdf.texto, 'PDF apostila.pdf\nComentário na página 3: mitocôndria cai na prova', 'do PDF entram o nome e os comentários');
  assert.equal(blocos.find((b) => b.tipo === 'table').texto, 'Ácido | pH < 7', 'linha vazia da tabela fica de fora');
  assert.equal(textoDoBloco(NOTAS.m1[2]), 'Pergunta: O que faz o ribossomo?\nResposta: Sintetiza proteínas');
  assert.equal(blocos[0].materiaNome, 'Biologia');
  assert.equal(blocos[5].cadernoNome, 'Cursinho');
});

test('busca por palavra ignora acento e maiúscula e exige todas as palavras', () => {
  assert.deepEqual(termosDe('Mitocôndria  ATP!'), ['mitocondria', 'atp']);
  assert.deepEqual(termosDe('Onde foi que eu anotei sobre a mitocôndria?'), ['mitocondria'], 'pergunta em linguagem natural vira as palavras que importam');
  assert.deepEqual(buscarTexto(blocos, 'o que eu escrevi sobre fotossíntese?').map((x) => x.bloco.noteId), [2]);
  const r = buscarTexto(blocos, 'mitocondria');
  assert.deepEqual(r.map((x) => x.bloco.noteId), [1, 6], 'acha no texto e no comentário do PDF');
  assert.deepEqual(buscarTexto(blocos, 'mitocôndria prova').map((x) => x.bloco.noteId), [6], 'as duas palavras juntas só no PDF');
  assert.deepEqual(buscarTexto(blocos, 'INDEPENDENCIA').map((x) => x.bloco.tipo), ['timeline']);
  assert.deepEqual(buscarTexto(blocos, 'a'), [], 'uma letra só não busca nada');
});

test('o trecho mostra o pedaço em volta da palavra', () => {
  const longo = `${'palavra '.repeat(30)}aqui está a fotossíntese explicada ${'fim '.repeat(30)}`;
  const t = trechoEmVolta(longo, termosDe('fotossintese'), 20);
  assert.ok(t.startsWith('…') && t.endsWith('…'));
  assert.ok(t.includes('fotossíntese'));
});

test('o pedido leva cada bloco com código e de onde ele é', () => {
  const { pedido, cortado, usados } = montarPedidoBusca('onde anotei sobre ATP?', blocos);
  assert.equal(cortado, false);
  assert.equal(usados, 6);
  assert.match(pedido, /"onde anotei sobre ATP\?"/);
  assert.match(pedido, /\[b1\] Escola › Biologia · Texto\nOrganelas:\nA mitocôndria produz ATP/);
  assert.match(pedido, /Responda SÓ com base no material/);
  const curto = montarPedidoBusca('x', blocos, 120);
  assert.equal(curto.cortado, true, 'passou do limite: corta em bloco inteiro e avisa');
  assert.ok(curto.usados < 6);
});

test('resposta da IA: códigos inventados e repetidos não passam', () => {
  const bruto = JSON.stringify({
    resposta: '  Você anotou em Biologia.  ',
    blocos: [
      { id: 'b1', motivo: 'texto sobre a mitocôndria' },
      { id: '[b5]', motivo: 'comentário no PDF' },
      { id: 'b99', motivo: 'inventado' },
      { id: 'b1', motivo: 'repetido' },
    ],
  });
  const r = lerRespostaBusca(bruto, blocos);
  assert.equal(r.resposta, 'Você anotou em Biologia.');
  assert.deepEqual(r.referencias.map((x) => x.bloco.noteId), [1, 6]);
  assert.equal(r.referencias[1].motivo, 'comentário no PDF');
  assert.throws(() => lerRespostaBusca('não é json', blocos), /formato inesperado/);
  assert.throws(() => lerRespostaBusca({ blocos: [] }, blocos), /formato inesperado/);
  const muitos = { resposta: 'ok', blocos: blocos.map((b) => ({ id: b.ref })).concat(blocos.map((b) => ({ id: b.ref }))) };
  assert.ok(lerRespostaBusca(muitos, [...blocos, ...blocos.map((b, i) => ({ ...b, ref: `x${i}` }))]).referencias.length <= MAX_REFERENCIAS);
});
