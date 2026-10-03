// Geometria das anotações do PDF.
//
// O teste que carrega o peso aqui é o de ida e volta em zoom diferente: é o que
// garante que um grifo feito num monitor grande apareça no mesmo lugar num
// notebook menor. Grifo fora de lugar é pior que grifo nenhum.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  paraFracao, retanguloDeArrasto, paraPixels, sublinhadoDe, arrastoValido,
  normalizarTraco, tracoParaPath, anotacoesDaPagina, contarPorPagina,
  semAcento, acharNasPaginas, ALTURA_SUBLINHADO, MINIMO_ARRASTO,
} from '../src/pdf-anotacoes.js';

const perto = (a, b, tol = 1e-9) => Math.abs(a - b) < tol;

test('paraFracao converte e limita à página', () => {
  assert.equal(paraFracao(400, 800), 0.5);
  assert.equal(paraFracao(-30, 800), 0, 'fora da página pela esquerda gruda na borda');
  assert.equal(paraFracao(1200, 800), 1, 'e pela direita também');
  assert.equal(paraFracao(100, 0), 0, 'largura zero não vira divisão por zero');
});

test('arrasto em qualquer direção dá o mesmo retângulo', () => {
  const a = { x: 100, y: 80 }, b = { x: 300, y: 200 };
  const daEsquerda = retanguloDeArrasto(a, b, 800, 400);
  const daDireita = retanguloDeArrasto(b, a, 800, 400);
  assert.deepEqual(daEsquerda, daDireita, 'arrastar de trás pra frente não pode inverter a caixa');
  assert.ok(daEsquerda.w > 0 && daEsquerda.h > 0, 'nunca largura ou altura negativa');
});

test('grifo feito com um zoom aparece no mesmo lugar em outro', () => {
  // Anota numa página renderizada a 800x1000...
  const rect = retanguloDeArrasto({ x: 200, y: 250 }, { x: 600, y: 300 }, 800, 1000);

  // ...e reabre a 400x500 (metade). O retângulo tem que cair na metade dos px.
  const menor = paraPixels(rect, 400, 500);
  assert.ok(perto(menor.x, 100), `x=${menor.x}`);
  assert.ok(perto(menor.y, 125), `y=${menor.y}`);
  assert.ok(perto(menor.w, 200), `w=${menor.w}`);
  assert.ok(perto(menor.h, 25), `h=${menor.h}`);

  // e no tamanho original volta idêntico
  const igual = paraPixels(rect, 800, 1000);
  assert.ok(perto(igual.x, 200) && perto(igual.y, 250) && perto(igual.w, 400) && perto(igual.h, 50));
});

test('sublinhado fica rente à base do trecho', () => {
  const rect = { x: 0.2, y: 0.3, w: 0.5, h: 0.1 };
  const s = sublinhadoDe(rect);
  assert.equal(s.x, rect.x);
  assert.equal(s.w, rect.w, 'mesma largura do trecho');
  assert.equal(s.h, ALTURA_SUBLINHADO, 'faixa fina');
  assert.ok(perto(s.y + s.h, rect.y + rect.h), 'termina exatamente onde o trecho termina');
});

test('sublinhado no rodapé da página não vaza pra fora', () => {
  const s = sublinhadoDe({ x: 0, y: 0.98, w: 1, h: 0.02 });
  assert.ok(s.y + s.h <= 1 + 1e-9, `y+h = ${s.y + s.h}`);
});

test('clique não vira anotação', () => {
  // Sem isso cada clique deixa um grifo de 1px que ninguém consegue selecionar.
  const clique = retanguloDeArrasto({ x: 300, y: 300 }, { x: 301, y: 301 }, 800, 1000);
  assert.equal(arrastoValido(clique), false);

  const arrasto = retanguloDeArrasto({ x: 300, y: 300 }, { x: 500, y: 340 }, 800, 1000);
  assert.equal(arrastoValido(arrasto), true);
});

test('arrasto exatamente no limite conta', () => {
  const rect = { x: 0, y: 0, w: MINIMO_ARRASTO, h: MINIMO_ARRASTO };
  assert.equal(arrastoValido(rect), true);
});

test('traço desenhado também sobrevive à troca de zoom', () => {
  const pontos = [{ x: 100, y: 200 }, { x: 400, y: 250 }, { x: 700, y: 100 }];
  const traco = normalizarTraco(pontos, 800, 1000);
  assert.deepEqual(traco[0], { x: 0.125, y: 0.2 });

  const path = tracoParaPath(traco, 400, 500);
  assert.equal(path, 'M50.0,100.0 L200.0,125.0 L350.0,50.0');
  assert.equal(tracoParaPath([], 400, 500), '', 'traço vazio não vira path quebrado');
});

test('anotações são filtradas e contadas por página', () => {
  const lista = [
    { id: 1, pagina: 1 }, { id: 2, pagina: 3 }, { id: 3, pagina: 1 },
  ];
  assert.deepEqual(anotacoesDaPagina(lista, 1).map((a) => a.id), [1, 3]);
  assert.deepEqual(anotacoesDaPagina(lista, 2), []);
  assert.deepEqual(contarPorPagina(lista), { 1: 2, 3: 1 });
  assert.deepEqual(anotacoesDaPagina(undefined, 1), [], 'PDF sem anotações não quebra');
});

// --- busca -------------------------------------------------------------------

test('busca ignora acento e caixa', () => {
  assert.equal(semAcento('Fotossíntese'), 'fotossintese');
  assert.equal(semAcento('ÁÉÍÓÚ ãõ ç'), 'aeiou ao c');
});

test('busca acha o termo sem acento no texto acentuado', () => {
  const paginas = [{ pagina: 2, texto: 'A Fotossíntese ocorre nos cloroplastos.' }];
  const r = acharNasPaginas(paginas, 'fotossintese');
  assert.equal(r.length, 1);
  assert.equal(r[0].pagina, 2);
  assert.match(r[0].trecho, /Fotossíntese/, 'o trecho mostrado mantém o texto original');
});

test('busca devolve várias ocorrências e várias páginas', () => {
  const paginas = [
    { pagina: 1, texto: 'célula. A célula é a unidade.' },
    { pagina: 5, texto: 'Cada célula tem membrana.' },
  ];
  const r = acharNasPaginas(paginas, 'célula');
  assert.equal(r.length, 3);
  assert.deepEqual(r.map((x) => x.pagina), [1, 1, 5]);
});

test('busca vazia não devolve o documento inteiro', () => {
  const paginas = [{ pagina: 1, texto: 'qualquer coisa' }];
  assert.deepEqual(acharNasPaginas(paginas, ''), []);
  assert.deepEqual(acharNasPaginas(paginas, '   '), []);
});

import { textoDaPagina } from '../src/pdf-anotacoes.js';

test('textoDaPagina junta os itens do pdf.js respeitando as quebras do PDF', () => {
  const itens = [
    { str: 'A célula', hasEOL: false }, { str: 'é a unidade', hasEOL: true },
    { str: '  da vida.  ', hasEOL: true }, { str: '', hasEOL: true }, { str: '', hasEOL: true },
    { str: 'Fim', hasEOL: false },
  ];
  assert.equal(textoDaPagina(itens), 'A célula é a unidade\nda vida.\n\nFim');
  assert.equal(textoDaPagina([]), '', 'página escaneada (sem texto) volta vazia');
});
