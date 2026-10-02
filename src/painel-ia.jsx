// Painel "Gerar flashcards com IA".
//
// Fluxo: escolher de onde vem o conteúdo → gerar → revisar e desmarcar os
// cartões ruins → só então eles entram no caderno. Cartão de IA nunca vai
// direto para o estudo sem o aluno ver.

import React, { useState, useEffect, useMemo } from 'react';
import { X, Sparkles, ExternalLink } from './icons.js';
import {
  MODOS, iaDisponivel, textoDasAnotacoes, perguntasExistentes, montarPedido,
  gerarFlashcards, dominio, abrirLink,
} from './ia.js';

const TEXTO = '#ece7db';
const AMBAR = '#d9a55c';
const fraco = (a) => `rgba(232,227,216,${a})`;
const QUANTIDADES = [5, 10, 15];

const campo = {
  width: '100%', boxSizing: 'border-box',
  background: 'rgba(232,227,216,0.06)', border: `1px solid ${fraco(0.15)}`,
  borderRadius: 9, padding: '9px 11px', color: TEXTO, fontSize: 13.5,
  outline: 'none', fontFamily: 'inherit',
};

function Segmento({ opcoes, valor, onMudar }) {
  return (
    <div style={{ display: 'flex', gap: 6, marginBottom: 14 }}>
      {opcoes.map(([chave, rotulo]) => (
        <button
          key={chave}
          onClick={() => onMudar(chave)}
          style={{
            flex: 1, padding: '8px 6px', borderRadius: 8, cursor: 'pointer', fontSize: 12.5,
            background: valor === chave ? 'rgba(217,165,92,0.16)' : 'transparent',
            color: valor === chave ? AMBAR : fraco(0.55),
            border: `1px solid ${valor === chave ? 'rgba(217,165,92,0.35)' : fraco(0.14)}`,
          }}
        >
          {rotulo}
        </button>
      ))}
    </div>
  );
}

export function PainelIA({ notes, materiaNome, onAdicionar, onFechar }) {
  const [modo, setModo] = useState(MODOS.anotacoes);
  const [assunto, setAssunto] = useState(materiaNome || '');
  const [quantidade, setQuantidade] = useState(5);
  const [estado, setEstado] = useState('pronto');   // pronto | gerando | revisando
  const [segundos, setSegundos] = useState(0);
  const [erro, setErro] = useState(null);
  const [cartoes, setCartoes] = useState([]);
  const [marcados, setMarcados] = useState([]);

  const anotacoes = useMemo(() => textoDasAnotacoes(notes), [notes]);
  const existentes = useMemo(() => perguntasExistentes(notes), [notes]);
  const disponivel = iaDisponivel();

  // contador honesto enquanto espera: a pesquisa na internet leva dezenas de segundos
  useEffect(() => {
    if (estado !== 'gerando') return undefined;
    setSegundos(0);
    const id = setInterval(() => setSegundos((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [estado]);

  const podeGerar = disponivel && (modo === MODOS.internet ? assunto.trim().length > 1 : anotacoes.blocos > 0);

  const gerar = async () => {
    setErro(null);
    setEstado('gerando');
    try {
      const pedido = montarPedido({ modo, quantidade, anotacoes, assunto: assunto.trim(), existentes });
      const novos = await gerarFlashcards({ modo, pedido, quantidade, existentes });
      if (novos.length === 0) {
        setErro(modo === MODOS.anotacoes
          ? 'A IA não achou conteúdo novo nas anotações para virar cartão.'
          : 'A IA não devolveu cartões. Tente descrever o assunto de outro jeito.');
        setEstado('pronto');
        return;
      }
      setCartoes(novos);
      setMarcados(novos.map(() => true));
      setEstado('revisando');
    } catch (err) {
      setErro(typeof err === 'string' ? err : (err && err.message) || 'Não deu para gerar agora.');
      setEstado('pronto');
    }
  };

  const escolhidos = cartoes.filter((_, i) => marcados[i]);

  return (
    <div
      onMouseDown={(e) => e.stopPropagation()}
      onClick={estado === 'gerando' ? undefined : onFechar}
      style={{
        position: 'fixed', inset: 0, zIndex: 4000, background: 'rgba(10,11,15,0.85)',
        backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 500, maxWidth: '92vw', maxHeight: '86vh', overflowY: 'auto',
          background: '#1d2029', border: `1px solid ${fraco(0.12)}`, borderRadius: 16,
          padding: 24, boxShadow: '0 24px 60px rgba(0,0,0,0.5)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: TEXTO, fontSize: 17, fontFamily: 'Georgia, serif' }}>
            <span style={{ color: AMBAR, display: 'flex' }}><Sparkles size={17} /></span>
            Gerar flashcards com IA
          </div>
          {estado !== 'gerando' && (
            <button onClick={onFechar} style={{ background: 'none', border: 'none', color: fraco(0.45), cursor: 'pointer', padding: 4 }}>
              <X size={16} />
            </button>
          )}
        </div>

        {!disponivel && (
          <p style={{ color: fraco(0.5), fontSize: 13, lineHeight: 1.6, margin: 0 }}>
            A IA funciona só no app instalado, porque usa o Claude Code deste computador.
          </p>
        )}

        {disponivel && estado !== 'revisando' && (
          <>
            <Segmento
              opcoes={[[MODOS.anotacoes, 'Das minhas anotações'], [MODOS.internet, 'Da internet']]}
              valor={modo}
              onMudar={(m) => { setModo(m); setErro(null); }}
            />

            {modo === MODOS.anotacoes ? (
              <p style={{ color: fraco(0.5), fontSize: 12.5, lineHeight: 1.6, margin: '0 0 16px' }}>
                {anotacoes.blocos > 0
                  ? <>Vou usar o texto de <strong style={{ color: TEXTO }}>{anotacoes.blocos} {anotacoes.blocos === 1 ? 'bloco' : 'blocos'}</strong> desta matéria, e só ele — nada de fora.</>
                  : 'Esta matéria ainda não tem anotações com texto. Escreva algumas, ou use "Da internet".'}
              </p>
            ) : (
              <div style={{ marginBottom: 16 }}>
                <input
                  value={assunto}
                  onChange={(e) => setAssunto(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && podeGerar && estado === 'pronto') gerar(); }}
                  placeholder="Sobre o quê? Ex.: ciclo de Krebs"
                  style={campo}
                />
                <p style={{ color: fraco(0.4), fontSize: 11.5, lineHeight: 1.5, margin: '7px 0 0' }}>
                  A IA pesquisa e cada cartão vem com o link da página de onde a informação saiu.
                </p>
              </div>
            )}

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 18 }}>
              <span style={{ color: fraco(0.45), fontSize: 12.5, marginRight: 4 }}>Quantos</span>
              {QUANTIDADES.map((q) => (
                <button
                  key={q}
                  onClick={() => setQuantidade(q)}
                  style={{
                    width: 40, padding: '6px 0', borderRadius: 7, cursor: 'pointer', fontSize: 12.5,
                    background: quantidade === q ? 'rgba(217,165,92,0.16)' : 'transparent',
                    color: quantidade === q ? AMBAR : fraco(0.55),
                    border: `1px solid ${quantidade === q ? 'rgba(217,165,92,0.35)' : fraco(0.14)}`,
                  }}
                >
                  {q}
                </button>
              ))}
            </div>

            {erro && <p style={{ color: '#d6828c', fontSize: 12.5, lineHeight: 1.5, margin: '0 0 14px' }}>{erro}</p>}

            <button
              onClick={gerar}
              disabled={!podeGerar || estado === 'gerando'}
              style={{
                width: '100%', padding: '10px 0', borderRadius: 9, border: 'none', fontSize: 13.5, fontWeight: 600,
                background: 'rgba(217,165,92,0.2)', color: AMBAR,
                cursor: podeGerar && estado !== 'gerando' ? 'pointer' : 'default',
                opacity: podeGerar ? 1 : 0.45,
              }}
            >
              {estado === 'gerando'
                ? `${modo === MODOS.internet ? 'Pesquisando na internet' : 'Lendo suas anotações'}... ${segundos}s`
                : 'Gerar'}
            </button>
            {estado === 'gerando' && modo === MODOS.internet && (
              <p style={{ color: fraco(0.35), fontSize: 11.5, textAlign: 'center', margin: '8px 0 0' }}>
                Costuma levar menos de um minuto.
              </p>
            )}
          </>
        )}

        {disponivel && estado === 'revisando' && (
          <>
            <p style={{ color: fraco(0.5), fontSize: 12.5, lineHeight: 1.5, margin: '0 0 12px' }}>
              Desmarque o que não quiser. Cartões de IA podem ter erros — confira antes de estudar.
            </p>

            {cartoes.map((c, i) => (
              <label
                key={i}
                style={{
                  display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer',
                  padding: '10px 11px', marginBottom: 7, borderRadius: 9,
                  background: marcados[i] ? 'rgba(232,227,216,0.04)' : 'transparent',
                  border: `1px solid ${marcados[i] ? fraco(0.1) : fraco(0.05)}`,
                  opacity: marcados[i] ? 1 : 0.45,
                }}
              >
                <input
                  type="checkbox"
                  checked={!!marcados[i]}
                  onChange={() => setMarcados((m) => m.map((v, j) => (j === i ? !v : v)))}
                  style={{ marginTop: 3, accentColor: AMBAR }}
                />
                <div style={{ minWidth: 0 }}>
                  <div style={{ color: TEXTO, fontSize: 13, fontWeight: 600, lineHeight: 1.45 }}>{c.frente}</div>
                  <div style={{ color: fraco(0.65), fontSize: 12.5, lineHeight: 1.5, marginTop: 3 }}>{c.verso}</div>
                  {c.fonte && (
                    <button
                      onClick={(e) => { e.preventDefault(); abrirLink(c.fonte); }}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: 4, marginTop: 5, padding: 0, background: 'none', border: 'none', color: AMBAR, fontSize: 11.5, cursor: 'pointer' }}
                    >
                      <ExternalLink size={11} /> {dominio(c.fonte)}
                    </button>
                  )}
                </div>
              </label>
            ))}

            <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
              <button
                onClick={() => { setEstado('pronto'); setCartoes([]); }}
                style={{ padding: '9px 14px', borderRadius: 8, background: 'transparent', border: `1px solid ${fraco(0.14)}`, color: fraco(0.6), cursor: 'pointer', fontSize: 12.5 }}
              >
                Gerar de novo
              </button>
              <button
                onClick={() => { onAdicionar(escolhidos, modo); onFechar(); }}
                disabled={escolhidos.length === 0}
                style={{
                  flex: 1, padding: '9px 0', borderRadius: 8, border: 'none', fontSize: 13, fontWeight: 600,
                  background: 'rgba(217,165,92,0.2)', color: AMBAR,
                  cursor: escolhidos.length ? 'pointer' : 'default', opacity: escolhidos.length ? 1 : 0.45,
                }}
              >
                Adicionar {escolhidos.length} ao caderno
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
