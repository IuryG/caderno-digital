// Dashboard de desempenho.
//
// Sobre as cores: os gráficos usam UM tom (âmbar nas barras, verde na linha de
// acertos) em vez de uma paleta categórica. No gráfico por matéria a identidade
// já vem do rótulo ao lado da barra, então pintar cada uma de uma cor seria
// redundante — e a paleta de acentos do app reprova nos testes de separação para
// daltonismo quando usada como categórica. Um tom só resolve os dois problemas.
// O contraste de #d9a55c e #8ebf7a sobre #1d2029 passa de 3:1.

import React, { useState, useEffect, useMemo } from 'react';
import { ChevronLeft, Layers } from './icons.js';
import { hojeISO, deISO, MESES } from './planner-datas.js';
import { PROVAS_KEY, resumoDasProvas } from './prova.js';
import {
  ultimosDias, somar, percentualAcertos, sequencia, formatarDuracao,
  porMateriaAgregado, diaDe, gerarExemplo,
} from './metricas.js';

export const PERFIL_KEY = 'perfil';

const TEXTO = '#ece7db';
const AMBAR = '#d9a55c';
const VERDE = '#8ebf7a';
const fraco = (a) => `rgba(232,227,216,${a})`;

const DIAS_GRAFICO = 14;

// --- tooltip compartilhado ---------------------------------------------------

function Tooltip({ x, y, children }) {
  return (
    <div style={{
      position: 'absolute', left: `${x}%`, top: y, transform: 'translate(-50%, -100%)',
      background: '#12141b', border: `1px solid ${fraco(0.18)}`, borderRadius: 8,
      padding: '6px 9px', fontSize: 11.5, color: TEXTO, whiteSpace: 'nowrap',
      pointerEvents: 'none', zIndex: 5, boxShadow: '0 6px 18px rgba(0,0,0,0.5)',
    }}>
      {children}
    </div>
  );
}

const diaCurto = (iso) => {
  const d = deISO(iso);
  return `${d.getDate()}/${d.getMonth() + 1}`;
};

const diaLongo = (iso) => {
  const d = deISO(iso);
  return `${d.getDate()} de ${MESES[d.getMonth()]}`;
};

// --- gráfico: tempo por dia --------------------------------------------------

function GraficoTempo({ dias }) {
  const [alvo, setAlvo] = useState(null);

  const L = 560, A = 150, BASE = A - 22, TOPO = 14;
  const maxSeg = Math.max(...dias.map((d) => d.segundos), 3600);
  const larguraCol = L / dias.length;
  const larguraBarra = Math.min(larguraCol - 6, 30);
  const alturaDe = (seg) => (seg / maxSeg) * (BASE - TOPO);

  const indiceMax = dias.reduce((melhor, d, i) => (d.segundos > dias[melhor].segundos ? i : melhor), 0);

  return (
    <div style={{ position: 'relative' }}>
      <svg viewBox={`0 0 ${L} ${A}`} width="100%" style={{ display: 'block', overflow: 'visible' }}>
        {/* eixo recessivo */}
        <line x1="0" y1={BASE} x2={L} y2={BASE} stroke={fraco(0.12)} strokeWidth="1" />

        {dias.map((d, i) => {
          const x = i * larguraCol + (larguraCol - larguraBarra) / 2;
          const h = alturaDe(d.segundos);
          const ativo = alvo === i;
          return (
            <g key={d.iso}>
              {/* alvo de clique maior que a barra */}
              <rect
                x={i * larguraCol} y={TOPO - 8} width={larguraCol} height={BASE - TOPO + 8}
                fill="transparent"
                onMouseEnter={() => setAlvo(i)}
                onMouseLeave={() => setAlvo(null)}
              />
              {d.segundos > 0 && (
                <rect
                  x={x} y={BASE - h} width={larguraBarra} height={h}
                  rx="4" ry="4"
                  fill={AMBAR} opacity={ativo ? 1 : 0.82}
                  pointerEvents="none"
                />
              )}
              <text
                x={i * larguraCol + larguraCol / 2} y={A - 5}
                textAnchor="middle" fontSize="9.5"
                fill={ativo ? fraco(0.7) : fraco(0.3)}
                pointerEvents="none"
              >
                {diaCurto(d.iso)}
              </text>
            </g>
          );
        })}

        {/* rótulo direto só no maior dia */}
        {dias[indiceMax].segundos > 0 && (
          <text
            x={indiceMax * larguraCol + larguraCol / 2}
            y={BASE - alturaDe(dias[indiceMax].segundos) - 6}
            textAnchor="middle" fontSize="10.5" fill={fraco(0.55)}
          >
            {formatarDuracao(dias[indiceMax].segundos)}
          </text>
        )}
      </svg>

      {alvo !== null && (
        <Tooltip x={((alvo + 0.5) / dias.length) * 100} y={-4}>
          <strong style={{ color: AMBAR }}>{formatarDuracao(dias[alvo].segundos)}</strong>
          {' · '}{diaLongo(dias[alvo].iso)}
        </Tooltip>
      )}
    </div>
  );
}

// --- gráfico: acertos por dia ------------------------------------------------

function GraficoAcertos({ dias }) {
  const [alvo, setAlvo] = useState(null);

  const L = 560, A = 130, BASE = A - 22, TOPO = 12;
  const larguraCol = L / dias.length;
  const yDe = (pct) => BASE - (pct / 100) * (BASE - TOPO);

  const pontos = dias.map((d, i) => {
    const pct = percentualAcertos(d.revisoes, d.acertos);
    return pct === null ? null : { i, pct, x: i * larguraCol + larguraCol / 2, y: yDe(pct), ...d };
  });

  // Quebra a linha nos dias sem revisão. Ligar os pontos por cima do buraco
  // inventaria um desempenho que não foi medido.
  const trechos = [];
  let atual = [];
  for (const p of pontos) {
    if (p) atual.push(p);
    else { if (atual.length) trechos.push(atual); atual = []; }
  }
  if (atual.length) trechos.push(atual);

  const comDados = pontos.filter(Boolean);
  const ultimo = comDados[comDados.length - 1];

  if (comDados.length === 0) {
    return <p style={{ color: fraco(0.28), fontSize: 12.5, margin: '18px 0' }}>Nenhuma revisão de flashcard ainda.</p>;
  }

  return (
    <div style={{ position: 'relative' }}>
      <svg viewBox={`0 0 ${L} ${A}`} width="100%" style={{ display: 'block', overflow: 'visible' }}>
        {[0, 50, 100].map((pct) => (
          <g key={pct}>
            <line x1="0" y1={yDe(pct)} x2={L} y2={yDe(pct)} stroke={fraco(pct === 0 ? 0.12 : 0.06)} strokeWidth="1" />
            <text x={L + 4} y={yDe(pct) + 3} fontSize="9" fill={fraco(0.25)}>{pct}%</text>
          </g>
        ))}

        {trechos.map((trecho, k) => (
          trecho.length > 1 && (
            <polyline
              key={k}
              points={trecho.map((p) => `${p.x},${p.y}`).join(' ')}
              fill="none" stroke={VERDE} strokeWidth="2"
              strokeLinecap="round" strokeLinejoin="round"
            />
          )
        ))}

        {comDados.map((p) => (
          <circle
            key={p.i} cx={p.x} cy={p.y} r={alvo === p.i ? 5.5 : 4}
            fill={VERDE} stroke="#1d2029" strokeWidth="2"
            pointerEvents="none"
          />
        ))}

        {dias.map((d, i) => (
          <rect
            key={d.iso}
            x={i * larguraCol} y={TOPO - 10} width={larguraCol} height={BASE - TOPO + 10}
            fill="transparent"
            onMouseEnter={() => setAlvo(pontos[i] ? i : null)}
            onMouseLeave={() => setAlvo(null)}
          />
        ))}

        {ultimo && (
          <text x={ultimo.x} y={ultimo.y - 10} textAnchor="end" fontSize="10.5" fill={fraco(0.55)}>
            {ultimo.pct}%
          </text>
        )}
      </svg>

      {alvo !== null && pontos[alvo] && (
        <Tooltip x={((alvo + 0.5) / dias.length) * 100} y={-4}>
          <strong style={{ color: VERDE }}>{pontos[alvo].pct}%</strong>
          {' · '}{pontos[alvo].acertos} de {pontos[alvo].revisoes} · {diaLongo(pontos[alvo].iso)}
        </Tooltip>
      )}
    </div>
  );
}

// --- por matéria -------------------------------------------------------------

function PorMateria({ dias, nomeDaMateria }) {
  const total = porMateriaAgregado(dias);
  const linhas = Object.entries(total)
    .map(([id, segundos]) => ({ id, segundos, nome: nomeDaMateria(id) || 'Matéria removida' }))
    .sort((a, b) => b.segundos - a.segundos)
    .slice(0, 6);

  if (linhas.length === 0) {
    return <p style={{ color: fraco(0.28), fontSize: 12.5, margin: '18px 0' }}>Nada registrado nos últimos 7 dias.</p>;
  }
  const maior = linhas[0].segundos;

  return (
    <div style={{ marginTop: 4 }}>
      {/* Rótulo e duração em cima, barra de largura cheia embaixo. Numa linha
          só, o nome e o valor (larguras fixas) espremiam a barra até 4px em
          janela estreita — justo o elemento que carrega a informação. */}
      {linhas.map((l) => (
        <div key={l.id} style={{ marginBottom: 13 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10, marginBottom: 5 }}>
            <span style={{
              color: fraco(0.65), fontSize: 12.5, minWidth: 0,
              whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
            }}>
              {l.nome}
            </span>
            <span style={{ color: fraco(0.5), fontSize: 12, flexShrink: 0 }}>
              {formatarDuracao(l.segundos)}
            </span>
          </div>
          <div style={{ height: 10, background: fraco(0.04), borderRadius: 3, overflow: 'hidden' }}>
            <div style={{ width: `${(l.segundos / maior) * 100}%`, height: '100%', background: AMBAR, opacity: 0.82, borderRadius: 3 }} />
          </div>
        </div>
      ))}
    </div>
  );
}

// --- provas ------------------------------------------------------------------

// Uma marca por prova, em ordem; o eixo é a sequência de provas, não o
// calendário (provas não têm "dia sem prova" para mostrar como buraco).
function GraficoProvas({ serie }) {
  const [alvo, setAlvo] = useState(null);
  const L = 560, A = 130, BASE = A - 22, TOPO = 12;
  const passo = serie.length > 1 ? L / (serie.length - 1) : 0;
  const yDe = (pct) => BASE - (pct / 100) * (BASE - TOPO);
  const pontos = serie.map((p, i) => ({ ...p, x: serie.length > 1 ? i * passo : L / 2, y: yDe(p.pct) }));
  const corDe = (pct) => (pct >= 70 ? VERDE : pct >= 50 ? AMBAR : '#d6828c');
  const ultimo = pontos[pontos.length - 1];

  return (
    <div style={{ position: 'relative' }}>
      <svg viewBox={`-8 0 ${L + 16} ${A}`} width="100%" style={{ display: 'block', overflow: 'visible' }}>
        {[0, 50, 100].map((pct) => (
          <g key={pct}>
            <line x1="-8" y1={yDe(pct)} x2={L + 8} y2={yDe(pct)} stroke={fraco(pct === 0 ? 0.12 : 0.06)} strokeWidth="1" />
            <text x={L + 12} y={yDe(pct) + 3} fontSize="9" fill={fraco(0.25)}>{pct}%</text>
          </g>
        ))}
        {pontos.length > 1 && (
          <polyline points={pontos.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke={fraco(0.25)} strokeWidth="1.5" strokeLinejoin="round" />
        )}
        {pontos.map((p, i) => (
          <circle key={p.id} cx={p.x} cy={p.y} r={alvo === i ? 6 : 4.5} fill={corDe(p.pct)} stroke="#1d2029" strokeWidth="2" pointerEvents="none" />
        ))}
        {pontos.map((p, i) => (
          <rect
            key={`r-${p.id}`}
            x={p.x - Math.max(passo, 24) / 2} y={TOPO - 10} width={Math.max(passo, 24)} height={BASE - TOPO + 10}
            fill="transparent"
            onMouseEnter={() => setAlvo(i)} onMouseLeave={() => setAlvo(null)}
          />
        ))}
        {ultimo && (
          <text x={ultimo.x} y={ultimo.y - 10} textAnchor={pontos.length > 1 ? 'end' : 'middle'} fontSize="10.5" fill={fraco(0.55)}>{ultimo.pct}%</text>
        )}
      </svg>
      {alvo !== null && pontos[alvo] && (
        <Tooltip x={(pontos[alvo].x / L) * 100} y={-4}>
          <strong style={{ color: corDe(pontos[alvo].pct) }}>{pontos[alvo].pct}%</strong>
          {' · '}{pontos[alvo].acertos} de {pontos[alvo].total} · {new Date(pontos[alvo].inicio).toLocaleDateString('pt-BR')}
        </Tooltip>
      )}
    </div>
  );
}

function Provas({ resumo }) {
  if (!resumo.total) {
    // sem prova, nada de 0%: zero diria que você errou tudo
    return <p style={{ color: fraco(0.28), fontSize: 12.5, margin: '18px 0' }}>Nenhuma prova feita ainda. Faça uma pelo botão Prova, na tela inicial.</p>;
  }
  return (
    <>
      <div style={{ display: 'flex', gap: 22, flexWrap: 'wrap', marginBottom: 14 }}>
        <span style={{ color: fraco(0.5), fontSize: 12.5 }}>
          <strong style={{ color: TEXTO, fontWeight: 600 }}>{resumo.total}</strong> {resumo.total === 1 ? 'prova feita' : 'provas feitas'}
        </span>
        <span style={{ color: fraco(0.5), fontSize: 12.5 }}>
          {resumo.total === 1 ? 'nota' : `média das ${Math.min(5, resumo.total)} últimas`}:{' '}
          <strong style={{ color: VERDE, fontWeight: 600 }}>{resumo.mediaRecente}%</strong>
        </span>
      </div>
      <GraficoProvas serie={resumo.serie} />
      <div style={{ marginTop: 18 }}>
        <div style={{ color: fraco(0.3), fontSize: 11.5, marginBottom: 9 }}>Acertos por matéria, em todas as provas (as mais fracas primeiro)</div>
        {resumo.porMateria.map((m) => (
          <div key={m.materiaId} style={{ marginBottom: 11 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, marginBottom: 5 }}>
              <span style={{ color: fraco(0.65), fontSize: 12.5, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{m.nome}</span>
              <span style={{ color: fraco(0.5), fontSize: 12, flexShrink: 0 }}>{m.pct}% · {m.acertos} de {m.total}</span>
            </div>
            <div style={{ height: 8, background: fraco(0.04), borderRadius: 3, overflow: 'hidden' }}>
              <div style={{ width: `${Math.max(m.pct, 1.5)}%`, height: '100%', background: VERDE, opacity: 0.8, borderRadius: 3 }} />
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

// --- números de destaque -----------------------------------------------------

function Tile({ rotulo, valor, sufixo, cor }) {
  return (
    <div style={{
      flex: '1 1 150px', minWidth: 140,
      background: 'rgba(232,227,216,0.03)', border: `1px solid ${fraco(0.08)}`,
      borderRadius: 13, padding: '15px 17px',
    }}>
      <div style={{ color: fraco(0.4), fontSize: 11.5, marginBottom: 9 }}>
        {rotulo}
      </div>
      <div style={{ color: cor || TEXTO, fontSize: 27, fontFamily: 'Georgia, serif', lineHeight: 1 }}>
        {valor}
        {sufixo && <span style={{ fontSize: 13, color: fraco(0.35), marginLeft: 5, fontFamily: 'inherit' }}>{sufixo}</span>}
      </div>
    </div>
  );
}

function Secao({ titulo, sub, children }) {
  return (
    <div style={{ marginBottom: 34 }}>
      <div style={{ color: fraco(0.35), fontSize: 12, letterSpacing: 1, textTransform: 'uppercase', marginBottom: 2 }}>
        {titulo}
      </div>
      {sub && <div style={{ color: fraco(0.25), fontSize: 11.5, marginBottom: 12 }}>{sub}</div>}
      {children}
    </div>
  );
}

// --- tela --------------------------------------------------------------------

export function DashboardScreen({ store, cadernos, metricas, email, onBack }) {
  const [nome, setNome] = useState('');
  const [editandoNome, setEditandoNome] = useState(false);
  const [carregado, setCarregado] = useState(false);
  const [exemplo, setExemplo] = useState(false);
  const [hoje] = useState(hojeISO);
  const [provas, setProvas] = useState([]);

  useEffect(() => {
    let cancelado = false;
    (async () => {
      try {
        const perfil = await store.load(PERFIL_KEY);
        if (!cancelado && perfil && perfil.nome) setNome(perfil.nome);
      } catch (err) {
        /* sem perfil ainda */
      } finally {
        if (!cancelado) setCarregado(true);
      }
    })();
    store.load(PROVAS_KEY)
      .then((d) => { if (!cancelado && d && Array.isArray(d.provas)) setProvas(d.provas); })
      .catch(() => {});
    return () => { cancelado = true; };
  }, [store]);

  const salvarNome = (valor) => {
    setNome(valor);
    setEditandoNome(false);
    if (carregado) store.save(PERFIL_KEY, { nome: valor.trim() });
  };

  const materias = useMemo(() => {
    const lista = [];
    for (const c of cadernos || []) for (const m of c.materias || []) lista.push({ id: m.id, nome: m.name });
    return lista;
  }, [cadernos]);

  const nomeDaMateria = (id) => {
    const m = materias.find((x) => x.id === id);
    return m ? m.nome : null;
  };

  // Dados de exemplo nunca são gravados: entram só aqui, na hora de desenhar.
  const dadosExemplo = useMemo(
    () => gerarExemplo(hoje, materias.length ? materias.slice(0, 3).map((m) => m.id) : ['mat-a', 'mat-b', 'mat-c']),
    [hoje, materias]
  );
  const fonte = exemplo ? dadosExemplo : metricas;

  const diasGrafico = useMemo(() => ultimosDias(fonte, hoje, DIAS_GRAFICO), [fonte, hoje]);
  const seteDias = useMemo(() => ultimosDias(fonte, hoje, 7), [fonte, hoje]);
  const totalSete = useMemo(() => somar(seteDias), [seteDias]);
  const deHoje = diaDe(fonte, hoje);
  const pctSete = percentualAcertos(totalSete.revisoes, totalSete.acertos);
  const streak = sequencia(fonte, hoje);

  const temDadosReais = Object.keys((metricas && metricas.dias) || {}).length > 0;
  const resumoProvas = useMemo(() => resumoDasProvas(provas, nomeDaMateria), [provas, materias]); // eslint-disable-line react-hooks/exhaustive-deps
  const primeiroNome = (nome || (email ? email.split('@')[0] : '') || 'estudante').split(' ')[0];

  return (
    <div style={{
      width: '100%', height: '100vh', overflowY: 'auto', boxSizing: 'border-box',
      backgroundColor: '#101218',
      backgroundImage: `linear-gradient(${fraco(0.035)} 1px, transparent 1px), linear-gradient(90deg, ${fraco(0.035)} 1px, transparent 1px)`,
      backgroundSize: '26px 26px',
      fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
      padding: '70px 34px 60px',
    }}>
      <button
        onClick={onBack}
        style={{
          position: 'fixed', top: 16, left: 16, zIndex: 10,
          display: 'flex', alignItems: 'center', gap: 6,
          background: 'rgba(29,32,41,0.9)', backdropFilter: 'blur(10px)',
          border: `1px solid ${fraco(0.12)}`, borderRadius: 10, padding: '8px 14px',
          color: TEXTO, cursor: 'pointer', fontSize: 13,
        }}
      >
        <ChevronLeft size={15} /> Cadernos
      </button>

      <div style={{ maxWidth: 780, margin: '0 auto' }}>
        {/* saudação */}
        <div style={{ marginBottom: 26 }}>
          {editandoNome ? (
            <input
              autoFocus
              defaultValue={nome}
              onBlur={(e) => salvarNome(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') salvarNome(e.target.value); }}
              placeholder="Seu nome"
              style={{
                background: 'rgba(232,227,216,0.06)', border: `1px solid ${fraco(0.15)}`,
                borderRadius: 9, padding: '6px 11px', color: TEXTO, fontSize: 24,
                fontFamily: 'Georgia, serif', outline: 'none', width: 300, maxWidth: '100%',
              }}
            />
          ) : (
            <h1
              onClick={() => setEditandoNome(true)}
              title="Clique para mudar seu nome"
              style={{ color: TEXTO, fontFamily: 'Georgia, serif', fontSize: 'clamp(21px, 5vw, 27px)', fontWeight: 400, margin: 0, cursor: 'text' }}
            >
              Olá, {primeiroNome} 👋
            </h1>
          )}
        </div>

        {exemplo && (
          <div style={{
            background: 'rgba(217,165,92,0.12)', border: '1px solid rgba(217,165,92,0.32)',
            borderRadius: 10, padding: '9px 13px', marginBottom: 20,
            color: AMBAR, fontSize: 12.5, lineHeight: 1.5,
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            gap: 10, flexWrap: 'wrap',
          }}>
            <span style={{ flex: '1 1 200px', minWidth: 0 }}>
              Dados de exemplo — nada disso foi estudado de verdade, e nada é salvo.
            </span>
            <button
              onClick={() => setExemplo(false)}
              style={{ background: 'none', border: `1px solid ${fraco(0.2)}`, borderRadius: 7, color: AMBAR, cursor: 'pointer', padding: '4px 10px', fontSize: 12, whiteSpace: 'nowrap' }}
            >
              Ver meus dados
            </button>
          </div>
        )}

        {/* números */}
        <div style={{ display: 'flex', gap: 11, flexWrap: 'wrap', marginBottom: 34 }}>
          <Tile rotulo="📚 Estudado hoje" valor={formatarDuracao(deHoje.segundos)} />
          <Tile rotulo="🎯 Questões hoje" valor={deHoje.revisoes} />
          <Tile
            rotulo="✅ Acertos"
            valor={pctSete === null ? '—' : `${pctSete}%`}
            sufixo={pctSete === null ? 'sem revisões' : '7 dias'}
            cor={pctSete === null ? fraco(0.3) : VERDE}
          />
          <Tile rotulo="🔥 Sequência" valor={streak} sufixo={streak === 1 ? 'dia' : 'dias'} cor={streak > 0 ? AMBAR : fraco(0.3)} />
        </div>

        {!temDadosReais && !exemplo ? (
          <div style={{
            background: 'rgba(232,227,216,0.03)', border: `1px dashed ${fraco(0.14)}`,
            borderRadius: 14, padding: '30px 26px', textAlign: 'center',
          }}>
            <div style={{ color: fraco(0.5), marginBottom: 10 }}><Layers size={24} /></div>
            <div style={{ color: TEXTO, fontSize: 15, marginBottom: 8, fontFamily: 'Georgia, serif' }}>
              Ainda não há nada pra mostrar
            </div>
            <p style={{ color: fraco(0.4), fontSize: 13, lineHeight: 1.6, margin: '0 auto 20px', maxWidth: 420 }}>
              O tempo começa a ser contado quando você abre uma matéria, e as
              questões quando você usa o modo de revisão. Volte aqui depois de
              estudar um pouco.
            </p>
            <button
              onClick={() => setExemplo(true)}
              style={{ background: 'rgba(217,165,92,0.18)', color: AMBAR, border: 'none', borderRadius: 8, cursor: 'pointer', padding: '9px 18px', fontSize: 13, fontWeight: 600 }}
            >
              Ver com dados de exemplo
            </button>
          </div>
        ) : (
          <>
            <Secao titulo="Tempo de estudo" sub={`Últimos ${DIAS_GRAFICO} dias`}>
              <GraficoTempo dias={diasGrafico} />
            </Secao>

            <Secao titulo="Taxa de acertos" sub="Revisões de flashcard, por dia">
              <GraficoAcertos dias={diasGrafico} />
            </Secao>

            <Secao titulo="Por matéria" sub="Últimos 7 dias">
              <PorMateria dias={seteDias} nomeDaMateria={nomeDaMateria} />
            </Secao>

            {!exemplo && (
              <button
                onClick={() => setExemplo(true)}
                style={{ background: 'none', border: `1px solid ${fraco(0.12)}`, borderRadius: 8, color: fraco(0.4), cursor: 'pointer', padding: '7px 13px', fontSize: 12, marginBottom: 34 }}
              >
                Ver com dados de exemplo
              </button>
            )}
          </>
        )}

        {/* provas são dados reais: não aparecem misturadas aos de exemplo */}
        {!exemplo && (
          <div style={{ marginTop: temDadosReais ? 0 : 34 }}>
            <Secao titulo="Provas" sub="Nota de cada prova, da mais antiga para a mais recente">
              <Provas resumo={resumoProvas} />
            </Secao>
          </div>
        )}
      </div>
    </div>
  );
}
