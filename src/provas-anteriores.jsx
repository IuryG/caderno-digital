// Provas anteriores, a parte com tela: importar uma prova com o gabarito dela
// (ImportarProva) e montar uma prova com as questões reais (MontarReais). A
// lógica fica em provas-anteriores.js.

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Check, FileUp, FileText, Trash2, Prancheta } from './icons.js';
import { iaDisponivel } from './ia.js';
import { textoDasPaginas } from './pdf.jsx';
import { recusarPdf } from './arquivos.js';
import { LETRAS, TEMPOS_POR_QUESTAO, formatarRelogio } from './prova.js';
import {
  MOTIVOS, PARTES_AO_MESMO_TEMPO, QUANTIDADES_REAIS, nomeDoArquivo, dividirEmPartes, lerParte, juntarPartes,
  lerGabarito, aplicarGabarito, montarBanco, rotuloTabela, novoIdBanco, emParalelo, pedirQuestoesAIA,
  pedirGabaritoAIA, sortearQuestoesReais, questoesFeitas, questoesDisponiveis, idQuestaoReal,
} from './provas-anteriores.js';
import {
  PAINEL, TEXTO, AMBAR, VERDE, VERMELHO, fraco, chip, botaoPrimario, botaoSecundario, Secao,
} from './prova-estilo.jsx';

const campo = {
  width: '100%', boxSizing: 'border-box', background: 'rgba(232,227,216,0.06)', border: `1px solid ${fraco(0.15)}`,
  borderRadius: 9, padding: '9px 12px', color: TEXTO, fontSize: 13.5, outline: 'none', fontFamily: 'inherit',
};

const dataCurta = (ms) => {
  const d = new Date(ms);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
};

const listaDeNumeros = (ns) => {
  const s = [...ns].sort((a, b) => a - b);
  return s.length > 12 ? `${s.slice(0, 12).join(', ')} e mais ${s.length - 12}` : s.join(', ');
};

// Erro que não adianta tentar de novo: sem login ou sem limite de uso.
const erroDefinitivo = (msg) => /login|limite de uso|não achei o claude|só funciona no app/i.test(msg || '');
const mensagem = (err) => (typeof err === 'string' ? err : (err && err.message) || 'erro desconhecido');

// --- escolher arquivo --------------------------------------------------------

function EscolherPdf({ rotulo, dica, arquivo, onEscolher, desabilitado }) {
  const entrada = useRef(null);
  const [erro, setErro] = useState(null);
  return (
    <div style={{ marginBottom: 14 }}>
      <div style={{ color: fraco(0.55), fontSize: 12.5, marginBottom: 6 }}>{rotulo}</div>
      <button
        type="button"
        disabled={desabilitado}
        onClick={() => entrada.current && entrada.current.click()}
        data-escolher={rotulo}
        style={{
          display: 'flex', alignItems: 'center', gap: 10, width: '100%', textAlign: 'left', cursor: desabilitado ? 'default' : 'pointer',
          background: arquivo ? 'rgba(217,165,92,0.08)' : fraco(0.03),
          border: `1px dashed ${arquivo ? 'rgba(217,165,92,0.45)' : fraco(0.2)}`, borderRadius: 10, padding: '12px 14px',
        }}
      >
        {arquivo ? <FileText size={18} style={{ color: AMBAR, flexShrink: 0 }} /> : <FileUp size={18} style={{ color: fraco(0.45), flexShrink: 0 }} />}
        <span style={{ minWidth: 0, flex: 1 }}>
          <span style={{ display: 'block', color: arquivo ? TEXTO : fraco(0.6), fontSize: 13.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {arquivo ? arquivo.name : 'Escolher PDF...'}
          </span>
          <span style={{ color: fraco(0.35), fontSize: 11.5 }}>{arquivo ? 'Clique para trocar' : dica}</span>
        </span>
      </button>
      <input
        ref={entrada}
        type="file"
        accept="application/pdf,.pdf"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files && e.target.files[0];
          e.target.value = '';
          if (!f) return;
          const recusa = recusarPdf(f);
          setErro(recusa);
          if (!recusa) onEscolher(f);
        }}
      />
      {erro && <p style={{ color: VERMELHO, fontSize: 12, margin: '6px 0 0' }}>{erro}</p>}
    </div>
  );
}

// --- uma questão, com a certa marcada (conferência) --------------------------

function QuestaoConferida({ q, textoBase }) {
  const [verTexto, setVerTexto] = useState(false);
  return (
    <div data-amostra={q.numero} style={{ background: PAINEL, border: `1px solid ${fraco(0.08)}`, borderRadius: 11, padding: '13px 15px', marginBottom: 9 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap', marginBottom: 7 }}>
        <span style={{ color: AMBAR, fontSize: 12.5, fontWeight: 600 }}>Questão {q.numero}</span>
        <span style={{ color: fraco(0.38), fontSize: 11.5 }}>{q.disciplina} · {q.assunto}</span>
        {textoBase && (
          <button onClick={() => setVerTexto((v) => !v)} style={{ background: 'none', border: 'none', color: fraco(0.45), fontSize: 11.5, cursor: 'pointer', padding: 0, textDecoration: 'underline' }}>
            {verTexto ? 'esconder o texto de apoio' : 'ver o texto de apoio'}
          </button>
        )}
      </div>
      {verTexto && <p style={{ color: fraco(0.6), fontSize: 12.5, lineHeight: 1.55, whiteSpace: 'pre-wrap', margin: '0 0 9px', padding: '8px 10px', background: fraco(0.03), borderRadius: 7 }}>{textoBase}</p>}
      <p style={{ color: TEXTO, fontSize: 13.5, lineHeight: 1.55, margin: '0 0 8px', whiteSpace: 'pre-wrap' }}>{q.enunciado}</p>
      {q.alternativas.map((a, k) => {
        const certa = k === q.correta;
        return (
          <div key={k} style={{ display: 'flex', gap: 9, padding: '4px 8px', borderRadius: 7, marginBottom: 2, background: certa ? 'rgba(142,191,122,0.1)' : 'transparent' }}>
            <span style={{ color: certa ? VERDE : fraco(0.35), fontSize: 12.5, fontWeight: 700, minWidth: 14 }}>{LETRAS[k]}</span>
            <span style={{ color: certa ? VERDE : fraco(0.62), fontSize: 13, lineHeight: 1.5 }}>{a}{certa ? '  ✓ gabarito' : ''}</span>
          </div>
        );
      })}
    </div>
  );
}

// --- importar ----------------------------------------------------------------

export function ImportarProva({ onSalvo, onCancelar }) {
  const [arquivoProva, setArquivoProva] = useState(null);
  const [arquivoGabarito, setArquivoGabarito] = useState(null);
  const [nome, setNome] = useState('');
  const [etapa, setEtapa] = useState('escolher');   // escolher | lendo | conferir
  const [progresso, setProgresso] = useState({ texto: '', prontas: 0, total: 0, gabarito: false });
  const [segundos, setSegundos] = useState(0);
  const [erro, setErro] = useState(null);
  const [lido, setLido] = useState(null);           // { lidas, gabarito, avisos }
  const [tabela, setTabela] = useState(0);
  const [verTodas, setVerTodas] = useState(false);
  const pedidoAtual = useRef(0);

  useEffect(() => {
    if (etapa !== 'lendo') return undefined;
    setSegundos(0);
    const id = setInterval(() => setSegundos((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [etapa]);

  const escolherProva = (f) => {
    setArquivoProva(f);
    if (!nome.trim()) setNome(nomeDoArquivo(f.name));
  };

  const podeLer = iaDisponivel() && arquivoProva && arquivoGabarito && etapa === 'escolher';

  const ler = async () => {
    if (!podeLer) return;
    const meu = ++pedidoAtual.current;
    const vivo = () => meu === pedidoAtual.current;
    setErro(null);
    setEtapa('lendo');
    try {
      setProgresso({ texto: 'Lendo o texto do PDF da prova...', prontas: 0, total: 0, gabarito: false });
      const paginasProva = await textoDasPaginas(arquivoProva, (n, t) => vivo() && setProgresso((p) => ({ ...p, texto: `Lendo o texto da prova... página ${n} de ${t}` })));
      if (!vivo()) return;
      const partes = dividirEmPartes(paginasProva);
      if (!partes.length) throw new Error('O PDF da prova não tem texto: parece escaneado (só imagem). Por enquanto o app só lê PDF com texto — no Gran, a versão para baixar costuma ter.');
      const paginasGabarito = await textoDasPaginas(arquivoGabarito);
      if (!vivo()) return;
      const textoGabarito = paginasGabarito.map((p) => p.texto).filter(Boolean).join('\n\n');
      if (!textoGabarito.trim()) throw new Error('O PDF do gabarito não tem texto: parece escaneado (só imagem). Por enquanto o app só lê PDF com texto.');

      const capa = (paginasProva.find((p) => p.texto.trim()) || { texto: '' }).texto;
      setProgresso({ texto: '', prontas: 0, total: partes.length, gabarito: false });

      // o gabarito e as partes da prova correm ao mesmo tempo
      const gabaritoPromessa = pedirGabaritoAIA(textoGabarito, capa).then((bruto) => {
        if (vivo()) setProgresso((p) => ({ ...p, gabarito: true }));
        return lerGabarito(bruto);
      });
      gabaritoPromessa.catch(() => {});   // o erro é tratado no await lá embaixo

      const falhas = [];
      const resultados = await emParalelo(partes, PARTES_AO_MESMO_TEMPO, async (parte) => {
        for (let tentativa = 1; tentativa <= 2; tentativa++) {
          if (!vivo()) return null;
          try {
            const r = lerParte(await pedirQuestoesAIA(parte), parte);
            if (vivo()) setProgresso((p) => ({ ...p, prontas: p.prontas + 1 }));
            return r;
          } catch (err) {
            if (erroDefinitivo(mensagem(err))) throw err;
            if (tentativa === 2) {
              falhas.push(parte.de === parte.ate ? `${parte.de}` : `${parte.de} a ${parte.ate}`);
              if (vivo()) setProgresso((p) => ({ ...p, prontas: p.prontas + 1 }));
            }
          }
        }
        return null;
      });
      if (!vivo()) return;
      const gabarito = await gabaritoPromessa;
      if (!vivo()) return;

      const lidas = juntarPartes(resultados.filter(Boolean));
      const avisos = [];
      if (falhas.length) avisos.push(`A IA não conseguiu ler as páginas ${falhas.join(', ')} da prova (as questões delas aparecem como "não consegui ler").`);
      setLido({ lidas, gabarito, avisos });
      setTabela(gabarito.sugerida >= 0 ? gabarito.sugerida : 0);
      setEtapa('conferir');
    } catch (err) {
      if (!vivo()) return;
      setErro(mensagem(err));
      setEtapa('escolher');
    }
  };

  const cancelarLeitura = () => { pedidoAtual.current += 1; setEtapa('escolher'); };

  const resultado = useMemo(() => (lido ? aplicarGabarito(lido.lidas, lido.gabarito.tabelas[tabela]) : null), [lido, tabela]);

  const amostra = useMemo(() => {
    if (!resultado) return [];
    const qs = resultado.questoes;
    if (verTodas || qs.length <= 3) return qs;
    return [qs[0], qs[Math.floor(qs.length / 2)], qs[qs.length - 1]];
  }, [resultado, verTodas]);

  const salvar = () => {
    if (!resultado || !resultado.questoes.length || !nome.trim()) return;
    const id = novoIdBanco();
    const { meta, doc } = montarBanco({
      id, nome: nome.trim(), capa: lido.lidas.capa, tabela: lido.gabarito.tabelas[tabela],
      questoes: resultado.questoes, textos: lido.lidas.textos,
    });
    onSalvo(meta, doc);
  };

  if (etapa === 'conferir' && lido && resultado) {
    const { gabarito, lidas, avisos } = lido;
    const porMotivo = {};
    for (const p of resultado.problemas) (porMotivo[p.motivo] = porMotivo[p.motivo] || []).push(p.numero);
    const disciplinas = {};
    for (const q of resultado.questoes) disciplinas[q.disciplina] = (disciplinas[q.disciplina] || 0) + 1;
    const noGabarito = Object.keys(gabarito.tabelas[tabela].respostas).length;
    return (
      <div style={{ maxWidth: 760 }}>
        <h1 style={{ color: TEXTO, fontFamily: 'Georgia, serif', fontSize: 26, fontWeight: 400, margin: '0 0 6px' }}>Confira antes de salvar</h1>
        <p style={{ color: fraco(0.5), fontSize: 13, lineHeight: 1.55, margin: '0 0 22px' }}>
          Compare as questões abaixo com o PDF: a resposta marcada em verde tem de ser a do gabarito.
        </p>

        <Secao titulo="Nome">
          <input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: PM-RO 2022 – Soldado" style={campo} maxLength={80} />
        </Secao>

        {gabarito.tabelas.length > 1 && (
          <Secao titulo="Qual gabarito é desta prova?">
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {gabarito.tabelas.map((t, i) => (
                <button key={i} onClick={() => setTabela(i)} style={chip(tabela === i, false)} data-tabela={i}>
                  {tabela === i && <Check size={11} style={{ marginRight: 4, verticalAlign: -1 }} />}
                  {rotuloTabela(t)}{i === gabarito.sugerida && <span style={{ opacity: 0.6 }}> (sugerido)</span>}
                </button>
              ))}
            </div>
            <p style={{ color: fraco(0.42), fontSize: 12, lineHeight: 1.5, margin: '8px 0 0' }}>
              {(lidas.capa.cargo || lidas.capa.tipo) && <>A capa da prova diz: <b style={{ color: fraco(0.7), fontWeight: 600 }}>{[lidas.capa.cargo, lidas.capa.tipo].filter(Boolean).join(' · ')}</b>. </>}
              {gabarito.sugerida >= 0 ? gabarito.motivo : 'Não deu para saber sozinho qual é: escolha pela capa da prova.'}
            </p>
          </Secao>
        )}

        <Secao titulo="Resultado da leitura">
          <p data-resumo="" style={{ color: TEXTO, fontSize: 15, margin: '0 0 8px' }}>
            <b style={{ color: resultado.questoes.length ? VERDE : VERMELHO }}>{resultado.questoes.length} questões prontas</b>
            <span style={{ color: fraco(0.5) }}> · {noGabarito} no gabarito</span>
          </p>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
            {Object.entries(disciplinas).map(([d, n]) => (
              <span key={d} style={{ ...chip(false, false), cursor: 'default' }}>{d} <span style={{ opacity: 0.6 }}>({n})</span></span>
            ))}
          </div>
          {Object.entries(porMotivo).map(([motivo, ns]) => (
            <p key={motivo} data-motivo={motivo} style={{ color: motivo === 'anulada' ? fraco(0.5) : AMBAR, fontSize: 12.5, lineHeight: 1.5, margin: '0 0 4px' }}>
              Fora — {MOTIVOS[motivo]}: {ns.length === 1 ? 'questão' : 'questões'} {listaDeNumeros(ns)}
            </p>
          ))}
          {avisos.map((a, i) => <p key={i} style={{ color: AMBAR, fontSize: 12.5, lineHeight: 1.5, margin: '0 0 4px' }}>{a}</p>)}
        </Secao>

        {resultado.questoes.length > 0 && (
          <Secao
            titulo={verTodas ? `Todas as questões (${resultado.questoes.length})` : 'Amostra para conferir'}
            direita={resultado.questoes.length > 3 && (
              <button onClick={() => setVerTodas((v) => !v)} style={chip(verTodas, false)}>{verTodas ? 'Só a amostra' : `Ver todas (${resultado.questoes.length})`}</button>
            )}
          >
            {amostra.map((q) => <QuestaoConferida key={q.numero} q={q} textoBase={q.textoId ? lidas.textos[q.textoId] : ''} />)}
          </Secao>
        )}

        {!nome.trim() && <p style={{ color: AMBAR, fontSize: 12.5, margin: '0 0 10px' }}>Dê um nome à prova para salvar.</p>}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 30 }}>
          <button onClick={salvar} disabled={!resultado.questoes.length || !nome.trim()} style={botaoPrimario(resultado.questoes.length > 0 && !!nome.trim())}>
            Salvar no banco ({resultado.questoes.length} questões)
          </button>
          <button onClick={() => { setLido(null); setEtapa('escolher'); }} style={botaoSecundario}>Ler de novo</button>
          <button onClick={onCancelar} style={botaoSecundario}>Cancelar</button>
        </div>
      </div>
    );
  }

  const lendo = etapa === 'lendo';
  return (
    <div style={{ maxWidth: 560 }}>
      <h1 style={{ color: TEXTO, fontFamily: 'Georgia, serif', fontSize: 26, fontWeight: 400, margin: '0 0 6px' }}>Importar prova anterior</h1>
      <p style={{ color: fraco(0.5), fontSize: 13, lineHeight: 1.55, margin: '0 0 22px' }}>
        A IA separa as questões do PDF da prova e lê as respostas do PDF do gabarito. Antes de salvar, você confere uma amostra.
      </p>

      <EscolherPdf rotulo="PDF da prova" dica="O caderno de questões" arquivo={arquivoProva} onEscolher={escolherProva} desabilitado={lendo} />
      <EscolherPdf rotulo="PDF do gabarito desta prova" dica="De preferência o definitivo (já com as anuladas)" arquivo={arquivoGabarito} onEscolher={setArquivoGabarito} desabilitado={lendo} />

      <div style={{ marginBottom: 18 }}>
        <div style={{ color: fraco(0.55), fontSize: 12.5, marginBottom: 6 }}>Nome</div>
        <input value={nome} onChange={(e) => setNome(e.target.value)} disabled={lendo} placeholder="Ex.: PM-RO 2022 – Soldado" style={campo} maxLength={80} data-nome="" />
      </div>

      {erro && <p style={{ color: VERMELHO, fontSize: 12.5, lineHeight: 1.5, margin: '0 0 14px' }}>{erro}</p>}

      {!iaDisponivel() && <p style={{ color: fraco(0.45), fontSize: 13 }}>Ler a prova usa a IA, que só funciona no app instalado.</p>}

      {lendo ? (
        <div data-lendo="" style={{ background: fraco(0.03), border: `1px solid ${fraco(0.08)}`, borderRadius: 11, padding: '14px 16px' }}>
          <p style={{ color: TEXTO, fontSize: 13.5, margin: '0 0 6px' }}>
            {progresso.total
              ? `Separando as questões: ${progresso.prontas} de ${progresso.total} partes · gabarito ${progresso.gabarito ? 'lido' : 'sendo lido'}`
              : progresso.texto}
          </p>
          {progresso.total > 0 && (
            <div style={{ height: 4, background: fraco(0.06), borderRadius: 2, overflow: 'hidden', margin: '8px 0' }}>
              <div style={{ width: `${((progresso.prontas + (progresso.gabarito ? 1 : 0)) / (progresso.total + 1)) * 100}%`, height: '100%', background: AMBAR, transition: 'width 0.3s ease' }} />
            </div>
          )}
          <p style={{ color: fraco(0.38), fontSize: 11.5, margin: 0 }}>
            {segundos}s · uma prova de 60 questões costuma levar de 2 a 5 minutos. Pode deixar aberto e voltar depois.
          </p>
          <button onClick={cancelarLeitura} style={{ ...botaoSecundario, marginTop: 12 }}>Cancelar</button>
        </div>
      ) : (
        <div style={{ display: 'flex', gap: 10 }}>
          <button onClick={ler} disabled={!podeLer} style={botaoPrimario(!!podeLer)}>Ler a prova e o gabarito</button>
          <button onClick={onCancelar} style={botaoSecundario}>Voltar</button>
        </div>
      )}
    </div>
  );
}

// --- montar prova com as questões reais --------------------------------------

export function MontarReais({ banco, carregarBanco, provas, onImportar, onApagar, onGerada }) {
  const lista = (banco && banco.provas) || [];
  const [escolhidos, setEscolhidos] = useState(() => lista.map((b) => b.id));
  const [docs, setDocs] = useState({});
  const [disciplinas, setDisciplinas] = useState(() => new Set());
  const [quantidade, setQuantidade] = useState(10);
  const [porQuestao, setPorQuestao] = useState(3);
  const [apagando, setApagando] = useState(null);
  const [erro, setErro] = useState(null);

  // banco novo entra já escolhido; apagado sai
  const idsRef = useRef(lista.map((b) => b.id));
  const idsChave = lista.map((b) => b.id).join('|');
  useEffect(() => {
    const antes = new Set(idsRef.current);
    const agora = idsChave ? idsChave.split('|') : [];
    idsRef.current = agora;
    setEscolhidos((e) => [...e.filter((id) => agora.includes(id)), ...agora.filter((id) => !antes.has(id) && !e.includes(id))]);
  }, [idsChave]);

  useEffect(() => {
    for (const id of escolhidos) {
      if (docs[id] !== undefined) continue;
      setDocs((d) => ({ ...d, [id]: null }));
      carregarBanco(id).then((doc) => setDocs((d) => ({ ...d, [id]: doc || { id, questoes: [], textos: {} } })))
        .catch(() => setDocs((d) => ({ ...d, [id]: { id, questoes: [], textos: {} } })));
    }
  }, [escolhidos, docs, carregarBanco]);

  const metaEscolhidos = lista.filter((b) => escolhidos.includes(b.id));
  const todasDisciplinas = useMemo(() => {
    const soma = {};
    for (const b of metaEscolhidos) for (const [d, n] of Object.entries(b.disciplinas || {})) soma[d] = (soma[d] || 0) + n;
    return Object.entries(soma).sort((a, b) => b[1] - a[1]);
  }, [metaEscolhidos]);

  const filtro = useMemo(() => new Set([...disciplinas].filter((d) => todasDisciplinas.some(([x]) => x === d))), [disciplinas, todasDisciplinas]);
  const carregando = escolhidos.some((id) => !docs[id]);
  const bancos = metaEscolhidos.map((b) => docs[b.id] && { ...docs[b.id], nome: b.nome }).filter(Boolean);
  const disponiveis = carregando ? 0 : questoesDisponiveis(bancos, filtro);
  const feitas = useMemo(() => questoesFeitas(provas), [provas]);
  const nuncaFeitas = useMemo(() => {
    let n = 0;
    for (const b of bancos) {
      for (const q of b.questoes || []) {
        if ((!filtro.size || filtro.has(q.disciplina)) && !feitas.has(idQuestaoReal(b.id, q.numero))) n++;
      }
    }
    return n;
  }, [bancos, filtro, feitas]);

  const opcoes = QUANTIDADES_REAIS.filter((q) => q < disponiveis);
  const qtd = quantidade === 'todas' ? disponiveis : Math.min(quantidade, disponiveis);
  const podeMontar = !carregando && disponiveis > 0 && qtd > 0;

  const alternarDisciplina = (d) => setDisciplinas((s) => {
    const n = new Set(s);
    if (n.has(d)) n.delete(d); else n.add(d);
    return n;
  });

  const montar = () => {
    if (!podeMontar) return;
    setErro(null);
    const { questoes, textos } = sortearQuestoesReais({ bancos, disciplinas: filtro, quantidade: qtd, feitas });
    if (!questoes.length) { setErro('Nenhuma questão com esses filtros.'); return; }
    const materias = [];
    for (const q of questoes) if (!materias.some((m) => m.id === q.materiaId)) materias.push({ id: q.materiaId, nome: q.materiaNome });
    const repetidas = questoes.filter((q) => feitas.has(q.id)).length;
    onGerada({
      questoes, textos,
      avisos: repetidas ? [`${repetidas} ${repetidas === 1 ? 'questão você já fez' : 'questões você já fez'} antes: as que você nunca fez acabaram.`] : [],
      config: {
        origem: 'reais',
        bancos: [...new Set(questoes.map((q) => q.origem.bancoId))].map((id) => ({ id, nome: (lista.find((b) => b.id === id) || {}).nome || 'Prova' })),
        materias, dificuldade: null, porQuestaoMin: porQuestao, quantidadePedida: qtd,
      },
    });
  };

  if (!lista.length) {
    return (
      <div style={{ maxWidth: 520 }}>
        <div style={{ color: AMBAR, marginBottom: 10 }}><Prancheta size={28} /></div>
        <p style={{ color: TEXTO, fontSize: 15, lineHeight: 1.55, margin: '0 0 8px' }}>Nenhuma prova anterior ainda.</p>
        <p style={{ color: fraco(0.5), fontSize: 13, lineHeight: 1.6, margin: '0 0 18px' }}>
          Baixe no Gran a prova de um concurso e o gabarito dela (dois PDFs) e importe aqui. As questões vão para o seu banco, e daí saem provas com questões de verdade, corrigidas pelo gabarito oficial.
        </p>
        <button onClick={onImportar} style={{ ...botaoPrimario(), display: 'flex', alignItems: 'center', gap: 7 }}><FileUp size={14} /> Importar prova anterior</button>
      </div>
    );
  }

  return (
    <div>
      <Secao titulo="Provas no seu banco" direita={<button onClick={onImportar} style={{ ...chip(false, false), color: AMBAR, display: 'flex', alignItems: 'center', gap: 5 }}><FileUp size={12} /> Importar prova anterior</button>}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {lista.map((b) => {
            const usar = escolhidos.includes(b.id);
            return (
              <div key={b.id} data-banco={b.id} style={{
                display: 'flex', alignItems: 'center', gap: 10, padding: '9px 12px', borderRadius: 10,
                background: fraco(0.03), border: `1px solid ${usar ? 'rgba(217,165,92,0.3)' : fraco(0.08)}`, opacity: usar ? 1 : 0.55,
              }}>
                <input type="checkbox" checked={usar} onChange={() => setEscolhidos((e) => (usar ? e.filter((x) => x !== b.id) : [...e, b.id]))} style={{ accentColor: AMBAR }} aria-label={`Usar ${b.nome}`} />
                <span style={{ minWidth: 0, flex: 1 }}>
                  <span style={{ display: 'block', color: TEXTO, fontSize: 13.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{b.nome}</span>
                  <span style={{ color: fraco(0.38), fontSize: 11.5 }}>
                    {b.total} questões{[b.cargo, b.tipo].filter(Boolean).length ? ` · ${[b.cargo, b.tipo].filter(Boolean).join(' · ')}` : ''} · importada em {dataCurta(b.importadaEm)}
                  </span>
                </span>
                {apagando === b.id ? (
                  <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <span style={{ color: fraco(0.55), fontSize: 12 }}>Apagar?</span>
                    <button onClick={() => { setApagando(null); onApagar(b.id); }} style={{ ...chip(false, false), color: VERMELHO, borderColor: 'rgba(214,130,140,0.4)' }}>Apagar</button>
                    <button onClick={() => setApagando(null)} style={chip(false, false)}>Não</button>
                  </span>
                ) : (
                  <button onClick={() => setApagando(b.id)} title="Apagar do banco (as provas já feitas continuam no histórico)" style={{ background: 'none', border: 'none', color: fraco(0.35), cursor: 'pointer', padding: 4 }}>
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </Secao>

      {metaEscolhidos.length > 0 && (
        <Secao titulo="Disciplinas">
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button onClick={() => setDisciplinas(new Set())} style={chip(filtro.size === 0, false)}>Todas</button>
            {todasDisciplinas.map(([d, n]) => (
              <button key={d} onClick={() => alternarDisciplina(d)} style={chip(filtro.has(d), false)}>
                {filtro.has(d) && <Check size={11} style={{ marginRight: 4, verticalAlign: -1 }} />}{d} <span style={{ opacity: 0.6 }}>({n})</span>
              </button>
            ))}
          </div>
        </Secao>
      )}

      <Secao titulo="Questões">
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {opcoes.map((q) => (
            <button key={q} onClick={() => setQuantidade(q)} style={{ ...chip(quantidade === q, false), minWidth: 46 }}>{q}</button>
          ))}
          {disponiveis > 0 && (
            <button onClick={() => setQuantidade('todas')} style={chip(quantidade === 'todas' || !opcoes.includes(quantidade), false)}>Todas ({disponiveis})</button>
          )}
        </div>
        <p style={{ color: fraco(0.42), fontSize: 12, lineHeight: 1.5, margin: '8px 0 0' }}>
          {carregando ? 'Abrindo o banco...' : disponiveis
            ? `${nuncaFeitas} de ${disponiveis} você ainda não fez — essas vêm primeiro.`
            : 'Escolha ao menos uma prova do banco.'}
        </p>
      </Secao>

      <Secao titulo="Tempo">
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {TEMPOS_POR_QUESTAO.map((t) => (
            <button key={t} onClick={() => setPorQuestao(t)} style={chip(porQuestao === t, false)}>{String(t).replace('.', ',')} min por questão</button>
          ))}
        </div>
        <p style={{ color: fraco(0.45), fontSize: 12, margin: '8px 0 0' }}>
          Tempo total: {formatarRelogio(Math.round(qtd * porQuestao * 60))}. Para treinar no ritmo da prova de verdade, divida a duração dela pelo número de questões.
        </p>
      </Secao>

      {erro && <p style={{ color: VERMELHO, fontSize: 12.5, margin: '0 0 14px' }}>{erro}</p>}
      <button onClick={montar} disabled={!podeMontar} style={botaoPrimario(podeMontar)}>Montar prova</button>
    </div>
  );
}
