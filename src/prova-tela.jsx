// Tela "Prova" (botão na tela inicial): montar, fazer com cronômetro, ver o
// resultado e o histórico. A lógica sem tela fica em prova.js.
//
// A prova em andamento é salva a cada resposta: fechar o app no meio não
// perde nada, e o cronômetro continua contando pelo relógio (como numa prova
// de verdade). Voltando depois do fim do tempo, ela é entregue como estava.

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { ChevronLeft, ChevronRight, Check, X, Flag, Clock, Sparkles, Layers, Prancheta } from './icons.js';
import { FONTES, iaDisponivel, blocosDoCaderno, contarFontes, blocoDePdf } from './ia.js';
import { extrairTextoPdf } from './pdf.jsx';
import {
  PROVAS_KEY, LETRAS, QUANTIDADES_PROVA, TEMPOS_POR_QUESTAO, DIFICULDADES,
  montarMaterial, montarPedidoProva, lerQuestoes, pedirProvaAIA, novoIdProva,
  segundosRestantes, formatarRelogio, corrigir, finalizarProva, guardarNoHistorico,
  atualizarRegistro, enunciadosRecentes, questaoParaCartao,
} from './prova.js';
import { BANCO_KEY, bancoDocKey, pedirExplicacaoAIA } from './provas-anteriores.js';
import { ImportarProva, MontarReais } from './provas-anteriores.jsx';
import {
  FUNDO, PAINEL, TEXTO, AMBAR, VERDE, VERMELHO, fraco, corDaNota, chip, botaoPrimario, botaoSecundario,
  numero, dataLegivel, Secao, Barra,
} from './prova-estilo.jsx';

const ROTULO_FONTE = { textos: 'Textos', anotacoes: 'Anotações', tabelas: 'Tabelas', linhas: 'Linhas do tempo', pdfs: 'PDFs' };
const ROTULO_DIF = { facil: 'fácil', media: 'média', dificil: 'difícil' };

// --- montar ------------------------------------------------------------------

const ORIGENS = { ia: 'Criadas pela IA do seu material', reais: 'De provas anteriores' };

function Montar({ origem, onOrigem, provas, onVerProva, ...resto }) {
  return (
    <div style={{ display: 'flex', gap: 30, alignItems: 'flex-start', flexWrap: 'wrap' }}>
      <div style={{ flex: '1 1 480px', minWidth: 300, maxWidth: 640 }}>
        <Secao titulo="Questões da prova">
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {Object.entries(ORIGENS).map(([k, rotulo]) => (
              <button key={k} data-origem={k} onClick={() => onOrigem(k)} style={{ ...chip(origem === k, false), padding: '8px 14px', fontSize: 13 }}>
                {k === 'ia' ? <Sparkles size={12} style={{ marginRight: 6, verticalAlign: -1 }} /> : <Prancheta size={12} style={{ marginRight: 6, verticalAlign: -1 }} />}{rotulo}
              </button>
            ))}
          </div>
        </Secao>
        {origem === 'reais'
          ? <MontarReais provas={provas} {...resto} />
          : <MontarIA provas={provas} {...resto} />}
      </div>

      <div style={{ flex: '1 1 260px', minWidth: 240, maxWidth: 380 }}>
        <Historico provas={provas} onVerProva={onVerProva} />
      </div>
    </div>
  );
}

function Historico({ provas, onVerProva }) {
  return (
    <Secao titulo="Provas feitas">
      {!(provas || []).length ? (
        <p style={{ color: fraco(0.32), fontSize: 12.5, lineHeight: 1.55 }}>Nenhuma ainda. A nota de cada prova entra no Desempenho.</p>
      ) : (provas || []).slice(0, 12).map((p) => (
        <button
          key={p.id}
          onClick={() => p.questoes && onVerProva(p)}
          title={p.questoes ? 'Ver a correção' : 'Prova antiga: só a nota ficou guardada'}
          className="prova-hist"
          style={{
            display: 'flex', alignItems: 'center', gap: 12, width: '100%', textAlign: 'left', marginBottom: 5,
            background: fraco(0.03), border: `1px solid ${fraco(0.07)}`, borderRadius: 10, padding: '9px 12px',
            cursor: p.questoes ? 'pointer' : 'default',
          }}
        >
          <span style={{ color: corDaNota(p.pct), fontSize: 18, fontFamily: 'Georgia, serif', minWidth: 46 }}>{p.pct}%</span>
          <span style={{ minWidth: 0, flex: 1 }}>
            <span style={{ display: 'block', color: fraco(0.8), fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {nomeDaProva(p)}
            </span>
            <span style={{ color: fraco(0.38), fontSize: 11.5 }}>
              {dataLegivel(p.inicio)} · {p.acertos} de {p.total}{p.encerradaPorTempo ? ' · acabou o tempo' : ''}
            </span>
          </span>
        </button>
      ))}
    </Secao>
  );
}

const nomeDaProva = (p) => (p.origem === 'reais'
  ? `Questões reais: ${(p.bancos || []).map((b) => b.nome).join(', ')}`
  : (p.materias || []).map((m) => m.nome).join(', '));

function MontarIA({ cadernos, carregarNotas, provas, onGerada }) {
  const [selecionadas, setSelecionadas] = useState([]);
  const [notasPor, setNotasPor] = useState({});
  const [fontes, setFontes] = useState({ textos: true, anotacoes: true, tabelas: true, linhas: true, pdfs: true });
  const [escolhaPdf, setEscolhaPdf] = useState({});
  const [quantidade, setQuantidade] = useState(10);
  const [dificuldade, setDificuldade] = useState('mista');
  const [porQuestao, setPorQuestao] = useState(1.5);
  const [estado, setEstado] = useState('pronto');   // pronto | lendo | gerando
  const [progresso, setProgresso] = useState('');
  const [segundos, setSegundos] = useState(0);
  const [erro, setErro] = useState(null);
  const pedidoAtual = useRef(0);

  const disponivel = iaDisponivel();
  const ocupado = estado !== 'pronto';

  // as notas de cada matéria escolhida, lidas uma vez
  useEffect(() => {
    for (const id of selecionadas) {
      if (notasPor[id]) continue;
      carregarNotas(id).then((notas) => setNotasPor((x) => ({ ...x, [id]: notas || [] }))).catch(() => setNotasPor((x) => ({ ...x, [id]: [] })));
    }
  }, [selecionadas, notasPor, carregarNotas]);

  useEffect(() => {
    if (estado !== 'gerando') return undefined;
    setSegundos(0);
    const id = setInterval(() => setSegundos((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [estado]);

  const nomeDe = useMemo(() => {
    const mapa = {};
    for (const c of cadernos || []) for (const m of c.materias || []) mapa[m.id] = m.name;
    return mapa;
  }, [cadernos]);

  const carregando = selecionadas.some((id) => !notasPor[id]);
  const contagem = useMemo(() => {
    const total = { textos: 0, anotacoes: 0, tabelas: 0, linhas: 0, pdfs: 0 };
    for (const id of selecionadas) {
      const c = contarFontes(notasPor[id] || []);
      for (const k of Object.keys(total)) total[k] += c[k] || 0;
    }
    return total;
  }, [selecionadas, notasPor]);
  const pdfs = useMemo(() => selecionadas.flatMap((id) => (notasPor[id] || [])
    .filter((n) => n.type === 'pdf')
    .map((n) => ({ chave: `${id}:${n.id}`, materiaId: id, nota: n }))), [selecionadas, notasPor]);
  const escolhaDe = (p) => escolhaPdf[p.chave] || { usar: true, de: 1, ate: p.nota.paginas || 1 };
  const mudarPdf = (p, campo, valor) => setEscolhaPdf((e) => ({ ...e, [p.chave]: { ...escolhaDe(p), ...e[p.chave], [campo]: valor } }));

  const pdfsEscolhidos = fontes.pdfs ? pdfs.filter((p) => escolhaDe(p).usar) : [];
  const algumaFonte = ['textos', 'anotacoes', 'tabelas', 'linhas'].some((f) => fontes[f] && contagem[f] > 0) || pdfsEscolhidos.length > 0;
  const podeGerar = disponivel && !ocupado && !carregando && selecionadas.length > 0 && algumaFonte;
  const tempoTotal = Math.round(quantidade * porQuestao * 60);

  const alternar = (id) => setSelecionadas((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const gerar = async () => {
    if (!podeGerar) return;
    const meu = ++pedidoAtual.current;
    setErro(null);
    setEstado('lendo');
    const avisos = [];
    try {
      // o material de cada matéria, com o código que a IA devolve em cada questão
      const materias = [];
      for (const [i, id] of selecionadas.entries()) {
        const blocos = blocosDoCaderno(notasPor[id] || [], fontes);
        for (const p of pdfsEscolhidos.filter((x) => x.materiaId === id)) {
          const { de, ate } = escolhaDe(p);
          try {
            const r = await extrairTextoPdf({
              arquivoId: p.nota.arquivoId, de: Number(de) || 1, ate: Number(ate) || p.nota.paginas,
              aoProgresso: (n, total) => setProgresso(`Lendo ${p.nota.nome}... página ${n} de ${total}`),
            });
            if (r.comTexto === 0) avisos.push(`${p.nota.nome} parece escaneado (só imagem) e ficou de fora.`);
            else blocos.push(blocoDePdf(p.nota.nome, r.primeira, r.ultima, r.texto));
          } catch (err) {
            avisos.push(`Não deu para ler ${p.nota.nome}: ${(err && err.message) || 'erro'}.`);
          }
        }
        materias.push({ codigo: `M${i + 1}`, id, nome: nomeDe[id] || 'Matéria', blocos });
      }
      if (meu !== pedidoAtual.current) return;
      const material = montarMaterial(materias);
      if (material.vazio) {
        setErro(['Não sobrou conteúdo com texto nas fontes escolhidas.', ...avisos].join(' '));
        setEstado('pronto');
        return;
      }
      if (material.cortado) avisos.push('O material passou do limite de um pedido: entrou o começo de cada matéria. Para cobrir o resto, escolha menos páginas.');
      const comMaterial = materias.filter((m) => m.blocos.length);
      const existentes = enunciadosRecentes(provas, selecionadas);

      setEstado('gerando');
      const pedido = montarPedidoProva({ quantidade, dificuldade, materias: comMaterial, material, existentes });
      const bruto = await pedirProvaAIA(pedido);
      if (meu !== pedidoAtual.current) return;
      const { questoes, descartadas } = lerQuestoes(bruto, { quantidade, materias: comMaterial, material: material.texto, existentes });
      if (!questoes.length) {
        setErro('Nenhuma questão passou na conferência (cada uma precisa vir com um trecho do seu material que prove a resposta). Tente de novo, com mais material ou outra dificuldade.');
        setEstado('pronto');
        return;
      }
      if (questoes.length < quantidade) {
        avisos.push(`Saíram ${questoes.length} de ${quantidade} questões${descartadas ? ` (${descartadas} não passaram na conferência)` : ''}. O material pode ser pouco para mais.`);
      }
      setEstado('pronto');
      onGerada({
        questoes, avisos,
        config: {
          materias: selecionadas.map((id) => ({ id, nome: nomeDe[id] || 'Matéria' })),
          dificuldade, porQuestaoMin: porQuestao, quantidadePedida: quantidade,
        },
      });
    } catch (err) {
      if (meu !== pedidoAtual.current) return;
      setErro(typeof err === 'string' ? err : (err && err.message) || 'Não deu para montar a prova agora.');
      setEstado('pronto');
    }
  };

  const cancelar = () => { pedidoAtual.current += 1; setEstado('pronto'); setProgresso(''); };

  const textoBotao = estado === 'lendo' ? (progresso || 'Lendo o material...')
    : estado === 'gerando' ? `Montando a prova... ${segundos}s`
    : 'Gerar prova';

  return (
    <>
        <Secao titulo="Matérias">
          {(cadernos || []).every((c) => !(c.materias || []).length) && (
            <p style={{ color: fraco(0.35), fontSize: 13 }}>Crie uma matéria num caderno primeiro.</p>
          )}
          {(cadernos || []).filter((c) => (c.materias || []).length).map((c) => (
            <div key={c.id} style={{ marginBottom: 10 }}>
              <div style={{ color: fraco(0.35), fontSize: 11.5, marginBottom: 6 }}>{c.name}</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {c.materias.map((m) => (
                  <button key={m.id} disabled={ocupado} onClick={() => alternar(m.id)} style={chip(selecionadas.includes(m.id), false)}>
                    {selecionadas.includes(m.id) && <Check size={11} style={{ marginRight: 4, verticalAlign: -1 }} />}{m.name}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </Secao>

        {selecionadas.length > 0 && (
          <Secao titulo="Usar o conteúdo de">
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {Object.values(FONTES).map((f) => {
                const vazio = !carregando && contagem[f] === 0;
                return (
                  <button key={f} disabled={vazio || ocupado} onClick={() => setFontes((x) => ({ ...x, [f]: !x[f] }))} style={chip(fontes[f] && !vazio, vazio)}>
                    {ROTULO_FONTE[f]} {contagem[f] > 0 && <span style={{ opacity: 0.6 }}>({contagem[f]})</span>}
                  </button>
                );
              })}
            </div>
            {fontes.pdfs && pdfs.length > 0 && (
              <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                {pdfs.map((p) => {
                  const e = escolhaDe(p);
                  return (
                    <div key={p.chave} style={{
                      display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '7px 10px', borderRadius: 9,
                      background: fraco(0.03), border: `1px solid ${fraco(0.08)}`, opacity: e.usar ? 1 : 0.5,
                    }}>
                      <input type="checkbox" checked={e.usar} disabled={ocupado} onChange={() => mudarPdf(p, 'usar', !e.usar)} style={{ accentColor: AMBAR }} />
                      <span style={{ color: TEXTO, fontSize: 12.5, flex: '1 1 160px', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {p.nota.nome} <span style={{ color: fraco(0.35) }}>· {nomeDe[p.materiaId]}</span>
                      </span>
                      <span style={{ color: fraco(0.45), fontSize: 12 }}>páginas</span>
                      <input type="number" min={1} max={p.nota.paginas || 9999} value={e.de} disabled={!e.usar || ocupado} onChange={(ev) => mudarPdf(p, 'de', ev.target.value)} style={numero} aria-label="primeira página" />
                      <span style={{ color: fraco(0.45), fontSize: 12 }}>a</span>
                      <input type="number" min={1} max={p.nota.paginas || 9999} value={e.ate} disabled={!e.usar || ocupado} onChange={(ev) => mudarPdf(p, 'ate', ev.target.value)} style={numero} aria-label="última página" />
                      <span style={{ color: fraco(0.3), fontSize: 11.5 }}>de {p.nota.paginas || '?'}</span>
                    </div>
                  );
                })}
              </div>
            )}
            <p style={{ color: fraco(0.38), fontSize: 11.5, margin: '9px 0 0' }}>
              {carregando ? 'Lendo as matérias...' : algumaFonte ? 'A IA usa só esse conteúdo — nada de fora.' : 'Escolha ao menos uma fonte com conteúdo.'}
            </p>
          </Secao>
        )}

        <Secao titulo="Questões">
          <div style={{ display: 'flex', gap: 6 }}>
            {QUANTIDADES_PROVA.map((q) => (
              <button key={q} disabled={ocupado} onClick={() => setQuantidade(q)} style={{ ...chip(quantidade === q, false), width: 46, padding: '6px 0' }}>{q}</button>
            ))}
          </div>
        </Secao>

        <Secao titulo="Dificuldade">
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {Object.entries(DIFICULDADES).map(([k, d]) => (
              <button key={k} disabled={ocupado} onClick={() => setDificuldade(k)} style={chip(dificuldade === k, false)}>{d.rotulo}</button>
            ))}
          </div>
          <p style={{ color: fraco(0.45), fontSize: 12, lineHeight: 1.5, margin: '8px 0 0' }}>{DIFICULDADES[dificuldade].explica}</p>
        </Secao>

        <Secao titulo="Tempo">
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            {TEMPOS_POR_QUESTAO.map((t) => (
              <button key={t} disabled={ocupado} onClick={() => setPorQuestao(t)} style={chip(porQuestao === t, false)}>
                {String(t).replace('.', ',')} min por questão
              </button>
            ))}
          </div>
          <p style={{ color: fraco(0.45), fontSize: 12, margin: '8px 0 0' }}>Tempo total: {formatarRelogio(tempoTotal)}</p>
        </Secao>

        {erro && <p style={{ color: VERMELHO, fontSize: 12.5, lineHeight: 1.5, margin: '0 0 14px' }}>{erro}</p>}

        {disponivel ? (
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <button onClick={gerar} disabled={!podeGerar} style={{ ...botaoPrimario(podeGerar || ocupado), display: 'flex', alignItems: 'center', gap: 7 }}>
              <Sparkles size={14} /> {textoBotao}
            </button>
            {ocupado && <button onClick={cancelar} style={botaoSecundario}>Cancelar</button>}
            {estado === 'gerando' && <span style={{ color: fraco(0.35), fontSize: 11.5 }}>Costuma levar de 30 s a 2 min.</span>}
          </div>
        ) : (
          <p style={{ color: fraco(0.45), fontSize: 13 }}>A prova usa a IA, que só funciona no app instalado.</p>
        )}
    </>
  );
}

// --- pronta para começar -----------------------------------------------------

function Pronta({ gerada, onComecar, onDescartar }) {
  const { questoes, config, avisos } = gerada;
  const limite = Math.round(questoes.length * config.porQuestaoMin * 60);
  return (
    <div style={{ maxWidth: 520, margin: '40px auto 0', textAlign: 'center' }}>
      <div style={{ color: AMBAR, marginBottom: 12, display: 'flex', justifyContent: 'center' }}><Prancheta size={34} /></div>
      <h2 style={{ color: TEXTO, fontFamily: 'Georgia, serif', fontWeight: 400, fontSize: 24, margin: '0 0 8px' }}>A prova está pronta</h2>
      <p style={{ color: fraco(0.6), fontSize: 14, lineHeight: 1.6, margin: '0 0 6px' }}>
        {questoes.length} questões · {formatarRelogio(limite)}
        {config.origem === 'reais' ? ' · questões reais' : ` · ${DIFICULDADES[config.dificuldade].rotulo.toLowerCase()}`}
      </p>
      <p style={{ color: fraco(0.4), fontSize: 12.5, margin: '0 0 18px' }}>
        {config.origem === 'reais'
          ? `${config.bancos.map((b) => b.nome).join(', ')} · ${config.materias.map((m) => m.nome).join(', ')}`
          : config.materias.map((m) => m.nome).join(', ')}
      </p>
      {avisos.map((a, i) => <p key={i} style={{ color: AMBAR, fontSize: 12.5, lineHeight: 1.5, margin: '0 0 8px' }}>{a}</p>)}
      <p style={{ color: fraco(0.4), fontSize: 12, lineHeight: 1.55, margin: '14px 0 22px' }}>
        O cronômetro começa ao clicar e não para — nem saindo da tela. O gabarito aparece só no fim.
      </p>
      <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
        <button onClick={onDescartar} style={botaoSecundario}>Voltar</button>
        <button onClick={onComecar} style={botaoPrimario()}>Começar a prova</button>
      </div>
    </div>
  );
}

// --- fazendo -----------------------------------------------------------------

function Fazendo({ prova, onResponder, onMarcar, onEntregar, onSair }) {
  const [atual, setAtual] = useState(() => {
    const i = prova.respostas.findIndex((r) => r === null);
    return i === -1 ? 0 : i;
  });
  const [agora, setAgora] = useState(Date.now());
  const [confirmar, setConfirmar] = useState(false);
  const entregue = useRef(false);
  const n = prova.questoes.length;
  const restante = segundosRestantes(prova, agora);
  const semResposta = prova.respostas.filter((r) => r === null).length;

  useEffect(() => {
    const id = setInterval(() => setAgora(Date.now()), 500);
    return () => clearInterval(id);
  }, []);

  const entregar = useCallback((porTempo) => {
    if (entregue.current) return;
    entregue.current = true;
    onEntregar(porTempo);
  }, [onEntregar]);

  useEffect(() => { if (restante <= 0) entregar(true); }, [restante, entregar]);

  // A–E (ou 1–5) responde; setas navegam
  useEffect(() => {
    const tecla = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || confirmar) return;
      // digitando num campo (a busca do Ctrl+K, por exemplo) não é resposta
      const alvo = e.target;
      if (alvo && (alvo.tagName === 'INPUT' || alvo.tagName === 'TEXTAREA' || alvo.isContentEditable)) return;
      const k = e.key.toUpperCase();
      // questão real pode ter 4 alternativas: a tecla E não responde nada
      const quantas = prova.questoes[atual].alternativas.length;
      const letra = LETRAS.slice(0, quantas).indexOf(k);
      const num = ['1', '2', '3', '4', '5'].slice(0, quantas).indexOf(e.key);
      if (letra !== -1 || num !== -1) { onResponder(atual, letra !== -1 ? letra : num); return; }
      if (e.key === 'ArrowRight') setAtual((i) => Math.min(n - 1, i + 1));
      if (e.key === 'ArrowLeft') setAtual((i) => Math.max(0, i - 1));
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [atual, n, onResponder, confirmar, prova.questoes]);

  const q = prova.questoes[atual];
  const textoBase = q.textoId && prova.textos ? prova.textos[q.textoId] : '';
  const resposta = prova.respostas[atual];
  const marcada = (prova.marcadas || []).includes(atual);
  // alerta proporcional: numa prova de 5 min, "faltam 5 min" não é alerta
  const alerta = Math.min(300, Math.round(prova.limiteSeg * 0.25));
  const urgente = Math.min(60, Math.round(prova.limiteSeg * 0.1));
  const corRelogio = restante <= urgente ? VERMELHO : restante <= alerta ? AMBAR : TEXTO;

  return (
    <div style={{ maxWidth: 780, margin: '0 auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14, flexWrap: 'wrap' }}>
        <span style={{ color: fraco(0.5), fontSize: 13 }}>Questão {atual + 1} de {n}</span>
        <span style={{ color: fraco(0.3), fontSize: 12, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {q.materiaNome}{q.origem ? ` · ${q.origem.nome}, questão ${q.origem.numero}` : ''}
        </span>
        <span
          title="Tempo restante"
          data-relogio=""
          style={{
            display: 'flex', alignItems: 'center', gap: 6, color: corRelogio, fontSize: 16, fontVariantNumeric: 'tabular-nums',
            background: fraco(0.04), border: `1px solid ${restante <= alerta ? corRelogio : fraco(0.12)}`, borderRadius: 9, padding: '5px 11px',
          }}
        >
          <Clock size={14} /> {formatarRelogio(restante)}
        </span>
      </div>

      <div style={{ height: 3, background: fraco(0.06), borderRadius: 2, marginBottom: 20, overflow: 'hidden' }}>
        <div style={{ width: `${((n - semResposta) / n) * 100}%`, height: '100%', background: AMBAR, transition: 'width 0.2s ease' }} />
      </div>

      <div style={{ background: PAINEL, border: `1px solid ${fraco(0.1)}`, borderRadius: 14, padding: '22px 24px', marginBottom: 16 }}>
        {textoBase && (
          <div data-texto-apoio="" style={{ maxHeight: 280, overflowY: 'auto', margin: '0 0 18px', padding: '12px 14px', background: fraco(0.03), border: `1px solid ${fraco(0.07)}`, borderRadius: 10 }}>
            <div style={{ color: fraco(0.38), fontSize: 11, letterSpacing: 0.8, textTransform: 'uppercase', marginBottom: 6 }}>Texto de apoio</div>
            <p style={{ color: fraco(0.78), fontSize: 14, lineHeight: 1.65, margin: 0, whiteSpace: 'pre-wrap' }}>{textoBase}</p>
          </div>
        )}
        <p style={{ color: TEXTO, fontSize: 16, lineHeight: 1.6, margin: '0 0 18px', whiteSpace: 'pre-wrap' }}>{q.enunciado}</p>
        {q.alternativas.map((a, i) => {
          const escolhida = resposta === i;
          return (
            <button
              key={i}
              onClick={() => onResponder(atual, i)}
              className="prova-alt"
              style={{
                display: 'flex', alignItems: 'flex-start', gap: 12, width: '100%', textAlign: 'left', marginBottom: 7,
                background: escolhida ? 'rgba(217,165,92,0.13)' : 'transparent',
                border: `1px solid ${escolhida ? 'rgba(217,165,92,0.55)' : fraco(0.1)}`,
                borderRadius: 10, padding: '10px 12px', cursor: 'pointer',
              }}
            >
              <span style={{
                flexShrink: 0, width: 24, height: 24, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: 12, fontWeight: 700, color: escolhida ? '#1d2029' : fraco(0.6),
                background: escolhida ? AMBAR : 'transparent', border: `1px solid ${escolhida ? AMBAR : fraco(0.25)}`,
              }}>{LETRAS[i]}</span>
              <span style={{ color: escolhida ? TEXTO : fraco(0.82), fontSize: 14.5, lineHeight: 1.5, paddingTop: 2 }}>{a}</span>
            </button>
          );
        })}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 22, flexWrap: 'wrap' }}>
        <button onClick={() => setAtual((i) => Math.max(0, i - 1))} disabled={atual === 0} style={{ ...botaoSecundario, opacity: atual === 0 ? 0.35 : 1, display: 'flex', alignItems: 'center', gap: 4 }}>
          <ChevronLeft size={14} /> Anterior
        </button>
        <button onClick={() => onMarcar(atual)} style={{ ...botaoSecundario, color: marcada ? AMBAR : fraco(0.65), borderColor: marcada ? 'rgba(217,165,92,0.45)' : fraco(0.14), display: 'flex', alignItems: 'center', gap: 6 }}>
          <Flag size={13} /> {marcada ? 'Marcada para revisar' : 'Marcar para revisar'}
        </button>
        <span style={{ flex: 1 }} />
        {atual < n - 1 ? (
          <button onClick={() => setAtual((i) => Math.min(n - 1, i + 1))} style={{ ...botaoSecundario, display: 'flex', alignItems: 'center', gap: 4 }}>
            Próxima <ChevronRight size={14} />
          </button>
        ) : (
          <button onClick={() => setConfirmar(true)} style={botaoPrimario()}>Entregar prova</button>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap', marginBottom: 12 }}>
        {prova.questoes.map((_, i) => {
          const respondida = prova.respostas[i] !== null;
          const comFlag = (prova.marcadas || []).includes(i);
          return (
            <button
              key={i}
              onClick={() => setAtual(i)}
              title={`Questão ${i + 1}${respondida ? ` — ${LETRAS[prova.respostas[i]]}` : ' — sem resposta'}${comFlag ? ' — marcada' : ''}`}
              style={{
                position: 'relative', width: 34, height: 34, borderRadius: 8, fontSize: 12.5, cursor: 'pointer',
                color: respondida ? TEXTO : fraco(0.45),
                background: respondida ? 'rgba(217,165,92,0.16)' : 'transparent',
                border: `1px solid ${i === atual ? AMBAR : fraco(0.12)}`,
              }}
            >
              {i + 1}
              {comFlag && <span style={{ position: 'absolute', top: 2, right: 3, width: 6, height: 6, borderRadius: '50%', background: AMBAR }} />}
            </button>
          );
        })}
        <span style={{ flex: 1 }} />
        {/* na última questão o botão grande acima já é o "Entregar" */}
        {atual < n - 1 && <button onClick={() => setConfirmar(true)} style={{ ...botaoSecundario, color: AMBAR }}>Entregar prova</button>}
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <span style={{ color: fraco(0.28), fontSize: 11.5 }}>Atalhos: a letra (ou o número) responde · ← → passa de questão</span>
        <button onClick={onSair} title="A prova continua contando; ao voltar você continua de onde parou" style={{ background: 'none', border: 'none', color: fraco(0.35), fontSize: 11.5, cursor: 'pointer', padding: 0 }}>
          Sair (o tempo continua)
        </button>
      </div>

      {confirmar && (
        <div onClick={() => setConfirmar(false)} style={{ position: 'fixed', inset: 0, zIndex: 4000, background: 'rgba(10,11,15,0.82)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div onClick={(e) => e.stopPropagation()} style={{ width: 380, maxWidth: '90vw', background: PAINEL, border: `1px solid ${fraco(0.12)}`, borderRadius: 14, padding: 22 }}>
            <div style={{ color: TEXTO, fontSize: 16, fontFamily: 'Georgia, serif', marginBottom: 8 }}>Entregar a prova?</div>
            <p style={{ color: fraco(0.55), fontSize: 13, lineHeight: 1.55, margin: '0 0 18px' }}>
              {semResposta
                ? `${semResposta === 1 ? 'Falta 1 questão' : `Faltam ${semResposta} questões`} sem resposta — conta${semResposta === 1 ? '' : 'm'} como erro.`
                : 'Todas respondidas.'}
              {(prova.marcadas || []).length > 0 && ` ${(prova.marcadas || []).length} marcada(s) para revisar.`}
            </p>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button onClick={() => setConfirmar(false)} style={botaoSecundario}>Continuar a prova</button>
              <button onClick={() => { setConfirmar(false); entregar(false); }} style={botaoPrimario()}>Entregar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// --- resultado ---------------------------------------------------------------

function Resultado({ registro, onVirarFlashcards, onNova, onExplicar, materias, destino, onDestino }) {
  const nota = useMemo(() => corrigir(registro.questoes, registro.respostas), [registro]);
  const erradas = registro.questoes.map((q, i) => i).filter((i) => registro.respostas[i] !== registro.questoes[i].correta);
  const [filtro, setFiltro] = useState(erradas.length ? 'erradas' : 'todas');
  const [virando, setVirando] = useState(false);
  const [aviso, setAviso] = useState(null);
  const [explicando, setExplicando] = useState({});   // índice -> true | mensagem de erro
  const [abertos, setAbertos] = useState({});          // textos de apoio abertos
  const virados = new Set(registro.flashcards || []);
  const lista = filtro === 'erradas' ? erradas : registro.questoes.map((q, i) => i);
  const fracos = nota.porAssunto.filter((a) => a.acertos < a.total).slice(0, 6);
  // questão real não tem matéria no caderno: o aluno escolhe para onde vão os cartões
  const temReais = registro.questoes.some((q) => q.origem);
  const destinoValido = materias.some((m) => m.id === destino);
  const podeVirar = (q) => !q.origem || destinoValido;
  const pendentes = erradas.filter((i) => !virados.has(registro.questoes[i].id) && podeVirar(registro.questoes[i]));
  const nomeDestino = (materias.find((m) => m.id === destino) || {}).nome;

  const virar = async (indices) => {
    setVirando(true);
    setAviso(null);
    try {
      await onVirarFlashcards(registro, indices.map((i) => registro.questoes[i]));
      const onde = temReais ? `na matéria ${nomeDestino}` : 'na matéria da questão';
      setAviso(indices.length === 1 ? `Virou flashcard, ${onde}.` : `${indices.length} flashcards criados, ${temReais ? onde : 'cada um na matéria da sua questão'}.`);
    } catch (err) {
      setAviso(`Não deu para criar: ${(err && err.message) || 'erro'}`);
    } finally {
      setVirando(false);
    }
  };

  const explicar = async (i) => {
    setExplicando((e) => ({ ...e, [i]: true }));
    try {
      await onExplicar(registro, i);
      setExplicando((e) => { const n = { ...e }; delete n[i]; return n; });
    } catch (err) {
      setExplicando((e) => ({ ...e, [i]: typeof err === 'string' ? err : (err && err.message) || 'Não deu para explicar agora.' }));
    }
  };

  return (
    <div style={{ maxWidth: 780, margin: '0 auto' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 22, flexWrap: 'wrap', marginBottom: 26 }}>
        <div data-nota="" style={{ fontFamily: 'Georgia, serif', color: corDaNota(nota.pct), fontSize: 52, lineHeight: 1 }}>
          {nota.acertos}<span style={{ fontSize: 26, color: fraco(0.35) }}>/{nota.total}</span>
        </div>
        <div>
          <div style={{ color: corDaNota(nota.pct), fontSize: 22, fontWeight: 600 }}>{nota.pct}%</div>
          <div style={{ color: fraco(0.45), fontSize: 12.5, marginTop: 3 }}>
            {registro.encerradaPorTempo
              ? `Acabou o tempo (${formatarRelogio(registro.limiteSeg)})`
              : `Tempo: ${formatarRelogio(registro.gastoSeg)} de ${formatarRelogio(registro.limiteSeg)}`}
            {' · '}{dataLegivel(registro.inicio)}
          </div>
          {nota.respondidas < nota.total && (
            <div style={{ color: fraco(0.4), fontSize: 12, marginTop: 2 }}>{nota.total - nota.respondidas} sem resposta (contam como erro)</div>
          )}
        </div>
        <span style={{ flex: 1 }} />
        <button onClick={onNova} style={botaoPrimario()}>Nova prova</button>
      </div>

      <div style={{ display: 'flex', gap: 30, flexWrap: 'wrap', marginBottom: 6 }}>
        <div style={{ flex: '1 1 300px', minWidth: 260 }}>
          <Secao titulo="Por matéria">
            {nota.porMateria.map((m) => <Barra key={m.materiaId} rotulo={m.nome} detalhe={`${m.acertos} de ${m.total}`} pct={Math.round((m.acertos / m.total) * 100)} />)}
          </Secao>
        </div>
        <div style={{ flex: '1 1 300px', minWidth: 260 }}>
          <Secao titulo="Onde estudar mais">
            {fracos.length === 0
              ? <p style={{ color: VERDE, fontSize: 13 }}>Acertou todos os assuntos.</p>
              : fracos.map((a) => (
                <div key={`${a.materiaId}|${a.assunto}`} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, padding: '5px 0', borderBottom: `1px solid ${fraco(0.05)}` }}>
                  <span style={{ color: fraco(0.75), fontSize: 12.5, minWidth: 0 }}>
                    {a.assunto} <span style={{ color: fraco(0.35) }}>· {a.materiaNome}</span>
                  </span>
                  <span style={{ color: corDaNota(Math.round((a.acertos / a.total) * 100)), fontSize: 12, flexShrink: 0 }}>{a.acertos} de {a.total}</span>
                </div>
              ))}
          </Secao>
        </div>
      </div>

      <Secao
        titulo="Correção"
        direita={(
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            <button onClick={() => setFiltro('erradas')} style={chip(filtro === 'erradas', false)}>Erradas ({erradas.length})</button>
            <button onClick={() => setFiltro('todas')} style={chip(filtro === 'todas', false)}>Todas ({registro.questoes.length})</button>
            {pendentes.length > 0 && (
              <button onClick={() => virar(pendentes)} disabled={virando} style={{ ...chip(false, virando), color: AMBAR, display: 'flex', alignItems: 'center', gap: 5 }}>
                <Layers size={12} /> Virar {pendentes.length === 1 ? 'a errada' : `as ${pendentes.length} erradas`} em flashcards
              </button>
            )}
          </div>
        )}
      >
        {temReais && erradas.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', margin: '0 0 12px' }}>
            <span style={{ color: fraco(0.5), fontSize: 12.5 }}>Flashcards das questões reais vão para</span>
            <select
              data-destino=""
              value={destinoValido ? destino : ''}
              onChange={(e) => onDestino(e.target.value)}
              style={{ background: PAINEL, color: TEXTO, border: `1px solid ${destinoValido ? fraco(0.18) : 'rgba(217,165,92,0.5)'}`, borderRadius: 8, padding: '5px 8px', fontSize: 12.5, fontFamily: 'inherit', maxWidth: 300 }}
            >
              <option value="" disabled>escolha a matéria...</option>
              {materias.map((m) => <option key={m.id} value={m.id}>{m.caderno} · {m.nome}</option>)}
            </select>
          </div>
        )}
        {aviso && <p style={{ color: AMBAR, fontSize: 12.5, margin: '0 0 10px' }}>{aviso}</p>}
        {lista.length === 0 && <p style={{ color: VERDE, fontSize: 13 }}>Nenhuma errada. 🎯</p>}
        {lista.map((i) => {
          const q = registro.questoes[i];
          const r = registro.respostas[i];
          const acertou = r === q.correta;
          const virou = virados.has(q.id);
          const textoBase = q.textoId && registro.textos ? registro.textos[q.textoId] : '';
          const estadoExplicar = explicando[i];
          return (
            <div key={q.id} className="prova-correcao" style={{ background: PAINEL, border: `1px solid ${fraco(0.08)}`, borderLeft: `3px solid ${acertou ? VERDE : VERMELHO}`, borderRadius: 11, padding: '14px 16px', marginBottom: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                <span style={{ color: acertou ? VERDE : VERMELHO, fontSize: 12, fontWeight: 600 }}>
                  {acertou ? <Check size={12} style={{ verticalAlign: -2 }} /> : <X size={12} style={{ verticalAlign: -2 }} />} Questão {i + 1}
                </span>
                <span style={{ color: fraco(0.38), fontSize: 11.5 }}>
                  {[q.materiaNome, q.assunto, ROTULO_DIF[q.dificuldade], q.origem && `${q.origem.nome}, questão ${q.origem.numero}`].filter(Boolean).join(' · ')}
                </span>
                {r === null && <span style={{ color: VERMELHO, fontSize: 11.5 }}>sem resposta</span>}
              </div>
              {textoBase && (
                <div style={{ margin: '0 0 8px' }}>
                  <button onClick={() => setAbertos((a) => ({ ...a, [i]: !a[i] }))} style={{ background: 'none', border: 'none', color: fraco(0.45), fontSize: 12, cursor: 'pointer', padding: 0, textDecoration: 'underline' }}>
                    {abertos[i] ? 'Esconder o texto de apoio' : 'Ver o texto de apoio'}
                  </button>
                  {abertos[i] && <p style={{ color: fraco(0.65), fontSize: 13, lineHeight: 1.6, whiteSpace: 'pre-wrap', margin: '7px 0 0', padding: '9px 11px', background: fraco(0.03), borderRadius: 8 }}>{textoBase}</p>}
                </div>
              )}
              <p style={{ color: TEXTO, fontSize: 14, lineHeight: 1.55, margin: '0 0 10px', whiteSpace: 'pre-wrap' }}>{q.enunciado}</p>
              {q.alternativas.map((a, k) => {
                const certa = k === q.correta;
                const errada = k === r && !certa;
                return (
                  <div key={k} style={{
                    display: 'flex', gap: 9, alignItems: 'flex-start', padding: '5px 8px', borderRadius: 7, marginBottom: 3,
                    background: certa ? 'rgba(142,191,122,0.1)' : errada ? 'rgba(214,130,140,0.1)' : 'transparent',
                  }}>
                    <span style={{ color: certa ? VERDE : errada ? VERMELHO : fraco(0.35), fontSize: 12.5, fontWeight: 700, minWidth: 14 }}>{LETRAS[k]}</span>
                    <span style={{ color: certa ? VERDE : errada ? VERMELHO : fraco(0.6), fontSize: 13, lineHeight: 1.5 }}>
                      {a}{certa ? '  ✓' : errada ? '  ← sua resposta' : ''}
                    </span>
                  </div>
                );
              })}
              {(q.explicacao || q.trecho) && (
                <div data-explicacao="" style={{ marginTop: 10, padding: '9px 11px', background: fraco(0.03), borderRadius: 8 }}>
                  {q.concorda === false && (
                    <p style={{ color: AMBAR, fontSize: 12.5, lineHeight: 1.5, margin: '0 0 6px' }}>
                      A IA acha que o gabarito oficial pode estar errado — confira se houve recurso.
                    </p>
                  )}
                  {q.explicacao && <p style={{ color: fraco(0.75), fontSize: 12.5, lineHeight: 1.55, margin: q.trecho ? '0 0 6px' : 0, whiteSpace: 'pre-wrap' }}>{q.explicacao}</p>}
                  {q.trecho && <p style={{ color: fraco(0.45), fontSize: 12, lineHeight: 1.5, margin: 0, fontStyle: 'italic' }}>No seu material: “{q.trecho}”</p>}
                </div>
              )}
              {q.origem && !q.explicacao && (
                <div style={{ marginTop: 9 }}>
                  {estadoExplicar === true ? (
                    <span style={{ color: fraco(0.5), fontSize: 12 }}>A IA está explicando...</span>
                  ) : iaDisponivel() ? (
                    <button data-explicar={i} onClick={() => explicar(i)} style={{ ...chip(false, false), display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <Sparkles size={12} /> Explicar com IA
                    </button>
                  ) : null}
                  {typeof estadoExplicar === 'string' && <span style={{ color: VERMELHO, fontSize: 12, marginLeft: 8 }}>{estadoExplicar}</span>}
                </div>
              )}
              {!acertou && (
                <div style={{ marginTop: 9, display: 'flex', justifyContent: 'flex-end' }}>
                  {virou
                    ? <span style={{ color: VERDE, fontSize: 12 }}><Check size={12} style={{ verticalAlign: -2 }} /> Virou flashcard</span>
                    : podeVirar(q)
                      ? <button onClick={() => virar([i])} disabled={virando} style={{ ...chip(false, virando), display: 'flex', alignItems: 'center', gap: 5 }}><Layers size={12} /> Virar flashcard</button>
                      : <span style={{ color: fraco(0.35), fontSize: 12 }}>Escolha acima a matéria dos flashcards</span>}
                </div>
              )}
            </div>
          );
        })}
      </Secao>
    </div>
  );
}

// --- tela --------------------------------------------------------------------

export function ProvaScreen({ store, cadernos, carregarNotas, onFlashcards, onBack }) {
  const [dados, setDados] = useState({ provas: [], emAndamento: null });
  const [carregado, setCarregado] = useState(false);
  const [tela, setTela] = useState('montar');   // montar | importar | pronta | fazendo | resultado
  const [gerada, setGerada] = useState(null);
  const [vendo, setVendo] = useState(null);
  const [origem, setOrigem] = useState(() => {
    try { return localStorage.getItem('prova-origem') === 'reais' ? 'reais' : 'ia'; } catch (err) { return 'ia'; }
  });
  const [banco, setBanco] = useState({ provas: [], destinoFlashcards: null });
  const dadosRef = useRef(dados);
  const bancoRef = useRef(banco);
  const docsDoBanco = useRef(new Map());

  const escolherOrigem = (o) => {
    setOrigem(o);
    try { localStorage.setItem('prova-origem', o); } catch (err) { /* sem storage: só não lembra */ }
  };

  // O banco de provas anteriores: um índice leve (BANCO_KEY) e um documento
  // por prova importada, carregado só quando é usado.
  const salvarBanco = useCallback((fn) => {
    const novo = fn(bancoRef.current);
    bancoRef.current = novo;
    setBanco(novo);
    store.save(BANCO_KEY, novo);
    return novo;
  }, [store]);

  const carregarBanco = useCallback(async (id) => {
    if (docsDoBanco.current.has(id)) return docsDoBanco.current.get(id);
    const doc = await store.load(bancoDocKey(id));
    if (doc) docsDoBanco.current.set(id, doc);
    return doc;
  }, [store]);

  const guardarImportada = (meta, doc) => {
    docsDoBanco.current.set(meta.id, doc);
    store.save(bancoDocKey(meta.id), doc);
    salvarBanco((b) => ({ ...b, provas: [meta, ...(b.provas || []).filter((x) => x.id !== meta.id)] }));
    escolherOrigem('reais');
    setTela('montar');
  };

  const apagarImportada = (id) => {
    docsDoBanco.current.delete(id);
    store.remove(bancoDocKey(id));
    salvarBanco((b) => ({ ...b, provas: (b.provas || []).filter((x) => x.id !== id) }));
  };

  const materias = useMemo(() => (cadernos || []).flatMap((c) => (c.materias || []).map((m) => ({ id: m.id, nome: m.name, caderno: c.name }))), [cadernos]);

  // Toda mudança vai para o estado e para o documento salvo (sincronizado).
  const salvar = useCallback((fn) => {
    const novos = fn(dadosRef.current);
    dadosRef.current = novos;
    setDados(novos);
    store.save(PROVAS_KEY, novos);
    return novos;
  }, [store]);

  const entregar = useCallback((porTempo, agora = Date.now()) => {
    const andamento = dadosRef.current.emAndamento;
    if (!andamento) return;
    const registro = finalizarProva(andamento, agora, porTempo);
    salvar((d) => guardarNoHistorico(d, registro));
    setVendo(registro);
    setTela('resultado');
  }, [salvar]);

  useEffect(() => {
    let cancelado = false;
    (async () => {
      let salvo = null;
      let indice = null;
      try { salvo = await store.load(PROVAS_KEY); } catch (err) { /* nada salvo */ }
      try { indice = await store.load(BANCO_KEY); } catch (err) { /* nada importado */ }
      if (cancelado) return;
      if (indice) {
        const b = { provas: Array.isArray(indice.provas) ? indice.provas : [], destinoFlashcards: indice.destinoFlashcards || null };
        bancoRef.current = b;
        setBanco(b);
      }
      const inicial = { provas: (salvo && Array.isArray(salvo.provas)) ? salvo.provas : [], emAndamento: (salvo && salvo.emAndamento) || null };
      dadosRef.current = inicial;
      setDados(inicial);
      setCarregado(true);
      // prova deixada no meio: continua, ou é entregue se o tempo já acabou
      if (inicial.emAndamento) {
        if (segundosRestantes(inicial.emAndamento) <= 0) {
          const a = inicial.emAndamento;
          const registro = finalizarProva(a, a.inicio + a.limiteSeg * 1000, true);
          salvar((d) => guardarNoHistorico(d, registro));
          setVendo(registro);
          setTela('resultado');
        } else {
          setTela('fazendo');
        }
      }
    })();
    return () => { cancelado = true; };
  }, [store, salvar]);

  const comecar = () => {
    const { questoes, config } = gerada;
    const andamento = {
      id: novoIdProva(),
      inicio: Date.now(),
      limiteSeg: Math.round(questoes.length * config.porQuestaoMin * 60),
      ...config,
      questoes,
      ...(gerada.textos && Object.keys(gerada.textos).length ? { textos: gerada.textos } : {}),
      respostas: questoes.map(() => null),
      marcadas: [],
    };
    salvar((d) => ({ ...d, emAndamento: andamento }));
    setGerada(null);
    setTela('fazendo');
  };

  const responder = useCallback((i, alternativa) => {
    salvar((d) => {
      if (!d.emAndamento) return d;
      const respostas = [...d.emAndamento.respostas];
      respostas[i] = respostas[i] === alternativa ? null : alternativa;   // clicar de novo desmarca
      return { ...d, emAndamento: { ...d.emAndamento, respostas } };
    });
  }, [salvar]);

  const marcar = useCallback((i) => {
    salvar((d) => {
      if (!d.emAndamento) return d;
      const m = d.emAndamento.marcadas || [];
      return { ...d, emAndamento: { ...d.emAndamento, marcadas: m.includes(i) ? m.filter((x) => x !== i) : [...m, i] } };
    });
  }, [salvar]);

  const virarFlashcards = async (registro, questoes) => {
    const destino = bancoRef.current.destinoFlashcards;
    const porMateria = new Map();
    for (const q of questoes) {
      // questão real vai para a matéria que o aluno escolheu
      const materiaId = q.origem ? destino : q.materiaId;
      if (!materiaId) throw new Error('escolha a matéria dos flashcards');
      porMateria.set(materiaId, [...(porMateria.get(materiaId) || []), q]);
    }
    const textoDe = (q) => (q.textoId && registro.textos ? registro.textos[q.textoId] : '');
    for (const [materiaId, qs] of porMateria) await onFlashcards(materiaId, qs.map((q) => questaoParaCartao(q, textoDe(q))));
    const ids = [...new Set([...(registro.flashcards || []), ...questoes.map((q) => q.id)])];
    salvar((d) => atualizarRegistro(d, registro.id, { flashcards: ids }));
    setVendo((v) => (v && v.id === registro.id ? { ...v, flashcards: ids } : v));
  };

  // Explicação de questão real, sob pedido: fica guardada na prova feita e no
  // banco (a próxima vez que a questão cair, já vem explicada).
  const explicar = async (registro, i) => {
    const q = registro.questoes[i];
    const textoBase = q.textoId && registro.textos ? registro.textos[q.textoId] : '';
    const { explicacao, concorda } = await pedirExplicacaoAIA(q, textoBase);
    const extra = concorda ? { explicacao } : { explicacao, concorda: false };
    // a partir do que está salvo agora, não do registro do clique: duas
    // explicações pedidas juntas não se apagam
    const comExplicacao = (qs) => qs.map((x, k) => (k === i ? { ...x, ...extra } : x));
    salvar((d) => {
      const atual = (d.provas || []).find((p) => p.id === registro.id);
      return atual && atual.questoes ? atualizarRegistro(d, registro.id, { questoes: comExplicacao(atual.questoes) }) : d;
    });
    setVendo((v) => (v && v.id === registro.id ? { ...v, questoes: comExplicacao(v.questoes) } : v));
    if (q.origem) {
      try {
        const carregado = await carregarBanco(q.origem.bancoId);
        const doc = docsDoBanco.current.get(q.origem.bancoId) || carregado;   // o mais novo, se outra explicação já mexeu
        if (doc) {
          const novo = { ...doc, questoes: doc.questoes.map((x) => (x.numero === q.origem.numero ? { ...x, ...extra } : x)) };
          docsDoBanco.current.set(q.origem.bancoId, novo);
          store.save(bancoDocKey(q.origem.bancoId), novo);
        }
      } catch (err) { /* a prova importada pode ter sido apagada: a explicação fica só na prova feita */ }
    }
  };

  const titulo = tela === 'fazendo' || tela === 'importar' ? null : tela === 'resultado' ? 'Resultado' : 'Prova';

  return (
    <div style={{
      width: '100%', height: '100vh', overflowY: 'auto', boxSizing: 'border-box',
      backgroundColor: FUNDO,
      backgroundImage: `linear-gradient(${fraco(0.035)} 1px, transparent 1px), linear-gradient(90deg, ${fraco(0.035)} 1px, transparent 1px)`,
      backgroundSize: '26px 26px',
      fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
      padding: tela === 'fazendo' ? '30px 30px 50px' : '70px 34px 60px',
    }}>
      <style>{`
        .prova-alt:hover { border-color: rgba(217,165,92,0.4) !important; }
        .prova-hist:hover { border-color: rgba(232,227,216,0.18) !important; }
      `}</style>

      {tela !== 'fazendo' && (
        <button
          onClick={tela === 'resultado' || tela === 'pronta' || tela === 'importar' ? () => { setTela('montar'); setGerada(null); setVendo(null); } : onBack}
          style={{
            position: 'fixed', top: 16, left: 16, zIndex: 10, display: 'flex', alignItems: 'center', gap: 6,
            background: 'rgba(29,32,41,0.9)', backdropFilter: 'blur(10px)', border: `1px solid ${fraco(0.12)}`,
            borderRadius: 10, padding: '8px 14px', color: TEXTO, cursor: 'pointer', fontSize: 13,
          }}
        >
          <ChevronLeft size={15} /> {tela === 'montar' ? 'Cadernos' : 'Provas'}
        </button>
      )}

      {titulo && (
        <h1 style={{ color: TEXTO, fontFamily: 'Georgia, serif', fontSize: 26, fontWeight: 400, margin: '0 0 24px', maxWidth: tela === 'resultado' ? 780 : 'none', marginLeft: tela === 'resultado' ? 'auto' : 0, marginRight: tela === 'resultado' ? 'auto' : 0 }}>
          {titulo}
        </h1>
      )}

      {!carregado ? (
        <p style={{ color: fraco(0.35), fontSize: 13 }}>Carregando...</p>
      ) : tela === 'montar' ? (
        <Montar
          origem={origem}
          onOrigem={escolherOrigem}
          cadernos={cadernos}
          carregarNotas={carregarNotas}
          provas={dados.provas}
          banco={banco}
          carregarBanco={carregarBanco}
          onImportar={() => setTela('importar')}
          onApagar={apagarImportada}
          onGerada={(g) => { setGerada(g); setTela('pronta'); }}
          onVerProva={(p) => { setVendo(p); setTela('resultado'); }}
        />
      ) : tela === 'importar' ? (
        <ImportarProva onSalvo={guardarImportada} onCancelar={() => setTela('montar')} />
      ) : tela === 'pronta' && gerada ? (
        <Pronta gerada={gerada} onComecar={comecar} onDescartar={() => { setGerada(null); setTela('montar'); }} />
      ) : tela === 'fazendo' && dados.emAndamento ? (
        <Fazendo
          prova={dados.emAndamento}
          onResponder={responder}
          onMarcar={marcar}
          onEntregar={entregar}
          onSair={onBack}
        />
      ) : tela === 'resultado' && vendo && vendo.questoes ? (
        <Resultado
          registro={vendo}
          onVirarFlashcards={virarFlashcards}
          onExplicar={explicar}
          materias={materias}
          destino={banco.destinoFlashcards}
          onDestino={(id) => salvarBanco((b) => ({ ...b, destinoFlashcards: id }))}
          onNova={() => { setVendo(null); setTela('montar'); }}
        />
      ) : null}
    </div>
  );
}
