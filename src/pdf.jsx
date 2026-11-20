// PDF dentro do caderno: o aluno arrasta o arquivo pro canvas, ele vira um
// cartão, e clicar abre o leitor em tela cheia com as ferramentas de anotação.
//
// As anotações vivem na própria nota do canvas (e portanto sincronizam junto com
// o resto). Os bytes do PDF ficam no IndexedDB, com upload opcional pra nuvem —
// ver src/arquivos.js.

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  X, ChevronLeft, ChevronRight, Search, Highlighter, Minus, Pen, Download,
  MessageSquare, Trash2, Plus, FileText,
} from './icons.js';
import { lerArquivo, formatarTamanho } from './arquivos.js';
import { estaNoAplicativo } from './atualizacao.js';
import { operacoesDeDesenho, gravarAnotacoes, carregarPdfLib, nomeAnotado } from './pdf-salvar.js';
import {
  CORES_ANOTACAO, retanguloDeArrasto, paraPixels, sublinhadoDe, arrastoValido,
  normalizarTraco, tracoParaPath, anotacoesDaPagina, acharNasPaginas, textoDaPagina,
} from './pdf-anotacoes.js';

// O pdf.js vem da pasta do próprio app, não de CDN: como programa instalado,
// o aluno precisa conseguir abrir um PDF sem internet. Resolvido em tempo de
// execução a partir da página, então funciona igual servido por http, aberto
// como arquivo local ou dentro do Tauri.
const basePdfjs = () => new URL('./', typeof location !== 'undefined' ? location.href : 'http://localhost/').href;

const TEXTO = '#ece7db';
const PAINEL = '#1d2029';
const fraco = (a) => `rgba(232,227,216,${a})`;

// Carrega o pdf.js uma vez só e reaproveita. É ~460 KB: não vale trazer junto
// com o app se o aluno nunca abrir um PDF.
let promessaPdfjs = null;
export function carregarPdfjs() {
  if (!promessaPdfjs) {
    const base = basePdfjs();
    promessaPdfjs = import(`${base}pdf.min.mjs`).then((mod) => {
      mod.GlobalWorkerOptions.workerSrc = `${base}pdf.worker.min.mjs`;
      return mod;
    });
  }
  return promessaPdfjs;
}

export async function abrirDocumento(blob) {
  const pdfjs = await carregarPdfjs();
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return pdfjs.getDocument({ data: bytes }).promise;
}

// Texto de um intervalo de páginas, para a IA gerar flashcards do PDF. PDF
// escaneado (só imagem) não tem camada de texto: as páginas voltam vazias e
// `comTexto` diz quantas tinham algo.
export async function extrairTextoPdf({ arquivoId, de = 1, ate, aoProgresso }) {
  const arquivo = await lerArquivo(arquivoId);
  if (!arquivo) throw new Error('o arquivo não está neste computador');
  const documento = await abrirDocumento(arquivo);
  try {
    const ultima = Math.max(1, Math.min(documento.numPages, ate || documento.numPages));
    const primeira = Math.max(1, Math.min(de || 1, ultima));
    const partes = [];
    let comTexto = 0;
    for (let n = primeira; n <= ultima; n++) {
      if (aoProgresso) aoProgresso(n - primeira + 1, ultima - primeira + 1);
      const conteudo = await (await documento.getPage(n)).getTextContent();
      const texto = textoDaPagina(conteudo.items);
      if (texto) { comTexto += 1; partes.push(texto); }
    }
    return { texto: partes.join('\n\n'), primeira, ultima, comTexto, total: documento.numPages };
  } finally {
    // no pdf.js 6 quem libera o worker é a tarefa de carregamento, não o documento
    documento.loadingTask.destroy().catch(() => {});
  }
}

// O texto de cada página de um arquivo escolhido na hora (provas anteriores:
// o PDF não fica guardado, só as questões tiradas dele).
export async function textoDasPaginas(blob, aoProgresso) {
  const documento = await abrirDocumento(blob);
  try {
    const paginas = [];
    for (let n = 1; n <= documento.numPages; n++) {
      if (aoProgresso) aoProgresso(n, documento.numPages);
      const conteudo = await (await documento.getPage(n)).getTextContent();
      paginas.push({ pagina: n, texto: textoDaPagina(conteudo.items) });
    }
    return paginas;
  } finally {
    documento.loadingTask.destroy().catch(() => {});
  }
}

const novaAnotacaoId =() => `an-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

// --- cartão no canvas --------------------------------------------------------

export function PdfCard({ note, isDragging, onDragStart, onDelete, onAbrir }) {
  return (
    <div
      style={{
        position: 'absolute', left: note.x, top: note.y, zIndex: note.z,
        width: 210, background: PAINEL, border: `1px solid ${fraco(0.14)}`,
        borderRadius: 12, padding: 14, cursor: isDragging ? 'grabbing' : 'grab',
        boxShadow: isDragging ? '0 16px 40px rgba(0,0,0,0.5)' : '0 4px 14px rgba(0,0,0,0.3)',
        fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
      }}
      onMouseDown={(e) => onDragStart(e, note)}
    >
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: 9 }}>
        <div style={{ color: '#d6828c', flexShrink: 0, marginTop: 1 }}><FileText size={17} /></div>
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ color: TEXTO, fontSize: 12.5, lineHeight: 1.35, wordBreak: 'break-word' }}>
            {note.nome}
          </div>
          <div style={{ color: fraco(0.35), fontSize: 11, marginTop: 3 }}>
            {note.paginas ? `${note.paginas} ${note.paginas === 1 ? 'página' : 'páginas'}` : 'PDF'}
            {note.tamanho ? ` · ${formatarTamanho(note.tamanho)}` : ''}
          </div>
        </div>
        <button
          onMouseDown={(e) => e.stopPropagation()}
          onClick={() => onDelete(note.id)}
          title="Remover do caderno"
          style={{ background: 'none', border: 'none', color: fraco(0.3), cursor: 'pointer', padding: 2, flexShrink: 0 }}
        >
          <X size={13} />
        </button>
      </div>

      {(note.anotacoes || []).length > 0 && (
        <div style={{ color: fraco(0.3), fontSize: 10.5, marginTop: 8 }}>
          {note.anotacoes.length} {note.anotacoes.length === 1 ? 'anotação' : 'anotações'}
        </div>
      )}

      <button
        onMouseDown={(e) => e.stopPropagation()}
        onClick={() => onAbrir(note.id)}
        style={{
          width: '100%', marginTop: 11, background: 'rgba(217,165,92,0.16)',
          border: '1px solid rgba(217,165,92,0.3)', borderRadius: 8,
          color: '#d9a55c', cursor: 'pointer', padding: '7px 0', fontSize: 12.5, fontWeight: 600,
        }}
      >
        Abrir
      </button>
    </div>
  );
}

// --- leitor ------------------------------------------------------------------

const FERRAMENTAS = [
  { chave: 'ler', rotulo: 'Ler', Icone: Search, dica: 'Só ler — clique numa anotação para apagá-la' },
  { chave: 'destaque', rotulo: 'Destacar', Icone: Highlighter, dica: 'Arraste sobre o trecho' },
  { chave: 'sublinhado', rotulo: 'Sublinhar', Icone: Minus, dica: 'Arraste sobre o trecho' },
  { chave: 'comentario', rotulo: 'Comentar', Icone: MessageSquare, dica: 'Clique onde quer comentar' },
  { chave: 'desenho', rotulo: 'Desenhar', Icone: Pen, dica: 'Desenhe segurando o botão' },
];

function botaoBarra(ativo) {
  return {
    display: 'flex', alignItems: 'center', gap: 5,
    background: ativo ? 'rgba(217,165,92,0.18)' : 'transparent',
    color: ativo ? '#d9a55c' : fraco(0.55),
    border: `1px solid ${ativo ? 'rgba(217,165,92,0.32)' : 'transparent'}`,
    borderRadius: 8, padding: '6px 10px', cursor: 'pointer', fontSize: 12.5,
  };
}

export function PdfViewer({ note, onFechar, onAnotacoes }) {
  const [doc, setDoc] = useState(null);
  const [erro, setErro] = useState(null);
  const [pagina, setPagina] = useState(note.pagina || 1);
  const [zoom, setZoom] = useState(null);   // null = ainda vai caber na largura
  const [ferramenta, setFerramenta] = useState('ler');
  const [cor, setCor] = useState(CORES_ANOTACAO[0].valor);
  const [tamanhoPagina, setTamanhoPagina] = useState({ largura: 0, altura: 0 });
  const [rascunho, setRascunho] = useState(null);      // arrasto ou traço em andamento
  const [selecionada, setSelecionada] = useState(null);
  const [comentarioAberto, setComentarioAberto] = useState(null);
  const [buscaAberta, setBuscaAberta] = useState(false);
  const [termo, setTermo] = useState('');
  const [achados, setAchados] = useState(null);
  const [buscando, setBuscando] = useState(false);
  const [blob, setBlob] = useState(null);

  const canvasRef = useRef(null);
  const camadaRef = useRef(null);
  const areaRef = useRef(null);
  const tarefaRef = useRef(null);
  const textoRef = useRef(null);   // cache do texto de todas as páginas

  const anotacoes = note.anotacoes || [];

  // carrega o arquivo e abre o documento
  useEffect(() => {
    let cancelado = false;
    (async () => {
      try {
        const arquivo = await lerArquivo(note.arquivoId);
        if (!arquivo) throw new Error('arquivo não está neste dispositivo');
        if (cancelado) return;
        setBlob(arquivo);
        const documento = await abrirDocumento(arquivo);
        if (!cancelado) setDoc(documento);
      } catch (err) {
        if (!cancelado) setErro(err && err.message ? err.message : 'não deu pra abrir');
      }
    })();
    return () => { cancelado = true; };
  }, [note.arquivoId]);

  // Zoom inicial: cabe na largura disponível. Abrir um PDF já com barra de
  // rolagem horizontal é o primeiro atrito que faz alguém fechar o leitor.
  useEffect(() => {
    if (!doc || zoom !== null) return undefined;
    let cancelado = false;
    (async () => {
      const p = await doc.getPage(1);
      if (cancelado) return;
      const larguraPagina = p.getViewport({ scale: 1 }).width;
      const disponivel = (areaRef.current ? areaRef.current.clientWidth : 800) - 44;
      setZoom(Math.min(2, Math.max(0.4, +(disponivel / larguraPagina).toFixed(2))));
    })();
    return () => { cancelado = true; };
  }, [doc, zoom]);

  // desenha a página
  useEffect(() => {
    if (!doc || zoom === null) return undefined;
    let cancelado = false;

    (async () => {
      const p = await doc.getPage(pagina);
      if (cancelado) return;
      const viewport = p.getViewport({ scale: zoom });
      const canvas = canvasRef.current;
      if (!canvas) return;

      canvas.width = viewport.width;
      canvas.height = viewport.height;
      setTamanhoPagina({ largura: viewport.width, altura: viewport.height });

      // cancela o desenho anterior; sem isso, trocar de página rápido deixa
      // duas renderizações brigando pelo mesmo canvas
      if (tarefaRef.current) tarefaRef.current.cancel();
      const tarefa = p.render({ canvasContext: canvas.getContext('2d'), viewport });
      tarefaRef.current = tarefa;
      try { await tarefa.promise; } catch (err) { /* cancelada */ }
    })();

    return () => { cancelado = true; };
  }, [doc, pagina, zoom]);

  const total = doc ? doc.numPages : (note.paginas || 1);

  const irPara = (n) => {
    setPagina(Math.min(total, Math.max(1, n)));
    setSelecionada(null);
    setComentarioAberto(null);
  };

  const adicionar = (nova) => onAnotacoes([...anotacoes, { ...nova, id: novaAnotacaoId(), pagina }]);
  const remover = (id) => {
    onAnotacoes(anotacoes.filter((a) => a.id !== id));
    setSelecionada(null);
    setComentarioAberto(null);
  };
  const atualizar = (id, campos) => onAnotacoes(anotacoes.map((a) => (a.id === id ? { ...a, ...campos } : a)));

  // --- interação na camada de anotação ---

  const posicaoLocal = (e) => {
    const r = camadaRef.current.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const aoPressionar = (e) => {
    if (ferramenta === 'ler') { setSelecionada(null); return; }
    e.preventDefault();
    const p = posicaoLocal(e);

    if (ferramenta === 'comentario') {
      const { largura, altura } = tamanhoPagina;
      adicionar({ tipo: 'comentario', cor, x: p.x / largura, y: p.y / altura, texto: '' });
      return;
    }
    setRascunho(ferramenta === 'desenho' ? { tipo: 'desenho', pontos: [p] } : { tipo: 'rect', de: p, ate: p });
  };

  const aoMover = (e) => {
    if (!rascunho) return;
    const p = posicaoLocal(e);
    setRascunho((r) => (r.tipo === 'desenho' ? { ...r, pontos: [...r.pontos, p] } : { ...r, ate: p }));
  };

  const aoSoltar = () => {
    if (!rascunho) return;
    const { largura, altura } = tamanhoPagina;

    if (rascunho.tipo === 'desenho') {
      if (rascunho.pontos.length > 2) {
        adicionar({ tipo: 'desenho', cor, traco: normalizarTraco(rascunho.pontos, largura, altura) });
      }
    } else {
      const rect = retanguloDeArrasto(rascunho.de, rascunho.ate, largura, altura);
      if (arrastoValido(rect)) {
        adicionar(ferramenta === 'sublinhado'
          ? { tipo: 'sublinhado', cor, rect: sublinhadoDe(rect) }
          : { tipo: 'destaque', cor, rect });
      }
    }
    setRascunho(null);
  };

  // --- busca ---

  const buscar = useCallback(async () => {
    if (!doc || !termo.trim()) { setAchados(null); return; }
    setBuscando(true);
    try {
      if (!textoRef.current) {
        const paginas = [];
        for (let n = 1; n <= doc.numPages; n++) {
          const p = await doc.getPage(n);
          const conteudo = await p.getTextContent();
          paginas.push({ pagina: n, texto: conteudo.items.map((i) => i.str).join(' ') });
        }
        textoRef.current = paginas;
      }
      setAchados(acharNasPaginas(textoRef.current, termo));
    } finally {
      setBuscando(false);
    }
  }, [doc, termo]);

  const [avisoExportar, setAvisoExportar] = useState(null);
  const [menuSalvar, setMenuSalvar] = useState(false);
  const [salvando, setSalvando] = useState(false);

  const avisar = (texto) => {
    setAvisoExportar(texto);
    setTimeout(() => setAvisoExportar(null), 7000);
  };

  // Com anotações: cada ponto (em fração da página) vira coordenada do PDF pelo
  // próprio pdf.js, que conhece giro e margem de corte de cada página; a
  // pdf-lib desenha. Sem anotações: o arquivo original, intacto.
  const salvar = async (comAnotacoes) => {
    setMenuSalvar(false);
    if (!blob || salvando) return;
    setSalvando(true);
    try {
      let bytes = new Uint8Array(await blob.arrayBuffer());
      let nome = note.nome || 'documento.pdf';

      if (comAnotacoes) {
        setAvisoExportar('Gravando as anotações no PDF...');
        const viewports = {};
        for (const pg of new Set(anotacoes.map((a) => a.pagina))) {
          if (pg >= 1 && pg <= doc.numPages) viewports[pg] = (await doc.getPage(pg)).getViewport({ scale: 1 });
        }
        const paraPdf = (pg, fx, fy) => {
          const vp = viewports[pg];
          return vp.convertToPdfPoint(fx * vp.width, fy * vp.height);
        };
        const ops = operacoesDeDesenho(anotacoes.filter((a) => viewports[a.pagina]), paraPdf);
        bytes = await gravarAnotacoes(bytes, ops, await carregarPdfLib());
        nome = nomeAnotado(nome);
      }

      if (estaNoAplicativo()) {
        // Dentro do app, o "baixar" do navegador é ignorado: os bytes vão crus
        // para o Rust e o Windows abre a janela "Salvar como".
        const { invoke } = await import('@tauri-apps/api/core');
        const salvo = await invoke('salvar_pdf', bytes, { headers: { 'x-nome': encodeURIComponent(nome) } });
        if (salvo) avisar(`Salvo em ${salvo}`); else setAvisoExportar(null);
      } else {
        const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
        const a = document.createElement('a');
        a.href = url; a.download = nome;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
        setAvisoExportar(null);
      }
    } catch (err) {
      avisar(`Não deu para salvar: ${typeof err === 'string' ? err : (err && err.message) || 'erro'}`);
    } finally {
      setSalvando(false);
    }
  };

  const aoClicarSalvar = () => (anotacoes.length > 0 ? setMenuSalvar((v) => !v) : salvar(false));

  const daPagina = useMemo(() => anotacoesDaPagina(anotacoes, pagina), [anotacoes, pagina]);
  const { largura, altura } = tamanhoPagina;
  const dica = FERRAMENTAS.find((f) => f.chave === ferramenta);

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 6000, background: '#0d0f14',
      display: 'flex', flexDirection: 'column',
      fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
    }}>
      {/* barra */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap',
        padding: '9px 12px', borderBottom: `1px solid ${fraco(0.1)}`, background: PAINEL,
      }}>
        <button onClick={onFechar} style={{ ...botaoBarra(false), color: TEXTO }}>
          <ChevronLeft size={15} /> Caderno
        </button>

        <div style={{ width: 1, height: 20, background: fraco(0.12), margin: '0 4px' }} />

        <button onClick={() => irPara(pagina - 1)} disabled={pagina <= 1} style={{ ...botaoBarra(false), opacity: pagina <= 1 ? 0.3 : 1 }}>
          <ChevronLeft size={15} />
        </button>
        <span style={{ color: fraco(0.6), fontSize: 12.5, minWidth: 62, textAlign: 'center' }}>
          {pagina} / {total}
        </span>
        <button onClick={() => irPara(pagina + 1)} disabled={pagina >= total} style={{ ...botaoBarra(false), opacity: pagina >= total ? 0.3 : 1 }}>
          <ChevronRight size={15} />
        </button>

        <button onClick={() => setZoom((z) => Math.max(0.4, +((z || 1) - 0.2).toFixed(2)))} style={botaoBarra(false)}>−</button>
        <span style={{ color: fraco(0.4), fontSize: 11.5, minWidth: 40, textAlign: 'center' }}>{zoom === null ? '—' : `${Math.round(zoom * 100)}%`}</span>
        <button onClick={() => setZoom((z) => Math.min(3, +((z || 1) + 0.2).toFixed(2)))} style={botaoBarra(false)}><Plus size={14} /></button>

        <div style={{ width: 1, height: 20, background: fraco(0.12), margin: '0 4px' }} />

        {FERRAMENTAS.map(({ chave, rotulo, Icone }) => (
          <button key={chave} onClick={() => { setFerramenta(chave); setSelecionada(null); }} style={botaoBarra(ferramenta === chave)} title={rotulo}>
            <Icone size={14} /><span>{rotulo}</span>
          </button>
        ))}

        {/* A paleta e a dica ficam SEMPRE na barra, mesmo desativadas. Se
            aparecessem só ao escolher a ferramenta, a barra cresceria e a
            página desceria junto — e o primeiro arraste cairia acima do
            trecho que o aluno mirou. */}
        <div style={{ display: 'flex', gap: 5, marginLeft: 2, opacity: ferramenta === 'ler' ? 0.25 : 1, pointerEvents: ferramenta === 'ler' ? 'none' : 'auto' }}>
            {CORES_ANOTACAO.map((c) => (
              <button
                key={c.valor}
                onClick={() => setCor(c.valor)}
                title={c.nome}
                style={{
                  width: 16, height: 16, borderRadius: '50%', cursor: 'pointer',
                  background: c.valor, border: `2px solid ${cor === c.valor ? TEXTO : 'transparent'}`,
                }}
              />
            ))}
        </div>

        <div style={{ flex: 1 }} />

        <button onClick={() => setBuscaAberta((v) => !v)} style={botaoBarra(buscaAberta)} title="Pesquisar no PDF">
          <Search size={14} />
        </button>
        <div style={{ position: 'relative' }}>
          <button onClick={aoClicarSalvar} style={botaoBarra(menuSalvar)} title="Salvar o PDF no computador">
            <Download size={14} />
          </button>
          {menuSalvar && (
            <div style={{
              position: 'absolute', top: 'calc(100% + 6px)', right: 0, zIndex: 20, width: 230,
              background: PAINEL, border: `1px solid ${fraco(0.16)}`, borderRadius: 10, padding: 5,
              boxShadow: '0 12px 30px rgba(0,0,0,0.5)',
            }}>
              {[
                [true, 'Com minhas anotações', `${anotacoes.length} ${anotacoes.length === 1 ? 'anotação gravada' : 'anotações gravadas'} no arquivo`],
                [false, 'Original', 'Sem nenhuma anotação'],
              ].map(([com, titulo, sub]) => (
                <button
                  key={titulo}
                  onClick={() => salvar(com)}
                  style={{ display: 'block', width: '100%', textAlign: 'left', background: 'none', border: 'none', borderRadius: 7, padding: '8px 10px', cursor: 'pointer' }}
                >
                  <div style={{ color: TEXTO, fontSize: 12.5 }}>{titulo}</div>
                  <div style={{ color: fraco(0.4), fontSize: 11, marginTop: 2 }}>{sub}</div>
                </button>
              ))}
            </div>
          )}
        </div>
        <button onClick={onFechar} style={botaoBarra(false)} title="Fechar"><X size={15} /></button>
      </div>

      <div style={{
        background: ferramenta === 'ler' ? 'transparent' : 'rgba(217,165,92,0.1)',
        color: ferramenta === 'ler' ? fraco(0.3) : '#d9a55c',
        fontSize: 11.5, padding: '5px 14px', minHeight: 22, boxSizing: 'border-box',
        borderBottom: `1px solid ${fraco(0.06)}`,
      }}>
        {avisoExportar || dica.dica}
      </div>

      <div style={{ flex: 1, display: 'flex', minHeight: 0 }}>
        {/* página */}
        <div ref={areaRef} style={{ flex: 1, overflow: 'auto', padding: 22, display: 'flex', justifyContent: 'center', alignItems: 'flex-start' }}>
          {erro ? (
            <div style={{ color: fraco(0.5), fontSize: 13.5, textAlign: 'center', maxWidth: 380, marginTop: 60, lineHeight: 1.6 }}>
              Não deu pra abrir este PDF ({erro}).
              {' '}Se você o adicionou em outro dispositivo, ele ainda não baixou aqui.
            </div>
          ) : (!doc || zoom === null) ? (
            <div style={{ color: fraco(0.35), fontSize: 13, marginTop: 60 }}>Abrindo o PDF...</div>
          ) : (
            <div style={{ position: 'relative', boxShadow: '0 8px 30px rgba(0,0,0,0.5)' }}>
              <canvas ref={canvasRef} style={{ display: 'block' }} />

              <div
                ref={camadaRef}
                onMouseDown={aoPressionar}
                onMouseMove={aoMover}
                onMouseUp={aoSoltar}
                onMouseLeave={aoSoltar}
                style={{
                  position: 'absolute', inset: 0,
                  cursor: ferramenta === 'ler' ? 'default' : 'crosshair',
                }}
              >
                <svg width={largura} height={altura} style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
                  {daPagina.filter((a) => a.tipo === 'destaque' || a.tipo === 'sublinhado').map((a) => {
                    const r = paraPixels(a.rect, largura, altura);
                    return (
                      <rect
                        key={a.id} x={r.x} y={r.y} width={r.w} height={r.h}
                        fill={a.cor} opacity={a.tipo === 'destaque' ? 0.32 : 0.85}
                        stroke={selecionada === a.id ? TEXTO : 'none'} strokeWidth="1.5"
                        style={{ pointerEvents: ferramenta === 'ler' ? 'auto' : 'none', cursor: 'pointer' }}
                        onClick={() => setSelecionada(a.id)}
                      />
                    );
                  })}
                  {daPagina.filter((a) => a.tipo === 'desenho').map((a) => (
                    <path
                      key={a.id} d={tracoParaPath(a.traco, largura, altura)}
                      fill="none" stroke={a.cor} strokeWidth={selecionada === a.id ? 4 : 2.5}
                      strokeLinecap="round" strokeLinejoin="round"
                      style={{ pointerEvents: ferramenta === 'ler' ? 'auto' : 'none', cursor: 'pointer' }}
                      onClick={() => setSelecionada(a.id)}
                    />
                  ))}

                  {/* prévia do que está sendo feito agora */}
                  {rascunho && rascunho.tipo === 'rect' && (() => {
                    const bruto = retanguloDeArrasto(rascunho.de, rascunho.ate, largura, altura);
                    const r = paraPixels(ferramenta === 'sublinhado' ? sublinhadoDe(bruto) : bruto, largura, altura);
                    return <rect x={r.x} y={r.y} width={r.w} height={r.h} fill={cor} opacity={0.28} />;
                  })()}
                  {rascunho && rascunho.tipo === 'desenho' && (
                    <path
                      d={rascunho.pontos.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x},${p.y}`).join(' ')}
                      fill="none" stroke={cor} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
                    />
                  )}
                </svg>

                {/* comentários */}
                {daPagina.filter((a) => a.tipo === 'comentario').map((a) => (
                  <button
                    key={a.id}
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={() => { setComentarioAberto(a.id); setSelecionada(a.id); }}
                    title={a.texto || 'comentário vazio'}
                    style={{
                      position: 'absolute', left: a.x * largura - 11, top: a.y * altura - 11,
                      width: 22, height: 22, borderRadius: '50%', cursor: 'pointer',
                      background: a.cor, border: `2px solid ${selecionada === a.id ? TEXTO : 'rgba(0,0,0,0.35)'}`,
                      color: '#1d2029', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 0,
                    }}
                  >
                    <MessageSquare size={11} />
                  </button>
                ))}
              </div>

              {/* editor do comentário */}
              {comentarioAberto && (() => {
                const a = anotacoes.find((x) => x.id === comentarioAberto);
                if (!a) return null;
                return (
                  <div style={{
                    position: 'absolute', left: Math.min(a.x * largura + 16, largura - 240), top: a.y * altura + 16,
                    width: 230, background: PAINEL, border: `1px solid ${fraco(0.16)}`, borderRadius: 10,
                    padding: 10, boxShadow: '0 12px 30px rgba(0,0,0,0.5)', zIndex: 10,
                  }}>
                    <textarea
                      autoFocus
                      value={a.texto}
                      onChange={(e) => atualizar(a.id, { texto: e.target.value })}
                      placeholder="Seu comentário"
                      rows={3}
                      style={{
                        width: '100%', boxSizing: 'border-box', resize: 'vertical',
                        background: 'rgba(232,227,216,0.06)', border: `1px solid ${fraco(0.14)}`,
                        borderRadius: 7, padding: '7px 9px', color: TEXTO, fontSize: 12.5,
                        outline: 'none', fontFamily: 'inherit', lineHeight: 1.45,
                      }}
                    />
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 7 }}>
                      <button onClick={() => remover(a.id)} style={{ background: 'none', border: 'none', color: '#d6828c', cursor: 'pointer', fontSize: 12, padding: '4px 6px', display: 'flex', alignItems: 'center', gap: 4 }}>
                        <Trash2 size={12} /> Excluir
                      </button>
                      <button onClick={() => setComentarioAberto(null)} style={{ background: 'rgba(217,165,92,0.18)', border: 'none', color: '#d9a55c', borderRadius: 7, cursor: 'pointer', fontSize: 12, padding: '4px 12px' }}>
                        Pronto
                      </button>
                    </div>
                  </div>
                );
              })()}

              {/* apagar anotação selecionada (não-comentário) */}
              {selecionada && !comentarioAberto && (() => {
                const a = anotacoes.find((x) => x.id === selecionada);
                if (!a || a.tipo === 'comentario') return null;
                const ancora = a.tipo === 'desenho'
                  ? { x: a.traco[0].x * largura, y: a.traco[0].y * altura }
                  : { x: a.rect.x * largura, y: a.rect.y * altura };
                return (
                  <button
                    onClick={() => remover(a.id)}
                    style={{
                      position: 'absolute', left: Math.min(ancora.x, largura - 90), top: Math.max(0, ancora.y - 32),
                      display: 'flex', alignItems: 'center', gap: 5, zIndex: 10,
                      background: PAINEL, border: `1px solid ${fraco(0.18)}`, borderRadius: 8,
                      color: '#d6828c', cursor: 'pointer', padding: '5px 10px', fontSize: 12,
                    }}
                  >
                    <Trash2 size={12} /> Excluir
                  </button>
                );
              })()}
            </div>
          )}
        </div>

        {/* busca */}
        {buscaAberta && (
          <div style={{ width: 260, flexShrink: 0, borderLeft: `1px solid ${fraco(0.1)}`, background: PAINEL, padding: 14, overflowY: 'auto' }}>
            <input
              autoFocus
              value={termo}
              onChange={(e) => setTermo(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') buscar(); }}
              placeholder="Pesquisar no PDF"
              style={{
                width: '100%', boxSizing: 'border-box',
                background: 'rgba(232,227,216,0.06)', border: `1px solid ${fraco(0.15)}`,
                borderRadius: 8, padding: '8px 10px', color: TEXTO, fontSize: 13, outline: 'none',
              }}
            />
            <button
              onClick={buscar}
              disabled={buscando}
              style={{ width: '100%', marginTop: 8, background: 'rgba(217,165,92,0.18)', border: 'none', borderRadius: 8, color: '#d9a55c', cursor: 'pointer', padding: '7px 0', fontSize: 12.5, fontWeight: 600 }}
            >
              {buscando ? 'Procurando...' : 'Pesquisar'}
            </button>

            {achados !== null && (
              <div style={{ marginTop: 14 }}>
                <div style={{ color: fraco(0.35), fontSize: 11.5, marginBottom: 8 }}>
                  {achados.length === 0 ? 'Nada encontrado' : `${achados.length} ${achados.length === 1 ? 'ocorrência' : 'ocorrências'}`}
                </div>
                {achados.map((r, i) => (
                  <button
                    key={i}
                    onClick={() => irPara(r.pagina)}
                    style={{
                      display: 'block', width: '100%', textAlign: 'left', marginBottom: 6,
                      background: 'rgba(232,227,216,0.03)', border: 'none', borderRadius: 8,
                      padding: '8px 10px', cursor: 'pointer',
                    }}
                  >
                    <div style={{ color: '#d9a55c', fontSize: 11, marginBottom: 3 }}>Página {r.pagina}</div>
                    <div style={{ color: fraco(0.6), fontSize: 11.5, lineHeight: 1.45 }}>{r.trecho}</div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
