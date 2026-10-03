// Gravar anotações dentro do PDF.
//
// A conversão de coordenadas de verdade é do pdf.js (testada dentro do app);
// aqui um conversor simples basta para provar que cada anotação vira a
// operação certa, no lugar certo — e o fim a fim com a pdf-lib real.

import test from 'node:test';
import assert from 'node:assert/strict';
import * as PDFLib from 'pdf-lib';
import { operacoesDeDesenho, gravarAnotacoes, corParaRgb, nomeAnotado, OPACIDADE } from '../src/pdf-salvar.js';

// página A4 (595 x 842 pontos), origem do PDF embaixo à esquerda
const A4 = (pagina, fx, fy) => [fx * 595, 842 - fy * 842];

test('corParaRgb', () => {
  assert.deepEqual(corParaRgb('#ff0000'), { r: 1, g: 0, b: 0 });
  assert.deepEqual(corParaRgb('#0f0'), { r: 0, g: 1, b: 0 });
  assert.ok(corParaRgb('lixo').r > 0, 'cor inválida não quebra');
});

test('nomeAnotado', () => {
  assert.equal(nomeAnotado('apostila.pdf'), 'apostila (anotado).pdf');
  assert.equal(nomeAnotado('Aula 3.PDF'), 'Aula 3 (anotado).pdf');
  assert.equal(nomeAnotado(undefined), 'documento (anotado).pdf');
});

test('destaque vira retângulo no lugar certo, com o y do PDF invertido', () => {
  const [op] = operacoesDeDesenho([{ tipo: 'destaque', pagina: 1, cor: '#d9a55c', rect: { x: 0.1, y: 0.1, w: 0.5, h: 0.05 } }], A4);
  assert.equal(op.tipo, 'retangulo');
  assert.ok(Math.abs(op.x - 59.5) < 1e-9);
  assert.ok(Math.abs(op.largura - 297.5) < 1e-9);
  // topo do trecho na tela (fy 0.1) fica em y = 842 - 84.2; a base (fy 0.15) mais embaixo
  assert.ok(Math.abs(op.y - (842 - 0.15 * 842)) < 1e-9, 'y do PDF é a BASE do retângulo');
  assert.ok(Math.abs(op.altura - 0.05 * 842) < 1e-9);
  assert.equal(op.opacidade, OPACIDADE.destaque);
});

test('sublinhado é mais opaco que o destaque', () => {
  const [op] = operacoesDeDesenho([{ tipo: 'sublinhado', pagina: 2, cor: '#7aa2bf', rect: { x: 0, y: 0.5, w: 0.3, h: 0.006 } }], A4);
  assert.equal(op.pagina, 2);
  assert.ok(op.opacidade > OPACIDADE.destaque);
});

test('desenho vira traço com todos os pontos; comentário vira nota', () => {
  const ops = operacoesDeDesenho([
    { tipo: 'desenho', pagina: 1, cor: '#8ebf7a', traco: [{ x: 0, y: 0 }, { x: 0.5, y: 0.5 }, { x: 1, y: 1 }] },
    { tipo: 'comentario', pagina: 1, cor: '#d6828c', x: 0.5, y: 0.25, texto: '  revisar isto  ' },
  ], A4);
  assert.deepEqual(ops[0].pontos, [[0, 842], [297.5, 421], [595, 0]]);
  assert.equal(ops[1].tipo, 'nota');
  assert.equal(ops[1].texto, 'revisar isto');
  assert.deepEqual([ops[1].x, ops[1].y], [297.5, 631.5]);
});

test('anotação incompleta é ignorada, não quebra o salvamento', () => {
  const ops = operacoesDeDesenho([
    { tipo: 'destaque', pagina: 1 },              // sem retângulo
    { tipo: 'desenho', pagina: 1, traco: [{ x: 0, y: 0 }] },  // traço de um ponto só
    { tipo: 'comentario', x: 0.1, y: 0.1 },       // sem página
    null,
  ], A4);
  assert.deepEqual(ops, []);
});

async function pdfDeTeste(paginas = 2) {
  const doc = await PDFLib.PDFDocument.create();
  for (let i = 0; i < paginas; i++) doc.addPage([595, 842]);
  return doc.save();
}

test('fim a fim com a pdf-lib: grava e o arquivo reabre com a nota de comentário', async () => {
  const original = await pdfDeTeste(2);
  const ops = operacoesDeDesenho([
    { tipo: 'destaque', pagina: 1, cor: '#d9a55c', rect: { x: 0.1, y: 0.1, w: 0.5, h: 0.05 } },
    { tipo: 'desenho', pagina: 2, cor: '#8ebf7a', traco: [{ x: 0.1, y: 0.1 }, { x: 0.4, y: 0.3 }] },
    { tipo: 'comentario', pagina: 2, cor: '#d6828c', x: 0.5, y: 0.5, texto: 'Cai na prova — revisar' },
  ], A4);
  const salvo = await gravarAnotacoes(original, ops, PDFLib);

  const reaberto = await PDFLib.PDFDocument.load(salvo);
  assert.equal(reaberto.getPageCount(), 2, 'não perde nem cria páginas');
  assert.ok(salvo.length > original.length, 'o desenho entrou no arquivo');

  const annots = reaberto.getPage(1).node.Annots();
  assert.equal(annots.size(), 1, 'a página 2 tem a nota de comentário');
  const nota = reaberto.context.lookup(annots.get(0));
  assert.equal(nota.get(PDFLib.PDFName.of('Subtype')).toString(), '/Text');
  assert.equal(nota.get(PDFLib.PDFName.of('Contents')).decodeText(), 'Cai na prova — revisar', 'acento e travessão sobrevivem');
  const annots1 = reaberto.getPage(0).node.Annots();
  assert.equal(annots1 ? annots1.size() : 0, 0, 'página 1 só tem desenho, nenhuma nota');
});

test('PDF protegido recusa com mensagem clara, sem corromper nada', async () => {
  const falsoProtegido = { PDFDocument: { load: async () => { throw new Error('Input document is encrypted'); } } };
  await assert.rejects(gravarAnotacoes(new Uint8Array(), [], falsoProtegido), /protegido/);
});
