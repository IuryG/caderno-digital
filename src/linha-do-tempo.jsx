// Linha do tempo no canvas.
//
// Como se usa:
// - passar o mouse na linha mostra um "+" no ponto; clicar ali cria uma
//   anotação presa naquele ponto (título/data + texto);
// - arrastar a bolinha de uma anotação a move ao longo da linha;
// - com a linha selecionada: cor da linha inteira, ou "Pintar trecho" —
//   arrastar sobre a linha pinta só aquele pedaço (e a borracha tira a pintura);
//   cada trecho pintado pode ganhar um nome (o período), logo abaixo da linha;
// - a alça na ponta direita estica ou encolhe a linha; os pontos ficam onde
//   estavam, em proporção.
//
// A lógica sem tela (pintar, empilhar anotações) está em linha-do-tempo.js.

import React, { useState, useRef, useEffect, useLayoutEffect, useMemo } from 'react';
import { X, Pincel, Borracha, Inverter } from './icons.js';
import { Editavel } from './editavel.jsx';
import {
  CORES, LARGURA_INICIAL, LARGURA_MINIMA, LARGURA_MAXIMA, LARGURA_CARTAO,
  limitar, novoIdLinha, pintarTrecho, corDoMarco, ladoParaNovo, posicionarCartoes, trechoEm,
} from './linha-do-tempo.js';

const TEXTO = '#ece7db';
const PAINEL = '#1d2029';
const fraco = (a) => `rgba(232,227,216,${a})`;
const ALTURA_TITULO = 30;
const MEIA_FAIXA = 10;   // a área que reage ao mouse vai 10 px acima e abaixo da linha

export const CSS_LINHA_DO_TEMPO = `
  .lt-editavel { outline: none; overflow-wrap: break-word; }
  .lt-editavel:empty:before { content: attr(data-placeholder); color: rgba(232,227,216,0.3); font-style: italic; pointer-events: none; }
  .lt-opcional:empty:before { content: ''; }
  .lt-selecionada .lt-opcional:empty:before { content: attr(data-placeholder); }
  .lt-opcional:empty { min-width: 0; }
  .lt-selecionada .lt-opcional:empty { min-width: 46px; }
  .lt-raiz .lt-sohover { opacity: 0; transition: opacity 0.12s ease; }
  .lt-raiz:hover .lt-sohover, .lt-selecionada .lt-sohover { opacity: 1; }
  .lt-cartao .lt-cartao-barra { opacity: 0; pointer-events: none; transition: opacity 0.12s ease; }
  .lt-cartao:hover .lt-cartao-barra, .lt-cartao:focus-within .lt-cartao-barra { opacity: 1; pointer-events: auto; }
  .lt-btn:hover { background: rgba(232,227,216,0.1) !important; }
`;

const bolinha = (cor, ativa, tamanho = 14) => ({
  width: tamanho, height: tamanho, borderRadius: '50%', background: cor, padding: 0, cursor: 'pointer',
  border: ativa ? `2px solid ${TEXTO}` : '2px solid rgba(0,0,0,0.25)',
  boxShadow: ativa ? '0 0 0 2px rgba(217,165,92,0.35)' : 'none', flexShrink: 0,
});

const botaoBarra = (ativo) => ({
  display: 'flex', alignItems: 'center', gap: 5, padding: '4px 9px', borderRadius: 7,
  fontSize: 12, cursor: 'pointer', whiteSpace: 'nowrap',
  border: `1px solid ${ativo ? 'rgba(217,165,92,0.45)' : 'transparent'}`,
  background: ativo ? 'rgba(217,165,92,0.16)' : 'transparent',
  color: ativo ? '#d9a55c' : fraco(0.7),
});

const parar = (e) => { e.stopPropagation(); };
// Enter num campo de uma linha só: confirma em vez de quebrar a linha
const semQuebra = (proximo) => (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    if (proximo) proximo(e.currentTarget); else e.currentTarget.blur();
  }
  if (e.key === 'Escape') e.currentTarget.blur();
};

export function LinhaDoTempo({ note, isDragging, isSearchHit, onDragStart, onDelete, onFocusNote, onAtualizar }) {
  const raizRef = useRef(null);
  const faixaRef = useRef(null);
  const cartoesRef = useRef({});
  const [selecionada, setSelecionada] = useState(false);
  const [pincel, setPincel] = useState(null);          // null | { cor } | { apagar: true }
  const [hover, setHover] = useState(null);            // posição (0 a 1) do mouse sobre a linha
  const [pintura, setPintura] = useState(null);        // { de, ate } enquanto arrasta pintando
  const [arrastando, setArrastando] = useState(false); // movendo um marco ou esticando a linha
  const [alturas, setAlturas] = useState({});
  const [focar, setFocar] = useState(null);
  const gesto = useRef(null);

  const largura = note.width || LARGURA_INICIAL;
  const marcos = note.marcos || [];
  const trechos = note.trechos || [];
  const corLinha = note.cor || CORES[0];
  const atualizar = (fn) => onAtualizar(note.id, fn);
  const mudarMarco = (id, campos) => atualizar((n) => ({ ...n, marcos: (n.marcos || []).map((m) => (m.id === id ? { ...m, ...campos } : m)) }));

  // Selecionar ao tocar; desselecionar ao clicar fora (e largar o pincel).
  useEffect(() => {
    if (!selecionada) return undefined;
    const fora = (e) => {
      if (raizRef.current && !raizRef.current.contains(e.target)) { setSelecionada(false); setPincel(null); }
    };
    window.addEventListener('mousedown', fora);
    return () => window.removeEventListener('mousedown', fora);
  }, [selecionada]);

  const tocar = () => { onFocusNote(note.id); setSelecionada(true); };
  const pararETocar = (e) => { parar(e); tocar(); };

  // A posição na linha vem do retângulo NA TELA da faixa: já inclui o zoom e o
  // deslocamento do canvas, então a conta não depende de nenhum dos dois.
  const posDoMouse = (clientX) => {
    const r = faixaRef.current.getBoundingClientRect();
    return limitar((clientX - r.left) / r.width);
  };

  // Altura de cada anotação, medida, para empilhar sem sobrepor. Com o caderno
  // escondido (outra matéria aberta) tudo mede 0: ignora e mede de novo depois.
  useLayoutEffect(() => {
    const novas = {};
    let mudou = false;
    for (const m of marcos) {
      const el = cartoesRef.current[m.id];
      if (!el || !el.offsetHeight) { if (alturas[m.id]) novas[m.id] = alturas[m.id]; continue; }
      novas[m.id] = el.offsetHeight;
      if (Math.abs((alturas[m.id] || 0) - el.offsetHeight) > 1) mudou = true;
    }
    if (mudou || Object.keys(novas).length !== Object.keys(alturas).length) setAlturas(novas);
  });

  // Anotação recém-criada (ou clicada na bolinha) já abre para escrever.
  useEffect(() => {
    if (!focar) return;
    const el = cartoesRef.current[focar];
    const campo = el && el.querySelector('.lt-titulo');
    if (campo) { campo.focus(); setFocar(null); }
  }, [focar, marcos]);

  // Arrastos (pintar, mover marco, esticar): ouvidos na janela, para não
  // perder o gesto quando o mouse sai da linha.
  const comecarGesto = (dados) => {
    gesto.current = dados;
    const mover = (e) => {
      const g = gesto.current;
      if (!g) return;
      if (Math.abs(e.clientX - g.x0) > 3) g.moveu = true;
      if (g.tipo === 'pintar') {
        g.ate = posDoMouse(e.clientX);
        setPintura({ de: g.de, ate: g.ate });
      } else if (g.tipo === 'marco' && g.moveu) {
        const pos = posDoMouse(e.clientX);
        mudarMarco(g.id, { pos });
      } else if (g.tipo === 'esticar') {
        const nova = Math.round(limitar(g.largura0 + (e.clientX - g.x0) / g.escala, LARGURA_MINIMA, LARGURA_MAXIMA));
        atualizar((n) => ({ ...n, width: nova }));
      }
    };
    const soltar = () => {
      const g = gesto.current;
      gesto.current = null;
      window.removeEventListener('mousemove', mover);
      window.removeEventListener('mouseup', soltar);
      setArrastando(false);
      if (!g) return;
      if (g.tipo === 'pintar') {
        setPintura(null);
        const cor = g.apagar ? null : g.cor;
        atualizar((n) => ({ ...n, trechos: pintarTrecho(n.trechos, g.de, g.ate, cor) }));
      } else if (g.tipo === 'marco' && !g.moveu) {
        setFocar(g.id);
      }
    };
    window.addEventListener('mousemove', mover);
    window.addEventListener('mouseup', soltar);
    if (dados.tipo !== 'pintar') setArrastando(true);
  };

  const aoApertarFaixa = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    tocar();
    if (pincel) {
      const pos = posDoMouse(e.clientX);
      comecarGesto({ tipo: 'pintar', x0: e.clientX, de: pos, ate: pos, cor: pincel.cor, apagar: !!pincel.apagar });
      setPintura({ de: pos, ate: pos });
    }
  };

  const aoClicarFaixa = (e) => {
    if (pincel) return;
    const pos = posDoMouse(e.clientX);
    const novo = { id: novoIdLinha('m'), pos, lado: ladoParaNovo(marcos, pos, largura), titulo: '', texto: '' };
    atualizar((n) => ({ ...n, marcos: [...(n.marcos || []), novo] }));
    setFocar(novo.id);
    setHover(null);
  };

  const { cartoes, alturaCima, alturaBaixo } = useMemo(
    () => posicionarCartoes(marcos, largura, alturas),
    [marcos, largura, alturas],
  );
  const yLinha = ALTURA_TITULO + alturaCima;
  const alturaTotal = yLinha + alturaBaixo;
  const corDoFim = (trechoEm(trechos, 1) || {}).cor || corLinha;
  const corDoComeco = (trechoEm(trechos, 0) || {}).cor || corLinha;

  const classes = ['lt-raiz', selecionada ? 'lt-selecionada' : ''].join(' ');
  const destaque = isSearchHit || selecionada;

  return (
    <div
      ref={raizRef}
      className={classes}
      onMouseDown={(e) => {
        tocar();
        // agarrar no vazio entre as anotações arrasta a linha inteira
        if (e.target === e.currentTarget) onDragStart(e, note); else parar(e);
      }}
      style={{
        // note.y é a altura da LINHA, não do topo: anotar acima dela faz o
        // bloco crescer para cima, e a linha não foge do mouse de quem anota
        position: 'absolute', left: note.x, top: note.y - yLinha, width: largura, height: alturaTotal,
        zIndex: note.z,
        outline: destaque ? `1px ${isSearchHit ? 'solid' : 'dashed'} ${isSearchHit ? '#d9a55c' : 'rgba(217,165,92,0.35)'}` : 'none',
        outlineOffset: 12, borderRadius: 4,
        transition: isDragging ? 'none' : 'outline-color 0.15s ease',
      }}
    >
      {/* barra da linha selecionada: cor e pintura de trechos */}
      {selecionada && (
        <div
          onMouseDown={(e) => { e.preventDefault(); parar(e); }}
          style={{
            position: 'absolute', left: 0, bottom: alturaTotal + 8, zIndex: 20,
            display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'nowrap',
            background: 'rgba(29,32,41,0.96)', border: `1px solid ${fraco(0.12)}`, borderRadius: 10,
            padding: '5px 8px', boxShadow: '0 8px 20px rgba(0,0,0,0.4)',
          }}
        >
          <span style={{ color: fraco(0.45), fontSize: 11.5, marginRight: 1 }}>Linha</span>
          {CORES.map((c) => (
            <button key={c} title="Cor da linha inteira" onClick={() => atualizar((n) => ({ ...n, cor: c }))} style={bolinha(c, corLinha === c)} />
          ))}
          <div style={{ width: 1, height: 18, background: fraco(0.14), margin: '0 3px' }} />
          <button
            className="lt-btn"
            onClick={() => setPincel((p) => (p && !p.apagar ? null : { cor: (p && p.cor) || CORES[1] }))}
            title="Arraste sobre a linha para pintar só um trecho"
            style={botaoBarra(!!pincel && !pincel.apagar)}
          >
            <Pincel size={13} /> Pintar trecho
          </button>
          {pincel && !pincel.apagar && CORES.map((c) => (
            <button key={c} title="Cor do trecho" onClick={() => setPincel({ cor: c })} style={bolinha(c, pincel.cor === c, 12)} />
          ))}
          <button
            className="lt-btn"
            onClick={() => setPincel((p) => (p && p.apagar ? null : { apagar: true, cor: p && p.cor }))}
            title="Arraste sobre a linha para tirar a pintura"
            style={botaoBarra(!!pincel && !!pincel.apagar)}
          >
            <Borracha size={13} />
          </button>
          <span style={{ color: fraco(0.38), fontSize: 11.5, fontStyle: 'italic', marginLeft: 4 }}>
            {pincel
              ? (pincel.apagar ? 'arraste na linha para apagar a pintura' : 'arraste na linha para pintar')
              : 'clique na linha para anotar'}
          </span>
        </div>
      )}

      {/* título, com a alça de arrastar */}
      <div
        onMouseDown={(e) => {
          if (e.target.closest('[contenteditable="true"]') || e.target.closest('button')) return;
          tocar();
          onDragStart(e, note);
        }}
        style={{
          position: 'absolute', left: 0, top: 0, height: ALTURA_TITULO, maxWidth: Math.max(largura, 260),
          display: 'flex', alignItems: 'center', gap: 8, cursor: isDragging ? 'grabbing' : 'grab',
          userSelect: 'none', WebkitUserSelect: 'none',
        }}
      >
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 3px)', gap: 2, opacity: 0.45 }}>
          {[0, 1, 2, 3, 4, 5].map((i) => <span key={i} style={{ width: 3, height: 3, borderRadius: '50%', background: TEXTO }} />)}
        </div>
        <Editavel
          texto
          html={note.titulo}
          className="lt-editavel"
          data-placeholder="Linha do tempo"
          onChange={(t) => atualizar((n) => ({ ...n, titulo: t }))}
          onKeyDown={semQuebra()}
          style={{ color: TEXTO, fontSize: 15, fontFamily: 'Georgia, serif', cursor: 'text', minWidth: 60, whiteSpace: 'nowrap' }}
        />
        <button
          className="lt-sohover"
          onClick={() => onDelete(note.id)}
          title="Apagar a linha do tempo"
          style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: fraco(0.35), display: 'flex', padding: 2 }}
        >
          <X size={13} />
        </button>
      </div>

      {/* hastes, atrás de tudo */}
      {cartoes.map((c) => {
        const m = marcos.find((x) => x.id === c.id);
        if (!m) return null;
        return (
          <div key={`h-${c.id}`} style={{
            position: 'absolute', left: c.centro - 0.5, width: 1,
            top: c.lado === 'cima' ? yLinha - c.distancia : yLinha,
            height: c.distancia,
            background: corDoMarco(m, note), opacity: 0.55, zIndex: 0,
          }} />
        );
      })}

      {/* a linha: base, trechos pintados, pontas */}
      <div style={{ position: 'absolute', left: 0, top: yLinha - 2, width: largura, height: 4, borderRadius: 2, background: corLinha, opacity: 0.85, zIndex: 1 }} />
      {trechos.map((t) => (
        <div key={t.id} style={{
          position: 'absolute', left: t.de * largura, top: yLinha - 4, width: (t.ate - t.de) * largura, height: 8,
          borderRadius: 4, background: t.cor, zIndex: 1,
        }} />
      ))}
      <div style={{ position: 'absolute', left: -4, top: yLinha - 4, width: 8, height: 8, borderRadius: '50%', background: corDoComeco, zIndex: 1 }} />
      <div style={{
        position: 'absolute', left: largura - 2, top: yLinha - 6, width: 0, height: 0, zIndex: 1,
        borderTop: '6px solid transparent', borderBottom: '6px solid transparent', borderLeft: `10px solid ${corDoFim}`,
      }} />

      {/* pintura em andamento */}
      {pintura && (
        <div style={{
          position: 'absolute', left: Math.min(pintura.de, pintura.ate) * largura, top: yLinha - 5,
          width: Math.abs(pintura.ate - pintura.de) * largura, height: 10, borderRadius: 5, zIndex: 2, pointerEvents: 'none',
          background: pincel && pincel.apagar
            ? 'repeating-linear-gradient(45deg, rgba(20,22,29,0.9) 0 4px, rgba(232,227,216,0.25) 4px 7px)'
            : (pincel ? pincel.cor : corLinha),
          boxShadow: '0 0 0 1px rgba(0,0,0,0.3)',
        }} />
      )}

      {/* faixa que reage ao mouse: anotar (clique) ou pintar (arrasto) */}
      <div
        ref={faixaRef}
        data-lt-faixa=""
        onMouseMove={(e) => { if (!arrastando) setHover(posDoMouse(e.clientX)); }}
        onMouseLeave={() => setHover(null)}
        onMouseDown={aoApertarFaixa}
        onClick={aoClicarFaixa}
        style={{
          position: 'absolute', left: 0, top: yLinha - MEIA_FAIXA, width: largura, height: MEIA_FAIXA * 2,
          cursor: pincel ? 'crosshair' : 'pointer', zIndex: 2,
        }}
      />

      {/* fantasma do "anotar aqui" */}
      {hover !== null && !pincel && !arrastando && !pintura && (
        <>
          <div style={{
            position: 'absolute', left: hover * largura - 8, top: yLinha - 8, width: 16, height: 16, borderRadius: '50%',
            background: PAINEL, border: `2px solid ${corDoMarco({ pos: hover }, note)}`, zIndex: 3, pointerEvents: 'none',
            display: 'flex', alignItems: 'center', justifyContent: 'center', color: TEXTO, fontSize: 13, lineHeight: 1, fontWeight: 700,
          }}>+</div>
          <div style={{
            position: 'absolute', left: hover * largura, top: yLinha + 12, transform: 'translateX(-50%)', zIndex: 6, pointerEvents: 'none',
            background: 'rgba(29,32,41,0.95)', border: `1px solid ${fraco(0.14)}`, borderRadius: 6, padding: '2px 7px',
            color: fraco(0.75), fontSize: 11, whiteSpace: 'nowrap',
          }}>clique para anotar</div>
        </>
      )}

      {/* bolinhas dos marcos: arrastar move, clicar abre a anotação */}
      {marcos.map((m) => (
        <div
          key={`b-${m.id}`}
          title="Arraste para mover pela linha"
          onMouseDown={(e) => {
            if (e.button !== 0) return;
            e.preventDefault(); e.stopPropagation(); tocar();
            comecarGesto({ tipo: 'marco', id: m.id, x0: e.clientX, moveu: false });
          }}
          style={{
            position: 'absolute', left: m.pos * largura - 7, top: yLinha - 7, width: 14, height: 14, borderRadius: '50%',
            background: corDoMarco(m, note), border: `3px solid ${PAINEL}`, boxShadow: '0 0 0 1px rgba(232,227,216,0.25)',
            cursor: 'ew-resize', zIndex: 4, boxSizing: 'border-box',
            // pintando, a bolinha não pode roubar o arrasto da linha
            pointerEvents: pincel ? 'none' : 'auto',
          }}
        />
      ))}

      {/* nomes dos trechos, logo abaixo da linha */}
      {trechos.map((t) => (
        <div key={`r-${t.id}`} style={{
          position: 'absolute', left: t.de * largura, top: yLinha + MEIA_FAIXA - 1, width: (t.ate - t.de) * largura,
          display: 'flex', justifyContent: 'center', zIndex: 3, pointerEvents: 'none',
        }}>
          <Editavel
            texto
            html={t.rotulo}
            className="lt-editavel lt-opcional"
            data-placeholder="nomear trecho"
            onMouseDown={pararETocar}
            onChange={(r) => atualizar((n) => ({ ...n, trechos: (n.trechos || []).map((x) => (x.id === t.id ? { ...x, rotulo: r } : x)) }))}
            onKeyDown={semQuebra()}
            style={{
              pointerEvents: 'auto', color: t.cor, fontSize: 11, fontWeight: 600, letterSpacing: 0.3,
              maxWidth: '100%', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', cursor: 'text', padding: '0 3px',
            }}
          />
        </div>
      ))}

      {/* pontas: começo e fim (ex.: 1500 e 1889) */}
      <Editavel
        texto
        html={note.inicio}
        className="lt-editavel lt-opcional"
        data-placeholder="início"
        onMouseDown={pararETocar}
        onChange={(t) => atualizar((n) => ({ ...n, inicio: t }))}
        onKeyDown={semQuebra()}
        style={{ position: 'absolute', right: largura + 14, top: yLinha - 9, maxWidth: 150, textAlign: 'right', color: fraco(0.7), fontSize: 12.5, whiteSpace: 'nowrap', cursor: 'text', zIndex: 3 }}
      />
      <Editavel
        texto
        html={note.fim}
        className="lt-editavel lt-opcional"
        data-placeholder="fim"
        onMouseDown={pararETocar}
        onChange={(t) => atualizar((n) => ({ ...n, fim: t }))}
        onKeyDown={semQuebra()}
        style={{ position: 'absolute', left: largura + 16, top: yLinha - 9, maxWidth: 150, color: fraco(0.7), fontSize: 12.5, whiteSpace: 'nowrap', cursor: 'text', zIndex: 3 }}
      />

      {/* alça para esticar */}
      <div
        className="lt-sohover"
        title="Arraste para esticar ou encolher a linha"
        onMouseDown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault(); e.stopPropagation(); tocar();
          const r = faixaRef.current.getBoundingClientRect();
          comecarGesto({ tipo: 'esticar', x0: e.clientX, largura0: largura, escala: r.width / largura });
        }}
        style={{
          position: 'absolute', left: largura + 3, top: yLinha - 13, width: 7, height: 26, borderRadius: 4,
          background: fraco(0.3), cursor: 'ew-resize', zIndex: 5,
        }}
      />

      {/* linha nova, sem nada: ensina o gesto */}
      {marcos.length === 0 && hover === null && (
        <div style={{
          position: 'absolute', left: 0, width: largura, top: yLinha - 30, textAlign: 'center', pointerEvents: 'none',
          color: fraco(0.32), fontSize: 12, fontStyle: 'italic',
        }}>
          passe o mouse na linha e clique para anotar
        </div>
      )}

      {/* as anotações */}
      {cartoes.map((c) => {
        const m = marcos.find((x) => x.id === c.id);
        if (!m) return null;
        const cor = corDoMarco(m, note);
        const posicao = c.lado === 'cima'
          ? { bottom: alturaTotal - (yLinha - c.distancia) }
          : { top: yLinha + c.distancia };
        return (
          <div
            key={c.id}
            ref={(el) => { if (el) cartoesRef.current[c.id] = el; else delete cartoesRef.current[c.id]; }}
            className="lt-cartao"
            onMouseDown={(e) => { parar(e); tocar(); }}
            style={{
              position: 'absolute', left: c.esquerda, width: LARGURA_CARTAO, boxSizing: 'border-box', ...posicao,
              background: PAINEL, border: `1px solid ${fraco(0.1)}`, borderTop: `3px solid ${cor}`,
              borderRadius: 8, padding: '6px 9px 8px', zIndex: 5,
              boxShadow: '0 8px 18px rgba(0,0,0,0.32)',
            }}
          >
            <div
              className="lt-cartao-barra"
              onMouseDown={(e) => { e.preventDefault(); parar(e); }}
              style={{
                position: 'absolute', right: 0, [c.lado === 'cima' ? 'bottom' : 'top']: 'calc(100% + 4px)',
                display: 'flex', alignItems: 'center', gap: 4, zIndex: 7,
                background: 'rgba(29,32,41,0.97)', border: `1px solid ${fraco(0.12)}`, borderRadius: 8, padding: '3px 5px',
              }}
            >
              <button
                title="Cor automática (a do trecho)"
                onClick={() => mudarMarco(m.id, { cor: null })}
                style={{ ...bolinha('transparent', !m.cor, 11), border: `1px dashed ${fraco(0.5)}` }}
              />
              {CORES.map((k) => (
                <button key={k} title="Cor desta anotação" onClick={() => mudarMarco(m.id, { cor: k })} style={bolinha(k, m.cor === k, 11)} />
              ))}
              <button
                className="lt-btn"
                title={c.lado === 'cima' ? 'Passar para baixo da linha' : 'Passar para cima da linha'}
                onClick={() => mudarMarco(m.id, { lado: c.lado === 'cima' ? 'baixo' : 'cima' })}
                style={{ background: 'transparent', border: 'none', color: fraco(0.6), cursor: 'pointer', display: 'flex', padding: 2, borderRadius: 5 }}
              >
                <Inverter size={12} />
              </button>
              <button
                className="lt-btn"
                title="Apagar esta anotação"
                onClick={() => atualizar((n) => ({ ...n, marcos: (n.marcos || []).filter((x) => x.id !== m.id) }))}
                style={{ background: 'transparent', border: 'none', color: '#d6828c', cursor: 'pointer', display: 'flex', padding: 2, borderRadius: 5 }}
              >
                <X size={12} />
              </button>
            </div>

            <Editavel
              texto
              html={m.titulo}
              className="lt-editavel lt-titulo"
              data-placeholder="Data ou título"
              onChange={(t) => mudarMarco(m.id, { titulo: t })}
              onKeyDown={semQuebra((el) => { const corpo = el.parentElement.querySelector('.lt-corpo'); if (corpo) corpo.focus(); })}
              style={{ color: cor, fontSize: 12.5, fontWeight: 700, lineHeight: 1.35, cursor: 'text' }}
            />
            <Editavel
              html={m.texto}
              className="note-content lt-editavel lt-corpo"
              data-placeholder="Sua anotação..."
              onChange={(h) => mudarMarco(m.id, { texto: h })}
              style={{ color: TEXTO, fontSize: 12.5, lineHeight: 1.45, marginTop: 2, cursor: 'text', minHeight: 18 }}
            />
          </div>
        );
      })}
    </div>
  );
}
