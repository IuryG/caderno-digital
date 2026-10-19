// Planner de estudos: calendário, provas, trabalhos, metas e a rotina semanal.
//
// Tudo vive num documento só ('planner'), então a sincronização e o histórico
// que já existem valem aqui de graça — nada de camada nova de persistência.

import React, { useState, useEffect, useMemo } from 'react';
import { Calendar, Clock, Plus, X, Check, Trash2, ChevronLeft, ChevronRight, Flag, Sino } from './icons.js';
import { calcularAvisos, configDe } from './avisos.js';
import { PainelAvisos } from './painel-avisos.jsx';
import {
  DIAS_SEMANA, MESES, hojeISO, gradeDoMes, mesAnterior, mesSeguinte,
  proximos, atrasados, itensDoDia, rotuloPrazo, rotuloData, diaDaSemana, diasEntre,
} from './planner-datas.js';

export const PLANNER_KEY = 'planner';

export const TIPOS = {
  prova:    { rotulo: 'Prova',    cor: '#d6828c' },
  trabalho: { rotulo: 'Trabalho', cor: '#7aa2bf' },
  meta:     { rotulo: 'Meta',     cor: '#8ebf7a' },
  estudo:   { rotulo: 'Estudo',   cor: '#d9a55c' },
};

const novoId = (p) => `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

const FUNDO = '#101218';
const PAINEL = '#1d2029';
const TEXTO = '#ece7db';
const fraco = (a) => `rgba(232,227,216,${a})`;

const campo = {
  width: '100%', boxSizing: 'border-box',
  background: 'rgba(232,227,216,0.06)', border: `1px solid ${fraco(0.15)}`,
  borderRadius: 9, padding: '9px 11px', color: TEXTO, fontSize: 13.5,
  outline: 'none', fontFamily: 'inherit',
};

const botaoPrimario = {
  background: 'rgba(217,165,92,0.18)', color: '#d9a55c', border: 'none',
  borderRadius: 8, cursor: 'pointer', padding: '9px 18px', fontSize: 13, fontWeight: 600,
};

const botaoTexto = {
  background: 'transparent', border: 'none', color: fraco(0.5),
  cursor: 'pointer', padding: '9px 14px', fontSize: 13,
};

// --- formulário de item ------------------------------------------------------

function ItemForm({ inicial, materias, onSalvar, onExcluir, onFechar }) {
  const [tipo, setTipo] = useState(inicial.tipo || 'prova');
  const [titulo, setTitulo] = useState(inicial.titulo || '');
  const [data, setData] = useState(inicial.data || hojeISO());
  const [hora, setHora] = useState(inicial.hora || '');
  const [materiaId, setMateriaId] = useState(inicial.materiaId || '');
  const [nota, setNota] = useState(inicial.nota || '');
  const [aviso, setAviso] = useState(null);

  const salvar = () => {
    const t = titulo.trim();
    if (!t) { setAviso('Dê um nome pra você reconhecer depois.'); return; }
    if (!data) { setAviso('Escolha a data.'); return; }
    onSalvar({
      ...inicial,
      id: inicial.id || novoId('item'),
      tipo, titulo: t, data,
      hora: hora || null,
      materiaId: materiaId || null,
      nota: nota.trim() || null,
      concluido: !!inicial.concluido,
    });
  };

  return (
    <div
      onClick={onFechar}
      style={{
        position: 'fixed', inset: 0, zIndex: 4000, background: 'rgba(10,11,15,0.85)',
        backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 420, maxWidth: '92vw', maxHeight: '88vh', overflowY: 'auto',
          background: PAINEL, border: `1px solid ${fraco(0.12)}`, borderRadius: 16,
          padding: 24, boxShadow: '0 24px 60px rgba(0,0,0,0.5)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
          <div style={{ color: TEXTO, fontSize: 17, fontFamily: 'Georgia, serif' }}>
            {inicial.id ? 'Editar' : 'Novo compromisso'}
          </div>
          <button onClick={onFechar} style={{ background: 'none', border: 'none', color: fraco(0.45), cursor: 'pointer', padding: 4 }}>
            <X size={16} />
          </button>
        </div>

        <div style={{ display: 'flex', gap: 6, marginBottom: 14, flexWrap: 'wrap' }}>
          {Object.entries(TIPOS).map(([chave, def]) => (
            <button
              key={chave}
              onClick={() => setTipo(chave)}
              style={{
                flex: '1 1 70px', border: `1px solid ${tipo === chave ? def.cor : fraco(0.14)}`,
                background: tipo === chave ? `${def.cor}22` : 'transparent',
                color: tipo === chave ? def.cor : fraco(0.55),
                borderRadius: 8, padding: '7px 4px', fontSize: 12.5, cursor: 'pointer',
              }}
            >
              {def.rotulo}
            </button>
          ))}
        </div>

        <input
          autoFocus
          value={titulo}
          onChange={(e) => setTitulo(e.target.value)}
          placeholder={tipo === 'meta' ? 'Ex: terminar o capítulo 4' : 'Ex: Prova de Biologia — cap. 1 a 3'}
          style={{ ...campo, marginBottom: 10 }}
        />

        <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
          <label style={{ flex: 2 }}>
            <span style={{ display: 'block', color: fraco(0.4), fontSize: 11.5, marginBottom: 4 }}>Data</span>
            <input type="date" value={data} onChange={(e) => setData(e.target.value)} style={campo} />
          </label>
          <label style={{ flex: 1 }}>
            <span style={{ display: 'block', color: fraco(0.4), fontSize: 11.5, marginBottom: 4 }}>Hora (opcional)</span>
            <input type="time" value={hora} onChange={(e) => setHora(e.target.value)} style={campo} />
          </label>
        </div>

        {materias.length > 0 && (
          <label style={{ display: 'block', marginBottom: 10 }}>
            <span style={{ display: 'block', color: fraco(0.4), fontSize: 11.5, marginBottom: 4 }}>Matéria (opcional)</span>
            <select value={materiaId} onChange={(e) => setMateriaId(e.target.value)} style={campo}>
              <option value="">—</option>
              {materias.map((m) => (
                <option key={m.id} value={m.id}>{m.caderno} · {m.nome}</option>
              ))}
            </select>
          </label>
        )}

        <textarea
          value={nota}
          onChange={(e) => setNota(e.target.value)}
          rows={2}
          placeholder="Anotação (opcional)"
          style={{ ...campo, resize: 'vertical', lineHeight: 1.5 }}
        />

        {aviso && <p style={{ color: '#d9a55c', fontSize: 12, margin: '10px 0 0' }}>{aviso}</p>}

        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', alignItems: 'center', marginTop: 18 }}>
          {inicial.id && (
            <button
              onClick={() => onExcluir(inicial.id)}
              title="Excluir"
              style={{ ...botaoTexto, color: '#d6828c', marginRight: 'auto', display: 'flex', alignItems: 'center', gap: 5 }}
            >
              <Trash2 size={14} /> Excluir
            </button>
          )}
          <button onClick={onFechar} style={botaoTexto}>Cancelar</button>
          <button onClick={salvar} style={botaoPrimario}>Salvar</button>
        </div>
      </div>
    </div>
  );
}

// --- lista lateral -----------------------------------------------------------

function LinhaItem({ item, materiaNome, onAbrir, onAlternar, sufixo }) {
  const def = TIPOS[item.tipo] || TIPOS.estudo;
  return (
    <div style={{
      display: 'flex', alignItems: 'flex-start', gap: 9,
      padding: '9px 10px', borderRadius: 9, marginBottom: 5,
      background: 'rgba(232,227,216,0.03)',
    }}>
      <button
        onClick={() => onAlternar(item.id)}
        title={item.concluido ? 'Marcar como não feito' : 'Marcar como feito'}
        style={{
          flexShrink: 0, marginTop: 1, width: 17, height: 17, borderRadius: 5, cursor: 'pointer',
          border: `1px solid ${item.concluido ? '#8ebf7a' : fraco(0.25)}`,
          background: item.concluido ? 'rgba(142,191,122,0.18)' : 'transparent',
          color: '#8ebf7a', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0,
        }}
      >
        {item.concluido && <Check size={11} />}
      </button>

      <div onClick={() => onAbrir(item)} style={{ flex: 1, cursor: 'pointer', minWidth: 0 }}>
        <div style={{
          color: item.concluido ? fraco(0.35) : TEXTO, fontSize: 13,
          textDecoration: item.concluido ? 'line-through' : 'none',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>
          {item.titulo}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 3, flexWrap: 'wrap' }}>
          <span style={{ color: def.cor, fontSize: 10.5, background: `${def.cor}1f`, padding: '1px 6px', borderRadius: 5 }}>
            {def.rotulo}
          </span>
          <span style={{ color: fraco(0.35), fontSize: 11 }}>
            {sufixo}{item.hora ? ` · ${item.hora}` : ''}
          </span>
          {materiaNome && <span style={{ color: fraco(0.3), fontSize: 11 }}>· {materiaNome}</span>}
        </div>
      </div>
    </div>
  );
}

// --- rotina semanal ----------------------------------------------------------

function Rotina({ blocos, materias, onAdicionar, onRemover }) {
  const [dia, setDia] = useState(1);
  const [inicio, setInicio] = useState('19:00');
  const [fim, setFim] = useState('20:30');
  const [titulo, setTitulo] = useState('');
  const [aviso, setAviso] = useState(null);

  const adicionar = () => {
    const t = titulo.trim();
    if (!t) { setAviso('Diga o que você estuda nesse horário.'); return; }
    if (fim <= inicio) { setAviso('O fim tem que ser depois do início.'); return; }
    setAviso(null);
    onAdicionar({ id: novoId('rot'), diaSemana: dia, inicio, fim, titulo: t });
    setTitulo('');
  };

  return (
    <div style={{ maxWidth: 940 }}>
      <p style={{ color: fraco(0.45), fontSize: 13, lineHeight: 1.6, margin: '0 0 18px' }}>
        Seus horários fixos de estudo — o que se repete toda semana. Compromissos
        com data marcada ficam no calendário.
      </p>

      <div style={{
        display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end',
        background: 'rgba(232,227,216,0.03)', border: `1px solid ${fraco(0.08)}`,
        borderRadius: 12, padding: 14, marginBottom: 22,
      }}>
        <label style={{ flex: '1 1 110px' }}>
          <span style={{ display: 'block', color: fraco(0.4), fontSize: 11.5, marginBottom: 4 }}>Dia</span>
          <select value={dia} onChange={(e) => setDia(Number(e.target.value))} style={campo}>
            {DIAS_SEMANA.map((d, i) => <option key={i} value={i}>{d}</option>)}
          </select>
        </label>
        <label style={{ flex: '0 1 96px' }}>
          <span style={{ display: 'block', color: fraco(0.4), fontSize: 11.5, marginBottom: 4 }}>Início</span>
          <input type="time" value={inicio} onChange={(e) => setInicio(e.target.value)} style={campo} />
        </label>
        <label style={{ flex: '0 1 96px' }}>
          <span style={{ display: 'block', color: fraco(0.4), fontSize: 11.5, marginBottom: 4 }}>Fim</span>
          <input type="time" value={fim} onChange={(e) => setFim(e.target.value)} style={campo} />
        </label>
        <label style={{ flex: '2 1 200px' }}>
          <span style={{ display: 'block', color: fraco(0.4), fontSize: 11.5, marginBottom: 4 }}>O quê</span>
          <input
            value={titulo}
            onChange={(e) => setTitulo(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') adicionar(); }}
            placeholder="Ex: Matemática"
            style={campo}
          />
        </label>
        <button onClick={adicionar} style={{ ...botaoPrimario, display: 'flex', alignItems: 'center', gap: 5 }}>
          <Plus size={14} /> Adicionar
        </button>
      </div>

      {aviso && <p style={{ color: '#d9a55c', fontSize: 12.5, margin: '-12px 0 18px' }}>{aviso}</p>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(118px, 1fr))', gap: 10 }}>
        {DIAS_SEMANA.map((nome, i) => {
          const doDia = blocos.filter((b) => b.diaSemana === i).sort((a, b) => a.inicio.localeCompare(b.inicio));
          return (
            <div key={i} style={{
              background: 'rgba(232,227,216,0.02)', border: `1px solid ${fraco(0.08)}`,
              borderRadius: 11, padding: 11, minHeight: 108,
            }}>
              <div style={{ color: fraco(0.4), fontSize: 11, letterSpacing: 1, textTransform: 'uppercase', marginBottom: 9 }}>
                {nome}
              </div>
              {doDia.length === 0 && <div style={{ color: fraco(0.18), fontSize: 11.5 }}>livre</div>}
              {doDia.map((b) => (
                <div key={b.id} style={{
                  background: 'rgba(217,165,92,0.1)', border: '1px solid rgba(217,165,92,0.22)',
                  borderRadius: 7, padding: '6px 8px', marginBottom: 5, position: 'relative',
                }}>
                  <div style={{ color: '#d9a55c', fontSize: 10.5, marginBottom: 2 }}>{b.inicio}–{b.fim}</div>
                  <div style={{ color: TEXTO, fontSize: 12, paddingRight: 14, wordBreak: 'break-word' }}>{b.titulo}</div>
                  <button
                    onClick={() => onRemover(b.id)}
                    title="Remover"
                    style={{ position: 'absolute', top: 4, right: 4, background: 'none', border: 'none', color: fraco(0.3), cursor: 'pointer', padding: 2 }}
                  >
                    <X size={11} />
                  </button>
                </div>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// --- tela --------------------------------------------------------------------

export function PlannerScreen({ store, cadernos, onBack, onDados }) {
  const [aba, setAba] = useState('calendario');
  const [dados, setDados] = useState({ itens: [], rotina: [], avisos: null });
  const [carregado, setCarregado] = useState(false);
  const [editando, setEditando] = useState(null);
  const [painelAvisos, setPainelAvisos] = useState(false);
  const [hoje] = useState(hojeISO);
  const [ref, setRef] = useState(() => {
    const d = new Date();
    return { ano: d.getFullYear(), mes: d.getMonth() + 1 };
  });
  const [diaAberto, setDiaAberto] = useState(hoje);

  useEffect(() => {
    let cancelado = false;
    (async () => {
      try {
        const salvo = await store.load(PLANNER_KEY);
        if (!cancelado && salvo) {
          setDados({
            itens: Array.isArray(salvo.itens) ? salvo.itens : [],
            rotina: Array.isArray(salvo.rotina) ? salvo.rotina : [],
            avisos: salvo.avisos || null,
          });
        }
      } catch (err) {
        /* nada salvo ainda */
      } finally {
        if (!cancelado) setCarregado(true);
      }
    })();
    return () => { cancelado = true; };
  }, [store]);

  useEffect(() => {
    if (!carregado) return;
    // os avisos (no App) refazem a agenda com o planner novo
    if (onDados) onDados(dados);
    const t = setTimeout(() => { store.save(PLANNER_KEY, dados); }, 600);
    return () => clearTimeout(t);
  }, [dados, carregado, store, onDados]);

  const configAvisos = useMemo(() => configDe(dados), [dados]);
  const proximosAvisos = useMemo(() => (painelAvisos ? calcularAvisos(dados, new Date(), configAvisos) : []), [painelAvisos, dados, configAvisos]);

  const materias = useMemo(() => {
    const lista = [];
    for (const c of cadernos || []) {
      for (const m of c.materias || []) lista.push({ id: m.id, nome: m.name, caderno: c.name });
    }
    return lista;
  }, [cadernos]);

  const nomeDaMateria = (id) => {
    const m = materias.find((x) => x.id === id);
    return m ? m.nome : null;
  };

  const salvarItem = (item) => {
    setDados((d) => ({
      ...d,
      itens: d.itens.some((i) => i.id === item.id)
        ? d.itens.map((i) => (i.id === item.id ? item : i))
        : [...d.itens, item],
    }));
    setEditando(null);
  };

  const excluirItem = (id) => {
    setDados((d) => ({ ...d, itens: d.itens.filter((i) => i.id !== id) }));
    setEditando(null);
  };

  const alternarConcluido = (id) => {
    setDados((d) => ({
      ...d,
      itens: d.itens.map((i) => (i.id === id ? { ...i, concluido: !i.concluido } : i)),
    }));
  };

  const grade = useMemo(() => gradeDoMes(ref.ano, ref.mes), [ref]);
  const emAtraso = useMemo(() => atrasados(dados.itens, hoje), [dados.itens, hoje]);
  const chegando = useMemo(() => proximos(dados.itens, hoje), [dados.itens, hoje]);
  const doDiaAberto = useMemo(() => itensDoDia(dados.itens, diaAberto), [dados.itens, diaAberto]);

  const irPara = (delta) => setRef((r) => (delta < 0 ? mesAnterior(r.ano, r.mes) : mesSeguinte(r.ano, r.mes)));

  const abaBtn = (chave, rotulo, Icone) => (
    <button
      onClick={() => setAba(chave)}
      style={{
        display: 'flex', alignItems: 'center', gap: 6,
        background: aba === chave ? 'rgba(217,165,92,0.16)' : 'transparent',
        color: aba === chave ? '#d9a55c' : fraco(0.5),
        border: `1px solid ${aba === chave ? 'rgba(217,165,92,0.3)' : 'transparent'}`,
        borderRadius: 9, padding: '7px 14px', cursor: 'pointer', fontSize: 13,
      }}
    >
      <Icone size={14} /> {rotulo}
    </button>
  );

  return (
    <div style={{
      width: '100%', height: '100vh', overflowY: 'auto', boxSizing: 'border-box',
      backgroundColor: FUNDO,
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

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 26, flexWrap: 'wrap' }}>
        <h1 style={{ color: TEXTO, fontFamily: 'Georgia, serif', fontSize: 26, fontWeight: 400, margin: '0 14px 0 0' }}>
          Planner
        </h1>
        {abaBtn('calendario', 'Calendário', Calendar)}
        {abaBtn('rotina', 'Rotina semanal', Clock)}
        <button
          onClick={() => setPainelAvisos(true)}
          title="Avisos pelo Windows: resumo do dia, antes das provas e nos horários da rotina"
          style={{
            display: 'flex', alignItems: 'center', gap: 6, marginLeft: 6,
            background: 'transparent', color: configAvisos.ativo ? '#d9a55c' : fraco(0.45),
            border: `1px solid ${fraco(0.14)}`, borderRadius: 9, padding: '7px 14px', cursor: 'pointer', fontSize: 13,
          }}
        >
          <Sino size={14} /> Avisos{configAvisos.ativo ? '' : ' (desligados)'}
        </button>
      </div>

      {painelAvisos && (
        <PainelAvisos
          config={configAvisos}
          proximos={proximosAvisos}
          onMudar={(nova) => setDados((d) => ({ ...d, avisos: nova }))}
          onFechar={() => setPainelAvisos(false)}
        />
      )}

      {aba === 'rotina' ? (
        <Rotina
          blocos={dados.rotina}
          materias={materias}
          onAdicionar={(b) => setDados((d) => ({ ...d, rotina: [...d.rotina, b] }))}
          onRemover={(id) => setDados((d) => ({ ...d, rotina: d.rotina.filter((b) => b.id !== id) }))}
        />
      ) : (
        <div style={{ display: 'flex', gap: 26, alignItems: 'flex-start', flexWrap: 'wrap' }}>
          {/* calendário */}
          <div style={{ flex: '1 1 460px', minWidth: 300, maxWidth: 580 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
              <button onClick={() => irPara(-1)} title="Mês anterior" style={{ background: 'none', border: `1px solid ${fraco(0.12)}`, borderRadius: 8, color: fraco(0.6), cursor: 'pointer', padding: 6 }}>
                <ChevronLeft size={15} />
              </button>
              {/* Capitaliza só o mês: `text-transform: capitalize` no CSS
                  transformaria "setembro de 2026" em "Setembro De 2026". */}
              <div style={{ color: TEXTO, fontSize: 15, minWidth: 168, textAlign: 'center' }}>
                {MESES[ref.mes - 1][0].toUpperCase() + MESES[ref.mes - 1].slice(1)} de {ref.ano}
              </div>
              <button onClick={() => irPara(1)} title="Próximo mês" style={{ background: 'none', border: `1px solid ${fraco(0.12)}`, borderRadius: 8, color: fraco(0.6), cursor: 'pointer', padding: 6 }}>
                <ChevronRight size={15} />
              </button>
              <button
                onClick={() => { const d = new Date(); setRef({ ano: d.getFullYear(), mes: d.getMonth() + 1 }); setDiaAberto(hoje); }}
                style={{ ...botaoTexto, fontSize: 12.5, padding: '6px 10px' }}
              >
                Hoje
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4, marginBottom: 6 }}>
              {DIAS_SEMANA.map((d) => (
                <div key={d} style={{ color: fraco(0.3), fontSize: 10.5, textAlign: 'center', letterSpacing: 0.6, textTransform: 'uppercase' }}>{d}</div>
              ))}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4 }}>
              {grade.flat().map((dia) => {
                const doDia = itensDoDia(dados.itens, dia.iso);
                const ehHoje = dia.iso === hoje;
                const aberto = dia.iso === diaAberto;
                const temAtraso = doDia.some((i) => !i.concluido && diasEntre(hoje, i.data) < 0);
                return (
                  <button
                    key={dia.iso}
                    onClick={() => setDiaAberto(dia.iso)}
                    style={{
                      height: 56, padding: 4, cursor: 'pointer',
                      display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3,
                      background: aberto ? 'rgba(217,165,92,0.14)' : (dia.doMes ? 'rgba(232,227,216,0.03)' : 'transparent'),
                      border: `1px solid ${aberto ? 'rgba(217,165,92,0.4)' : (ehHoje ? fraco(0.3) : fraco(0.06))}`,
                      borderRadius: 8,
                      color: dia.doMes ? (ehHoje ? '#d9a55c' : fraco(0.75)) : fraco(0.18),
                      fontSize: 12.5, fontWeight: ehHoje ? 700 : 400,
                    }}
                  >
                    <span style={{ marginTop: 2 }}>{dia.numero}</span>
                    <span style={{ display: 'flex', gap: 2, flexWrap: 'wrap', justifyContent: 'center' }}>
                      {doDia.slice(0, 4).map((i) => (
                        <span key={i.id} style={{
                          width: 5, height: 5, borderRadius: '50%',
                          background: (TIPOS[i.tipo] || TIPOS.estudo).cor,
                          opacity: i.concluido ? 0.3 : (temAtraso && !i.concluido ? 1 : 0.85),
                        }} />
                      ))}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* dia selecionado */}
            <div style={{ marginTop: 22 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                <div style={{ color: TEXTO, fontSize: 14 }}>
                  {diaAberto === hoje ? 'Hoje' : rotuloData(diaAberto)}
                  <span style={{ color: fraco(0.3), fontSize: 12, marginLeft: 8 }}>
                    {DIAS_SEMANA[diaDaSemana(diaAberto)]}
                  </span>
                </div>
                <button
                  onClick={() => setEditando({ data: diaAberto })}
                  style={{ ...botaoPrimario, display: 'flex', alignItems: 'center', gap: 5, padding: '7px 13px', fontSize: 12.5 }}
                >
                  <Plus size={13} /> Adicionar
                </button>
              </div>
              {doDiaAberto.length === 0 ? (
                <p style={{ color: fraco(0.28), fontSize: 12.5, margin: 0, padding: '10px 2px' }}>Nada marcado neste dia.</p>
              ) : doDiaAberto.map((i) => (
                <LinhaItem
                  key={i.id}
                  item={i}
                  materiaNome={nomeDaMateria(i.materiaId)}
                  sufixo={i.nota ? i.nota.slice(0, 40) : ''}
                  onAbrir={setEditando}
                  onAlternar={alternarConcluido}
                />
              ))}
            </div>
          </div>

          {/* lembretes */}
          <div style={{ flex: '1 1 290px', minWidth: 260, maxWidth: 400 }}>
            {emAtraso.length > 0 && (
              <div style={{ marginBottom: 24 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: '#d6828c', fontSize: 12, letterSpacing: 1, textTransform: 'uppercase', marginBottom: 10 }}>
                  <Flag size={13} /> Atrasado
                </div>
                {emAtraso.map((i) => (
                  <LinhaItem
                    key={i.id}
                    item={i}
                    materiaNome={nomeDaMateria(i.materiaId)}
                    sufixo={rotuloPrazo(diasEntre(hoje, i.data))}
                    onAbrir={setEditando}
                    onAlternar={alternarConcluido}
                  />
                ))}
              </div>
            )}

            <div style={{ color: fraco(0.35), fontSize: 12, letterSpacing: 1, textTransform: 'uppercase', marginBottom: 10 }}>
              Próximos 14 dias
            </div>
            {chegando.length === 0 ? (
              <p style={{ color: fraco(0.28), fontSize: 12.5, lineHeight: 1.6, margin: 0 }}>
                Nada marcado por enquanto. Clique num dia do calendário para
                adicionar uma prova, um trabalho ou uma meta.
              </p>
            ) : chegando.map((i) => (
              <LinhaItem
                key={i.id}
                item={i}
                materiaNome={nomeDaMateria(i.materiaId)}
                sufixo={rotuloPrazo(i.emDias)}
                onAbrir={setEditando}
                onAlternar={alternarConcluido}
              />
            ))}
          </div>
        </div>
      )}

      {editando && (
        <ItemForm
          inicial={editando}
          materias={materias}
          onSalvar={salvarItem}
          onExcluir={excluirItem}
          onFechar={() => setEditando(null)}
        />
      )}
    </div>
  );
}
