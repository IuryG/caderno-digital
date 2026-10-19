// Linha do tempo: pintar trechos, empilhar anotações e o texto para busca/IA.
//
// O que mais importa aqui é o pintar: é a operação que o aluno repete por
// cima do que já pintou, e um erro nela some com um período ou deixa dois
// trechos um em cima do outro.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  pintarTrecho, normalizarTrechos, trechoEm, corDoMarco, ladoParaNovo,
  posicionarCartoes, textoDaLinhaDoTempo, novaLinhaDoTempo,
  LARGURA_CARTAO, HASTE, BANDA_ROTULOS, FOLGA_NIVEL, ALTURA_PADRAO,
} from '../src/linha-do-tempo.js';

let n = 0;
const id = () => `t${++n}`;
const resumo = (ts) => ts.map((t) => `${t.de.toFixed(2)}-${t.ate.toFixed(2)}:${t.cor}${t.rotulo ? `:${t.rotulo}` : ''}`);

test('pintar numa linha limpa cria um trecho, em qualquer direção de arrasto', () => {
  assert.deepEqual(resumo(pintarTrecho([], 0.2, 0.5, 'verde', id)), ['0.20-0.50:verde']);
  assert.deepEqual(resumo(pintarTrecho([], 0.5, 0.2, 'verde', id)), ['0.20-0.50:verde'], 'arrastar para a esquerda dá o mesmo');
});

test('clique sem arrastar não pinta nada', () => {
  const antes = [{ id: 'a', de: 0.1, ate: 0.3, cor: 'rosa', rotulo: '' }];
  assert.equal(pintarTrecho(antes, 0.5, 0.501, 'verde', id), antes);
});

test('pintar fora da linha gruda nas pontas', () => {
  assert.deepEqual(resumo(pintarTrecho([], -0.3, 1.4, 'azul', id)), ['0.00-1.00:azul']);
});

test('pintar no meio de um trecho corta ele em dois, sem sobreposição', () => {
  const base = [{ id: 'a', de: 0, ate: 1, cor: 'rosa', rotulo: 'Império' }];
  const r = pintarTrecho(base, 0.4, 0.6, 'verde', id);
  assert.deepEqual(resumo(r), ['0.00-0.40:rosa:Império', '0.40-0.60:verde', '0.60-1.00:rosa']);
  assert.equal(new Set(r.map((t) => t.id)).size, 3, 'cada pedaço tem id próprio');
  for (let i = 1; i < r.length; i++) assert.ok(r[i].de >= r[i - 1].ate - 1e-9, 'nenhum trecho invade o outro');
});

test('repintar um período inteiro de outra cor mantém o nome dele', () => {
  const base = [{ id: 'a', de: 0.2, ate: 0.5, cor: 'rosa', rotulo: 'Brasil Colônia' }];
  assert.deepEqual(resumo(pintarTrecho(base, 0.1, 0.6, 'azul', id)), ['0.10-0.60:azul:Brasil Colônia']);
});

test('apagar (cor nula) tira a pintura só do pedaço arrastado', () => {
  const base = [{ id: 'a', de: 0.2, ate: 0.8, cor: 'rosa', rotulo: '' }];
  assert.deepEqual(resumo(pintarTrecho(base, 0.5, 0.9, null, id)), ['0.20-0.50:rosa']);
  assert.deepEqual(pintarTrecho(base, 0, 1, null, id), [], 'apagar tudo deixa a linha na cor dela');
});

test('pintar colado num trecho da mesma cor junta os dois', () => {
  const base = [{ id: 'a', de: 0.2, ate: 0.4, cor: 'verde', rotulo: '' }];
  assert.deepEqual(resumo(pintarTrecho(base, 0.4, 0.7, 'verde', id)), ['0.20-0.70:verde']);
  assert.deepEqual(resumo(pintarTrecho(base, 0.3, 0.7, 'verde', id)), ['0.20-0.70:verde'], 'e sobrepondo também');
});

test('dois trechos com nome não viram um só, mesmo da mesma cor', () => {
  const r = normalizarTrechos([
    { id: 'a', de: 0, ate: 0.5, cor: 'verde', rotulo: 'Fase 1' },
    { id: 'b', de: 0.5, ate: 1, cor: 'verde', rotulo: 'Fase 2' },
  ]);
  assert.equal(r.length, 2);
});

test('cor do marco: a dele, senão a do trecho, senão a da linha', () => {
  const linha = { cor: 'ambar', trechos: [{ id: 'a', de: 0.2, ate: 0.4, cor: 'verde', rotulo: '' }] };
  assert.equal(corDoMarco({ pos: 0.3 }, linha), 'verde');
  assert.equal(corDoMarco({ pos: 0.7 }, linha), 'ambar');
  assert.equal(corDoMarco({ pos: 0.3, cor: 'rosa' }, linha), 'rosa');
  assert.equal(trechoEm(linha.trechos, 0.9), null);
});

test('anotação nova nasce do lado oposto ao da vizinha que ela esbarraria', () => {
  const largura = 600;
  const marcos = [{ id: 'a', pos: 0.5, lado: 'cima' }];
  assert.equal(ladoParaNovo(marcos, 0.55, largura), 'baixo', 'perto: vai para baixo');
  assert.equal(ladoParaNovo(marcos, 0.95, largura), 'cima', 'longe: não precisa trocar');
  assert.equal(ladoParaNovo([], 0.5, largura), 'cima');
});

test('anotações que se esbarram empilham em níveis; as que cabem ficam na linha', () => {
  const largura = 1000;
  const marcos = [
    { id: 'a', pos: 0.1, lado: 'cima' },
    { id: 'b', pos: 0.15, lado: 'cima' },   // 50 px da "a": esbarra
    { id: 'c', pos: 0.6, lado: 'cima' },    // longe: volta ao nível 0
    { id: 'd', pos: 0.12, lado: 'baixo' },  // outro lado: não conta
  ];
  const { cartoes, alturaCima, alturaBaixo } = posicionarCartoes(marcos, largura, { a: 80 });
  const por = Object.fromEntries(cartoes.map((c) => [c.id, c]));
  assert.equal(por.a.nivel, 0);
  assert.equal(por.b.nivel, 1);
  assert.equal(por.c.nivel, 0);
  assert.equal(por.d.nivel, 0);
  assert.equal(por.a.distancia, HASTE);
  assert.equal(por.b.distancia, HASTE + 80 + FOLGA_NIVEL, 'o nível de cima começa depois da mais alta do nível de baixo');
  assert.equal(por.d.distancia, HASTE + BANDA_ROTULOS, 'embaixo, a faixa dos nomes dos trechos vem antes');
  assert.equal(por.a.esquerda, 100 - LARGURA_CARTAO / 2, 'centrada no ponto da linha');
  assert.equal(alturaCima, HASTE + 80 + FOLGA_NIVEL + ALTURA_PADRAO + FOLGA_NIVEL);
  assert.ok(alturaBaixo > BANDA_ROTULOS);
});

test('texto para busca e IA: em ordem, com o período de cada marco', () => {
  const nota = {
    ...novaLinhaDoTempo({ id: 1, x: 0, y: 0, z: 1 }),
    titulo: 'História do Brasil', inicio: '1500', fim: '1889',
    trechos: [{ id: 't', de: 0, ate: 0.6, cor: 'verde', rotulo: 'Colônia' }],
    marcos: [
      { id: 'b', pos: 0.9, lado: 'cima', titulo: '1888', texto: 'Lei <b>Áurea</b>' },
      { id: 'a', pos: 0.1, lado: 'cima', titulo: '1500', texto: 'Chegada dos portugueses' },
      { id: 'c', pos: 0.5, lado: 'baixo', titulo: '', texto: '' },
    ],
  };
  const tirarTags = (h) => String(h || '').replace(/<[^>]+>/g, '');
  assert.equal(textoDaLinhaDoTempo(nota, tirarTags), [
    'Linha do tempo: História do Brasil (1500 → 1889)',
    'Períodos: Colônia',
    '- 1500 [Colônia]: Chegada dos portugueses',
    '- 1888: Lei Áurea',
  ].join('\n'));
  assert.equal(textoDaLinhaDoTempo(novaLinhaDoTempo({ id: 2, x: 0, y: 0, z: 1 })), '', 'linha vazia não vira bloco de texto');
});
