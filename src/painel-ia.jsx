// Painel "Gerar flashcards com IA".
//
// Fluxo: escolher de onde vem o conteúdo → gerar → revisar e desmarcar os
// cartões ruins → só então eles entram no caderno. Cartão de IA nunca vai
// direto para o estudo sem o aluno ver.
//
// No modo "Do meu caderno", o aluno escolhe as fontes: textos, anotações,
// tabelas e PDFs — e, em cada PDF, quais páginas (um capítulo, não a apostila
// inteira, que passaria do limite do pedido).

import React, { useState, useEffect, useMemo } from 'react';
import { X, Sparkles, ExternalLink } from './icons.js';
import {
  MODOS, FONTES, iaDisponivel, blocosDoCaderno, contarFontes, blocoDePdf, juntarBlocos,
  perguntasExistentes, montarPedido, gerarFlashcards, dominio, abrirLink,
} from './ia.js';
import { extrairTextoPdf } from './pdf.jsx';

const TEXTO = '#ece7db';
const AMBAR = '#d9a55c';
const fraco = (a) => `rgba(232,227,216,${a})`;
const QUANTIDADES = [5, 10, 15];

const ROTULO_FONTE = { textos: 'Textos', anotacoes: 'Anotações', tabelas: 'Tabelas', linhas: 'Linhas do tempo', pdfs: 'PDFs' };

const campo = {
  width: '100%', boxSizing: 'border-box',
  background: 'rgba(232,227,216,0.06)', border: `1px solid ${fraco(0.15)}`,
  borderRadius: 9, padding: '9px 11px', color: TEXTO, fontSize: 13.5,
  outline: 'none', fontFamily: 'inherit',
};

const chip = (ativo, desabilitado) => ({
  padding: '6px 11px', borderRadius: 8, fontSize: 12.5,
  cursor: desabilitado ? 'default' : 'pointer', opacity: desabilitado ? 0.35 : 1,
  background: ativo ? 'rgba(217,165,92,0.16)' : 'transparent',
  color: ativo ? AMBAR : fraco(0.55),
  border: `1px solid ${ativo ? 'rgba(217,165,92,0.35)' : fraco(0.14)}`,
});

const numero = { ...campo, width: 52, padding: '4px 6px', fontSize: 12, textAlign: 'center' };

function Segmento({ opcoes, valor, onMudar }) {
  return (
    <div style={{ display: 'flex', gap: 6, marginBottom: 14 }}>
      {opcoes.map(([chave, rotulo]) => (
        <button key={chave} onClick={() => onMudar(chave)} style={{ ...chip(valor === chave, false), flex: 1, padding: '8px 6px' }}>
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
  const [estado, setEstado] = useState('pronto');   // pronto | lendo | gerando | revisando
  const [segundos, setSegundos] = useState(0);
  const [progresso, setProgresso] = useState('');
  const [erro, setErro] = useState(null);
  const [avisos, setAvisos] = useState([]);
  const [cartoes, setCartoes] = useState([]);
  const [marcados, setMarcados] = useState([]);

  const contagem = useMemo(() => contarFontes(notes), [notes]);
  const pdfs = useMemo(() => (notes || []).filter((n) => n.type === 'pdf'), [notes]);
  const [fontes, setFontes] = useState(() => ({
    textos: contagem.textos > 0, anotacoes: contagem.anotacoes > 0,
    tabelas: contagem.tabelas > 0, linhas: contagem.linhas > 0, pdfs: contagem.pdfs > 0,
  }));
  // por PDF: usar ou não, e de qual a qual página. Só guarda o que o aluno
  // mexeu; o resto é o padrão — assim um PDF que termina de importar com o
  // painel já aberto entra igual aos outros, e a tela não diz uma coisa
  // enquanto a geração faz outra.
  const [escolhaPdf, setEscolhaPdf] = useState({});
  const escolhaDe = (p) => escolhaPdf[p.id] || { usar: true, de: 1, ate: p.paginas || 1 };

  const existentes = useMemo(() => perguntasExistentes(notes), [notes]);
  const disponivel = iaDisponivel();
  const ocupado = estado === 'lendo' || estado === 'gerando';

  useEffect(() => {
    if (estado !== 'gerando') return undefined;
    setSegundos(0);
    const id = setInterval(() => setSegundos((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [estado]);

  const pdfsEscolhidos = fontes.pdfs ? pdfs.filter((p) => escolhaDe(p).usar) : [];
  const algumaFonte = ['textos', 'anotacoes', 'tabelas', 'linhas'].some((f) => fontes[f] && contagem[f] > 0) || pdfsEscolhidos.length > 0;
  const podeGerar = disponivel && !ocupado && (modo === MODOS.internet ? assunto.trim().length > 1 : algumaFonte);

  const mudarPdf = (p, campoNome, valor) => setEscolhaPdf((e) => ({ ...e, [p.id]: { ...escolhaDe(p), ...e[p.id], [campoNome]: valor } }));

  // Junta o texto das fontes escolhidas. Os PDFs são lidos agora, página a
  // página — PDF escaneado não tem texto e fica de fora com um aviso.
  const reunirConteudo = async () => {
    const blocos = blocosDoCaderno(notes, fontes);
    const notas = [];
    for (let i = 0; i < pdfsEscolhidos.length; i++) {
      const p = pdfsEscolhidos[i];
      const { de, ate } = escolhaDe(p);
      try {
        const r = await extrairTextoPdf({
          arquivoId: p.arquivoId, de: Number(de) || 1, ate: Number(ate) || p.paginas,
          aoProgresso: (n, total) => setProgresso(`Lendo ${p.nome}... página ${n} de ${total}`),
        });
        if (r.comTexto === 0) notas.push(`${p.nome} parece escaneado (só imagem, sem texto) e ficou de fora.`);
        else blocos.push(blocoDePdf(p.nome, r.primeira, r.ultima, r.texto));
      } catch (err) {
        notas.push(`Não deu para ler ${p.nome}: ${(err && err.message) || 'erro'}.`);
      }
    }
    return { conteudo: juntarBlocos(blocos), notas };
  };

  const gerar = async () => {
    setErro(null);
    setAvisos([]);
    try {
      let anotacoes = null;
      let notas = [];
      if (modo === MODOS.anotacoes) {
        setEstado('lendo');
        const r = await reunirConteudo();
        anotacoes = r.conteudo;
        notas = r.notas;
        if (!anotacoes.texto.trim()) {
          setErro(['Não sobrou conteúdo com texto nas fontes escolhidas.', ...notas].join(' '));
          setEstado('pronto');
          return;
        }
        if (anotacoes.cortado) notas.push('O conteúdo passou do limite de um pedido; a IA usou o começo. Para o resto, escolha menos páginas e gere de novo.');
      }

      setEstado('gerando');
      const pedido = montarPedido({ modo, quantidade, anotacoes, assunto: assunto.trim(), existentes });
      const novos = await gerarFlashcards({ modo, pedido, quantidade, existentes });
      setAvisos(notas);
      if (novos.length === 0) {
        setErro(modo === MODOS.anotacoes
          ? 'A IA não achou conteúdo novo para virar cartão.'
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

  const textoBotao = estado === 'lendo'
    ? (progresso || 'Lendo o caderno...')
    : estado === 'gerando'
      ? `${modo === MODOS.internet ? 'Pesquisando na internet' : 'Criando os cartões'}... ${segundos}s`
      : 'Gerar';

  return (
    <div
      onMouseDown={(e) => e.stopPropagation()}
      onClick={ocupado ? undefined : onFechar}
      style={{
        position: 'fixed', inset: 0, zIndex: 4000, background: 'rgba(10,11,15,0.85)',
        backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 520, maxWidth: '92vw', maxHeight: '88vh', overflowY: 'auto',
          background: '#1d2029', border: `1px solid ${fraco(0.12)}`, borderRadius: 16,
          padding: 24, boxShadow: '0 24px 60px rgba(0,0,0,0.5)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: TEXTO, fontSize: 17, fontFamily: 'Georgia, serif' }}>
            <span style={{ color: AMBAR, display: 'flex' }}><Sparkles size={17} /></span>
            Gerar flashcards com IA
          </div>
          {!ocupado && (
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
              opcoes={[[MODOS.anotacoes, 'Do meu caderno'], [MODOS.internet, 'Da internet']]}
              valor={modo}
              onMudar={(m) => { if (!ocupado) { setModo(m); setErro(null); } }}
            />

            {modo === MODOS.anotacoes ? (
              <div style={{ marginBottom: 16 }}>
                <div style={{ color: fraco(0.45), fontSize: 12, marginBottom: 8 }}>Usar o conteúdo de:</div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  {Object.values(FONTES).map((f) => {
                    const vazio = contagem[f] === 0;
                    return (
                      <button
                        key={f}
                        disabled={vazio || ocupado}
                        onClick={() => setFontes((x) => ({ ...x, [f]: !x[f] }))}
                        style={chip(fontes[f] && !vazio, vazio)}
                      >
                        {ROTULO_FONTE[f]} {contagem[f] > 0 && <span style={{ opacity: 0.6 }}>({contagem[f]})</span>}
                      </button>
                    );
                  })}
                </div>

                {fontes.pdfs && pdfs.length > 0 && (
                  <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {pdfs.map((p) => {
                      const e = escolhaDe(p);
                      return (
                        <div key={p.id} style={{
                          display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
                          padding: '8px 10px', borderRadius: 9, background: 'rgba(232,227,216,0.03)',
                          border: `1px solid ${fraco(0.08)}`, opacity: e.usar ? 1 : 0.5,
                        }}>
                          <input type="checkbox" checked={e.usar} disabled={ocupado} onChange={() => mudarPdf(p, 'usar', !e.usar)} style={{ accentColor: AMBAR }} />
                          <span style={{ color: TEXTO, fontSize: 12.5, flex: '1 1 160px', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.nome}</span>
                          <span style={{ color: fraco(0.45), fontSize: 12 }}>páginas</span>
                          <input type="number" min={1} max={p.paginas || 9999} value={e.de} disabled={!e.usar || ocupado} onChange={(ev) => mudarPdf(p, 'de', ev.target.value)} style={numero} aria-label="primeira página" />
                          <span style={{ color: fraco(0.45), fontSize: 12 }}>a</span>
                          <input type="number" min={1} max={p.paginas || 9999} value={e.ate} disabled={!e.usar || ocupado} onChange={(ev) => mudarPdf(p, 'ate', ev.target.value)} style={numero} aria-label="última página" />
                          <span style={{ color: fraco(0.3), fontSize: 11.5 }}>de {p.paginas || '?'}</span>
                        </div>
                      );
                    })}
                  </div>
                )}

                <p style={{ color: fraco(0.4), fontSize: 11.5, lineHeight: 1.5, margin: '10px 0 0' }}>
                  {algumaFonte ? 'A IA usa só esse conteúdo — nada de fora.' : 'Escolha ao menos uma fonte com conteúdo.'}
                </p>
              </div>
            ) : (
              <div style={{ marginBottom: 16 }}>
                <input
                  value={assunto}
                  onChange={(e) => setAssunto(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && podeGerar) gerar(); }}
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
                <button key={q} onClick={() => setQuantidade(q)} disabled={ocupado} style={{ ...chip(quantidade === q, false), width: 40, padding: '6px 0' }}>
                  {q}
                </button>
              ))}
            </div>

            {erro && <p style={{ color: '#d6828c', fontSize: 12.5, lineHeight: 1.5, margin: '0 0 14px' }}>{erro}</p>}

            <button
              onClick={gerar}
              disabled={!podeGerar}
              style={{
                width: '100%', padding: '10px 0', borderRadius: 9, border: 'none', fontSize: 13.5, fontWeight: 600,
                background: 'rgba(217,165,92,0.2)', color: AMBAR,
                cursor: podeGerar ? 'pointer' : 'default', opacity: podeGerar || ocupado ? 1 : 0.45,
              }}
            >
              {textoBotao}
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
            {avisos.map((a, i) => (
              <p key={i} style={{ color: AMBAR, fontSize: 12, lineHeight: 1.5, margin: '0 0 8px' }}>{a}</p>
            ))}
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
