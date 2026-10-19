// Painel "Buscar nos cadernos" (Ctrl+K, ou o botão Buscar da tela inicial).
//
// Digitar já mostra, sem IA, os blocos que têm as palavras. "Perguntar à IA"
// manda a pergunta junto com o texto de todos os cadernos e mostra a resposta
// com os lugares de onde ela saiu — cada um leva até o bloco no canvas.

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { X, Search, Sparkles } from './icons.js';
import { iaDisponivel } from './ia.js';
import { semAcento } from './pdf-anotacoes.js';
import {
  ROTULO_TIPO, indexar, buscarTexto, termosDe, trechoEmVolta,
  montarPedidoBusca, lerRespostaBusca, perguntarAoCaderno,
} from './busca.js';

const TEXTO = '#ece7db';
const AMBAR = '#d9a55c';
const fraco = (a) => `rgba(232,227,216,${a})`;

// Marca as palavras buscadas no trecho (sem ligar para acento).
function Destacado({ texto, termos }) {
  if (!termos.length) return texto;
  const plano = semAcento(texto);
  const marcas = [];
  for (const t of termos) {
    let i = plano.indexOf(t);
    while (i !== -1) { marcas.push([i, i + t.length]); i = plano.indexOf(t, i + t.length); }
  }
  marcas.sort((a, b) => a[0] - b[0]);
  const partes = [];
  let pos = 0;
  for (const [a, b] of marcas) {
    if (a < pos) continue;
    if (a > pos) partes.push(texto.slice(pos, a));
    partes.push(<mark key={a} style={{ background: 'rgba(217,165,92,0.32)', color: 'inherit', borderRadius: 2, padding: '0 1px' }}>{texto.slice(a, b)}</mark>);
    pos = b;
  }
  partes.push(texto.slice(pos));
  return partes;
}

function LinhaResultado({ bloco, detalhe, trecho, termos, onIr }) {
  return (
    <button
      onClick={() => onIr(bloco.materiaId, bloco.noteId)}
      className="busca-resultado"
      style={{
        display: 'block', width: '100%', textAlign: 'left', background: 'transparent', border: 'none',
        borderRadius: 9, padding: '8px 10px', cursor: 'pointer', marginBottom: 2,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap', marginBottom: 3 }}>
        <span style={{ fontSize: 10.5, color: AMBAR, background: 'rgba(217,165,92,0.12)', padding: '1px 6px', borderRadius: 5 }}>
          {ROTULO_TIPO[bloco.tipo] || 'Bloco'}
        </span>
        <span style={{ fontSize: 11.5, color: fraco(0.45) }}>{bloco.cadernoNome} › {bloco.materiaNome}</span>
      </div>
      {detalhe && <div style={{ fontSize: 12.5, color: TEXTO, marginBottom: 2 }}>{detalhe}</div>}
      <div style={{ fontSize: 12.5, color: fraco(detalhe ? 0.5 : 0.8), lineHeight: 1.45, overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>
        <Destacado texto={trecho} termos={termos} />
      </div>
    </button>
  );
}

export function PainelBusca({ cadernos, carregarNotas, consultaInicial = '', onIr, onFechar }) {
  const [consulta, setConsulta] = useState(consultaInicial);
  const [notasPor, setNotasPor] = useState({});
  const [lidas, setLidas] = useState(0);
  const [estado, setEstado] = useState('pronto');   // pronto | perguntando
  const [segundos, setSegundos] = useState(0);
  const [resposta, setResposta] = useState(null);   // { pergunta, resposta, referencias, cortado }
  const [erro, setErro] = useState(null);
  const entradaRef = useRef(null);

  const materias = useMemo(() => (cadernos || []).flatMap((c) => c.materias || []), [cadernos]);
  const total = materias.length;
  const carregando = lidas < total;

  // Lê todas as matérias uma vez, ao abrir (as abertas no canvas já estão salvas).
  useEffect(() => {
    let cancelado = false;
    (async () => {
      const fila = [...materias];
      const trabalhar = async () => {
        while (fila.length && !cancelado) {
          const m = fila.shift();
          let notas = [];
          try { notas = await carregarNotas(m.id); } catch (err) { /* matéria ilegível fica de fora */ }
          if (cancelado) return;
          setNotasPor((x) => ({ ...x, [m.id]: notas }));
          setLidas((n) => n + 1);
        }
      };
      await Promise.all([trabalhar(), trabalhar(), trabalhar()]);
    })();
    return () => { cancelado = true; };
  }, [materias, carregarNotas]);

  useEffect(() => {
    if (estado !== 'perguntando') return undefined;
    setSegundos(0);
    const id = setInterval(() => setSegundos((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [estado]);

  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape' && estado !== 'perguntando') onFechar(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [estado, onFechar]);

  const blocos = useMemo(() => indexar(cadernos, (id) => notasPor[id] || []), [cadernos, notasPor]);
  const termos = useMemo(() => termosDe(consulta), [consulta]);
  const achados = useMemo(() => buscarTexto(blocos, consulta), [blocos, consulta]);

  const disponivel = iaDisponivel();
  const podePerguntar = disponivel && !carregando && estado !== 'perguntando' && consulta.trim().length >= 3 && blocos.length > 0;

  const perguntar = async () => {
    if (!podePerguntar) return;
    setErro(null);
    setResposta(null);
    setEstado('perguntando');
    try {
      const { pedido, cortado } = montarPedidoBusca(consulta, blocos);
      const bruto = await perguntarAoCaderno(pedido);
      const lida = lerRespostaBusca(bruto, blocos);
      setResposta({ pergunta: consulta.trim(), cortado, ...lida });
    } catch (err) {
      setErro(typeof err === 'string' ? err : (err && err.message) || 'Não deu para perguntar agora.');
    } finally {
      setEstado('pronto');
    }
  };

  return (
    <div
      onMouseDown={(e) => e.stopPropagation()}
      onClick={estado === 'perguntando' ? undefined : onFechar}
      style={{
        position: 'fixed', inset: 0, zIndex: 4500, background: 'rgba(10,11,15,0.82)',
        backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'flex-start', justifyContent: 'center',
        paddingTop: '9vh', fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
      }}
    >
      <style>{'.busca-resultado:hover { background: rgba(232,227,216,0.06) !important; }'}</style>
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 640, maxWidth: '92vw', maxHeight: '82vh', display: 'flex', flexDirection: 'column',
          background: '#1d2029', border: `1px solid ${fraco(0.12)}`, borderRadius: 16,
          boxShadow: '0 24px 60px rgba(0,0,0,0.5)', overflow: 'hidden',
        }}
      >
        <div style={{ padding: '18px 20px 12px', borderBottom: `1px solid ${fraco(0.08)}` }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ color: AMBAR, display: 'flex' }}><Search size={18} /></span>
            <input
              ref={entradaRef}
              autoFocus
              value={consulta}
              onChange={(e) => { setConsulta(e.target.value); setErro(null); }}
              onKeyDown={(e) => { if (e.key === 'Enter') perguntar(); }}
              placeholder="Uma palavra, ou uma pergunta: onde anotei sobre mitocôndria?"
              style={{ flex: 1, background: 'transparent', border: 'none', outline: 'none', color: TEXTO, fontSize: 16, fontFamily: 'inherit' }}
            />
            {estado !== 'perguntando' && (
              <button onClick={onFechar} title="Fechar (Esc)" style={{ background: 'none', border: 'none', color: fraco(0.45), cursor: 'pointer', padding: 4, display: 'flex' }}>
                <X size={16} />
              </button>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 12 }}>
            <span style={{ flex: 1, color: fraco(0.38), fontSize: 11.5 }}>
              {carregando
                ? `Lendo seus cadernos... ${lidas} de ${total}`
                : `${blocos.length} blocos em ${total} ${total === 1 ? 'matéria' : 'matérias'}`}
            </span>
            {disponivel ? (
              <button
                onClick={perguntar}
                disabled={!podePerguntar}
                title="A IA lê seus cadernos e responde dizendo onde está"
                style={{
                  display: 'flex', alignItems: 'center', gap: 6, padding: '7px 13px', borderRadius: 9, border: 'none',
                  background: 'rgba(217,165,92,0.18)', color: AMBAR, fontSize: 12.5, fontWeight: 600,
                  cursor: podePerguntar ? 'pointer' : 'default', opacity: podePerguntar || estado === 'perguntando' ? 1 : 0.45,
                }}
              >
                <Sparkles size={13} />
                {estado === 'perguntando' ? `A IA está lendo... ${segundos}s` : 'Perguntar à IA'}
              </button>
            ) : (
              <span style={{ color: fraco(0.32), fontSize: 11.5 }}>Perguntar à IA: só no app instalado</span>
            )}
          </div>
        </div>

        <div style={{ overflowY: 'auto', padding: '10px 10px 14px' }}>
          {erro && <p style={{ color: '#d6828c', fontSize: 12.5, lineHeight: 1.5, margin: '4px 10px 12px' }}>{erro}</p>}

          {resposta && (
            <div style={{ margin: '4px 4px 16px', padding: '12px 12px 6px', borderRadius: 12, background: 'rgba(217,165,92,0.06)', border: '1px solid rgba(217,165,92,0.18)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: AMBAR, fontSize: 11.5, marginBottom: 6 }}>
                <Sparkles size={12} /> {resposta.pergunta}
              </div>
              <p style={{ color: TEXTO, fontSize: 13.5, lineHeight: 1.55, margin: '0 0 10px' }}>{resposta.resposta}</p>
              {resposta.cortado && (
                <p style={{ color: fraco(0.45), fontSize: 11.5, margin: '0 0 8px' }}>Seus cadernos passaram do limite de um pedido: a IA leu só parte deles.</p>
              )}
              {resposta.referencias.length > 0 && (
                <>
                  <div style={{ color: fraco(0.4), fontSize: 11, letterSpacing: 0.5, textTransform: 'uppercase', margin: '0 6px 4px' }}>Onde está</div>
                  {resposta.referencias.map(({ bloco, motivo }) => (
                    <LinhaResultado
                      key={bloco.ref}
                      bloco={bloco}
                      detalhe={motivo}
                      trecho={trechoEmVolta(bloco.texto, termos)}
                      termos={termos}
                      onIr={onIr}
                    />
                  ))}
                </>
              )}
            </div>
          )}

          {termos.length > 0 && (
            <>
              <div style={{ color: fraco(0.4), fontSize: 11, letterSpacing: 0.5, textTransform: 'uppercase', margin: '2px 10px 4px' }}>
                Com essas palavras {achados.length > 0 && `(${achados.length})`}
              </div>
              {achados.length === 0 ? (
                <p style={{ color: fraco(0.35), fontSize: 12.5, margin: '4px 10px' }}>
                  {carregando ? 'Ainda lendo os cadernos...' : 'Nenhum bloco tem todas essas palavras.'}
                  {!carregando && disponivel && ' Se for uma pergunta, tente "Perguntar à IA".'}
                </p>
              ) : achados.map(({ bloco, trecho }) => (
                <LinhaResultado key={bloco.ref} bloco={bloco} trecho={trecho} termos={termos} onIr={onIr} />
              ))}
            </>
          )}

          {!termos.length && !resposta && !erro && (
            <p style={{ color: fraco(0.35), fontSize: 12.5, lineHeight: 1.6, margin: '6px 10px' }}>
              Busca em textos, anotações, tabelas, flashcards, linhas do tempo e comentários de PDF de todos os cadernos.
              {disponivel && ' Para uma pergunta ("o que eu anotei sobre a Revolução Francesa?"), aperte Enter: a IA responde só com o que está nos seus cadernos e mostra onde.'}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
