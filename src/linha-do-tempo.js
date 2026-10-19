// Linha do tempo: a parte que não depende de tela (testada em
// test/linha-do-tempo.test.mjs).
//
// Tudo ao longo da linha é guardado em FRAÇÃO do comprimento (0 = começo,
// 1 = fim), como as anotações do PDF: esticar a linha não desloca nada, cada
// marco continua no mesmo ponto relativo.
//
//   marcos:  [{ id, pos, lado: 'cima'|'baixo', titulo, texto, cor? }]
//            a anotação presa num ponto da linha (texto em HTML, para o grifo)
//   trechos: [{ id, de, ate, cor, rotulo }]
//            pedaços da linha pintados de outra cor — um período, uma fase.
//            Nunca se sobrepõem: pintar por cima corta o que havia embaixo.

export const CORES = ['#d9a55c', '#8ebf7a', '#d6828c', '#7aa2bf', '#b59ad6', '#ece7db'];

export const LARGURA_INICIAL = 640;
export const LARGURA_MINIMA = 220;
export const LARGURA_MAXIMA = 4000;

// medidas do desenho (px do mundo), usadas aqui e no componente
export const LARGURA_CARTAO = 168;
export const HASTE = 22;          // distância mínima entre a linha e a anotação
export const FOLGA_NIVEL = 10;    // entre anotações empilhadas do mesmo lado
export const FOLGA_LADO = 8;      // entre anotações vizinhas no mesmo nível
export const BANDA_ROTULOS = 18;  // faixa logo abaixo da linha, para o nome dos trechos
export const ALTURA_PADRAO = 62;  // altura de uma anotação antes de ser medida

const MENOR_TRECHO = 0.004;       // menos que isso é clique tremido, não pintura
const EPS = 1e-6;

export const limitar = (v, min = 0, max = 1) => Math.min(max, Math.max(min, v));

export const novoIdLinha = (prefixo) => `${prefixo}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

// x é o começo da linha e y a altura dela (não o topo do bloco).
export function novaLinhaDoTempo({ id, x, y, z }) {
  return {
    id, type: 'timeline', x, y, z,
    width: LARGURA_INICIAL,
    titulo: '', inicio: '', fim: '',
    cor: CORES[0],
    trechos: [],
    marcos: [],
  };
}

// Pinta [de, ate] com `cor` (ou apaga a pintura, com cor = null). O que havia
// embaixo é cortado; as sobras dos lados continuam com a cor e o nome delas.
// Um trecho que some inteiro debaixo da pintura nova passa o nome adiante —
// repintar "Brasil Colônia" de outra cor não pode apagar o nome do período.
export function pintarTrecho(trechos, de, ate, cor, novoId = () => novoIdLinha('t')) {
  let a = limitar(Math.min(de, ate));
  let b = limitar(Math.max(de, ate));
  if (b - a < MENOR_TRECHO) return trechos || [];

  const saida = [];
  let rotuloHerdado = '';
  for (const t of trechos || []) {
    if (t.ate <= a + EPS || t.de >= b - EPS) { saida.push(t); continue; }
    const sobraEsquerda = t.de < a - EPS;
    const sobraDireita = t.ate > b + EPS;
    if (sobraEsquerda) saida.push({ ...t, ate: a });
    if (sobraDireita) saida.push({ ...t, id: sobraEsquerda ? novoId() : t.id, de: b, rotulo: sobraEsquerda ? '' : t.rotulo });
    if (!sobraEsquerda && !sobraDireita && t.rotulo && !rotuloHerdado) rotuloHerdado = t.rotulo;
  }
  if (cor) saida.push({ id: novoId(), de: a, ate: b, cor, rotulo: rotuloHerdado });
  return normalizarTrechos(saida);
}

// Ordena, descarta migalhas e junta vizinhos colados da mesma cor (desde que
// não fiquem dois nomes num trecho só).
export function normalizarTrechos(trechos) {
  const ordenados = (trechos || [])
    .filter((t) => t && t.ate - t.de >= MENOR_TRECHO)
    .map((t) => ({ ...t, de: limitar(t.de), ate: limitar(t.ate) }))
    .sort((x, y) => x.de - y.de);
  const saida = [];
  for (const t of ordenados) {
    const ultimo = saida[saida.length - 1];
    if (ultimo && Math.abs(ultimo.ate - t.de) < EPS && ultimo.cor === t.cor && !(ultimo.rotulo && t.rotulo)) {
      saida[saida.length - 1] = { ...ultimo, ate: t.ate, rotulo: ultimo.rotulo || t.rotulo || '' };
    } else {
      saida.push(t);
    }
  }
  return saida;
}

export function trechoEm(trechos, pos) {
  return (trechos || []).find((t) => pos >= t.de - EPS && pos <= t.ate + EPS) || null;
}

// Cor de um marco: a dele, se o aluno escolheu; senão a do trecho onde ele
// está; senão a da linha. Pintar um período recolore os marcos de dentro.
export function corDoMarco(marco, linha) {
  if (marco.cor) return marco.cor;
  const t = trechoEm(linha.trechos, marco.pos);
  return t ? t.cor : (linha.cor || CORES[0]);
}

// De que lado nasce uma anotação nova: do lado oposto ao da vizinha mais
// próxima, se ela estiver perto o bastante para as duas se esbarrarem.
export function ladoParaNovo(marcos, pos, largura) {
  let vizinho = null;
  let menor = Infinity;
  for (const m of marcos || []) {
    const d = Math.abs(m.pos - pos) * largura;
    if (d < menor) { menor = d; vizinho = m; }
  }
  if (vizinho && menor < LARGURA_CARTAO + FOLGA_LADO) return vizinho.lado === 'cima' ? 'baixo' : 'cima';
  return 'cima';
}

// Onde cada anotação fica. Em cada lado, as anotações que se esbarrariam são
// empilhadas em níveis (a primeira que cabe no nível mais perto da linha fica
// nele). `alturas` vem da tela, medida; sem medida, usa a padrão.
export function posicionarCartoes(marcos, largura, alturas = {}) {
  const lados = { cima: [], baixo: [] };
  const ordenados = [...(marcos || [])].sort((a, b) => a.pos - b.pos || String(a.id).localeCompare(String(b.id)));
  for (const m of ordenados) lados[m.lado === 'baixo' ? 'baixo' : 'cima'].push(m);

  const cartoes = [];
  const alturaDoLado = {};
  for (const lado of ['cima', 'baixo']) {
    const fimDoNivel = [];
    const alturaDoNivel = [];
    const doLado = [];
    for (const m of lados[lado]) {
      const centro = m.pos * largura;
      const esquerda = centro - LARGURA_CARTAO / 2;
      let nivel = fimDoNivel.findIndex((fim) => fim + FOLGA_LADO <= esquerda);
      if (nivel === -1) { nivel = fimDoNivel.length; fimDoNivel.push(-Infinity); alturaDoNivel.push(0); }
      fimDoNivel[nivel] = esquerda + LARGURA_CARTAO;
      const altura = alturas[m.id] || ALTURA_PADRAO;
      alturaDoNivel[nivel] = Math.max(alturaDoNivel[nivel], altura);
      doLado.push({ id: m.id, lado, nivel, centro, esquerda, altura });
    }
    // distância da linha até a borda da anotação mais próxima da linha
    const inicioDoNivel = [];
    let acumulado = HASTE + (lado === 'baixo' ? BANDA_ROTULOS : 0);
    for (let n = 0; n < alturaDoNivel.length; n++) {
      inicioDoNivel.push(acumulado);
      acumulado += alturaDoNivel[n] + FOLGA_NIVEL;
    }
    for (const c of doLado) cartoes.push({ ...c, distancia: inicioDoNivel[c.nivel] });
    alturaDoLado[lado] = alturaDoNivel.length ? acumulado : (lado === 'baixo' ? BANDA_ROTULOS + 14 : 30);
  }
  return { cartoes, alturaCima: alturaDoLado.cima, alturaBaixo: alturaDoLado.baixo };
}

// Texto da linha do tempo para a busca e para a IA, na ordem da linha. Cada
// marco diz em que período (trecho com nome) ele está.
export function textoDaLinhaDoTempo(nota, paraTexto = (h) => String(h || '')) {
  const partes = [];
  const titulo = (nota.titulo || '').trim();
  const pontas = [nota.inicio, nota.fim].map((s) => (s || '').trim());
  partes.push(`Linha do tempo${titulo ? `: ${titulo}` : ''}${pontas[0] || pontas[1] ? ` (${pontas[0] || '...'} → ${pontas[1] || '...'})` : ''}`);

  const periodos = (nota.trechos || []).filter((t) => (t.rotulo || '').trim());
  if (periodos.length) partes.push(`Períodos: ${periodos.map((t) => t.rotulo.trim()).join('; ')}`);

  const marcos = [...(nota.marcos || [])].sort((a, b) => a.pos - b.pos);
  for (const m of marcos) {
    const t = (m.titulo || '').trim();
    const corpo = paraTexto(m.texto).trim();
    if (!t && !corpo) continue;
    const periodo = trechoEm(nota.trechos, m.pos);
    const noPeriodo = periodo && (periodo.rotulo || '').trim() ? ` [${periodo.rotulo.trim()}]` : '';
    partes.push(`- ${t || '(sem título)'}${noPeriodo}${corpo ? `: ${corpo}` : ''}`);
  }
  return partes.length > 1 || titulo ? partes.join('\n') : '';
}
