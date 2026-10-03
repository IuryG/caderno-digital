// Geometria das anotações sobre o PDF.
//
// Regra que sustenta tudo: anotação é guardada em **fração da página** (0 a 1),
// nunca em pixels. O aluno anota com zoom 1.4 numa tela de 1080p e reabre com
// zoom 0.8 num notebook menor — se o grifo estivesse em pixels, ele apareceria
// no lugar errado, e um grifo fora de lugar é pior que grifo nenhum.
//
// Converter é responsabilidade da tela; guardar é sempre normalizado.

export const CORES_ANOTACAO = [
  { nome: 'âmbar', valor: '#d9a55c' },
  { nome: 'verde', valor: '#8ebf7a' },
  { nome: 'rosa', valor: '#d6828c' },
  { nome: 'azul', valor: '#7aa2bf' },
];

export const ALTURA_SUBLINHADO = 0.006;   // fração da altura da página

const limitar = (v) => Math.min(1, Math.max(0, v));

export function paraFracao(px, total) {
  if (!total) return 0;
  return limitar(px / total);
}

// Dois pontos em pixels viram um retângulo normalizado. Aceita arrasto em
// qualquer direção — quem arrasta da direita pra esquerda espera a mesma caixa.
export function retanguloDeArrasto(a, b, largura, altura) {
  const x1 = paraFracao(Math.min(a.x, b.x), largura);
  const x2 = paraFracao(Math.max(a.x, b.x), largura);
  const y1 = paraFracao(Math.min(a.y, b.y), altura);
  const y2 = paraFracao(Math.max(a.y, b.y), altura);
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

export function paraPixels(rect, largura, altura) {
  return {
    x: rect.x * largura,
    y: rect.y * altura,
    w: rect.w * largura,
    h: rect.h * altura,
  };
}

// Sublinhado é uma faixa fina rente à base do trecho arrastado.
export function sublinhadoDe(rect) {
  return { x: rect.x, y: limitar(rect.y + rect.h - ALTURA_SUBLINHADO), w: rect.w, h: ALTURA_SUBLINHADO };
}

// Arrasto curto demais é clique, não anotação. Sem isso, cada clique na página
// deixa um grifo invisível de 1px que ninguém consegue selecionar pra apagar.
export const MINIMO_ARRASTO = 0.008;

export function arrastoValido(rect) {
  return rect.w >= MINIMO_ARRASTO && rect.h >= MINIMO_ARRASTO;
}

export function normalizarTraco(pontosPx, largura, altura) {
  return pontosPx.map((p) => ({ x: paraFracao(p.x, largura), y: paraFracao(p.y, altura) }));
}

export function tracoParaPath(traco, largura, altura) {
  if (!traco.length) return '';
  return traco
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${(p.x * largura).toFixed(1)},${(p.y * altura).toFixed(1)}`)
    .join(' ');
}

export function anotacoesDaPagina(anotacoes, pagina) {
  return (anotacoes || []).filter((a) => a.pagina === pagina);
}

export function contarPorPagina(anotacoes) {
  const total = {};
  for (const a of anotacoes || []) total[a.pagina] = (total[a.pagina] || 0) + 1;
  return total;
}

// Busca no texto extraído do PDF. Ignora acentos e caixa: quem procura
// "fotossintese" tem que achar "Fotossíntese".
export function semAcento(texto) {
  return (texto || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

export function acharNasPaginas(paginas, termo) {
  const alvo = semAcento(termo).trim();
  if (!alvo) return [];
  const achados = [];
  for (const { pagina, texto } of paginas) {
    const plano = semAcento(texto);
    let de = plano.indexOf(alvo);
    let noPagina = 0;
    while (de !== -1 && noPagina < 5) {
      const inicio = Math.max(0, de - 40);
      const fim = Math.min(texto.length, de + alvo.length + 40);
      achados.push({
        pagina,
        trecho: (inicio > 0 ? '...' : '') + texto.slice(inicio, fim).trim() + (fim < texto.length ? '...' : ''),
      });
      noPagina += 1;
      de = plano.indexOf(alvo, de + alvo.length);
    }
  }
  return achados;
}

// Texto de uma página a partir dos itens do pdf.js (getTextContent). Respeita
// as quebras de linha que o próprio PDF marca e junta o resto com espaço.
export function textoDaPagina(itens) {
  return (itens || [])
    .map((i) => (i.str || '') + (i.hasEOL ? '\n' : ' '))
    .join('')
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
