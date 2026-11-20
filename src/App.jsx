import React, { useState, useRef, useCallback, useEffect, useLayoutEffect, useContext, useMemo } from 'react';
import { FileText, StickyNote, LayoutGrid, Highlighter, Slash, ArrowUpRight, Circle, X, Pin, Maximize, Bold, Italic, Minus, Search, RotateCw, Star, Layers, Brain, ArrowLeft, ChevronLeft, ChevronRight, Plus, Square, Triangle, Type, Trash2, Settings2, LogOut, Cloud, CloudOff, Check, History, Bug, Calendar, Sparkles, ExternalLink, FileUp, LinhaTempo, Prancheta } from './icons.js';
import { PlannerScreen, PLANNER_KEY } from './planner.jsx';
import { calcularAvisos, configDe } from './avisos.js';
import { enviarAvisos, configurarBandeja, avisosDisponiveis } from './avisos-app.js';
import { DashboardScreen } from './dashboard.jsx';
import { PdfCard, PdfViewer, abrirDocumento } from './pdf.jsx';
import { salvarArquivo, apagarArquivo, novoArquivoId, recusarPdf } from './arquivos.js';
import { podar, registrarTempoNoDia, registrarRevisaoNoDia, DIA_VAZIO } from './metricas.js';
import { hojeISO } from './planner-datas.js';
import { PainelIA } from './painel-ia.jsx';
import { Editavel } from './editavel.jsx';
import { PainelBusca } from './painel-busca.jsx';
import { ProvaScreen } from './prova-tela.jsx';
import { LinhaDoTempo, CSS_LINHA_DO_TEMPO } from './linha-do-tempo.jsx';
import { novaLinhaDoTempo, textoDaLinhaDoTempo } from './linha-do-tempo.js';
import { textoParaHtml, abrirLink, dominio } from './ia.js';
import { procurarAtualizacao, instalarEReiniciar } from './atualizacao.js';

const SUPABASE_URL = 'https://oefinyflomvlaeqxmqzt.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im9lZmlueWZsb212bGFlcXhtcXp0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODc2MTA5MDMsImV4cCI6MjEwMzE4NjkwM30.gRaV_PT419-Cf2uKrgvbpq1S5wdMuVtz_D1W42ge3O4';
const SESSION_KEY = 'auth-session';

async function supabaseAuthFetch(path, body) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: SUPABASE_ANON_KEY },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data.msg || data.error_description || data.message || data.error || 'Algo deu errado. Tenta de novo.';
    throw new Error(msg);
  }
  return data;
}

function toSession(data) {
  return {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at: data.expires_at || Math.floor(Date.now() / 1000) + (data.expires_in || 3600),
    userId: data.user && data.user.id,
    email: data.user && data.user.email,
  };
}

async function saveSession(session) {
  try { await window.storage.set(SESSION_KEY, JSON.stringify(session), false); } catch (err) { /* ignore */ }
}

async function loadSession() {
  try {
    const result = await window.storage.get(SESSION_KEY, false);
    if (result && result.value) return JSON.parse(result.value);
  } catch (err) { /* nada salvo ainda */ }
  return null;
}

async function clearSession() {
  try { await window.storage.delete(SESSION_KEY, false); } catch (err) { /* ignore */ }
}

async function refreshSession(refresh_token) {
  const data = await supabaseAuthFetch('/token?grant_type=refresh_token', { refresh_token });
  return toSession(data);
}

/* ---------------------------------------------------------------------------
   Sincronização e backup

   Regra de ouro: o aluno nunca espera a rede pra continuar escrevendo.
   Todo salvamento vai primeiro pro armazenamento local (instantâneo) e só
   depois sobe pro Supabase. Se a rede cair, o trabalho fica marcado como
   "dirty" e sobe sozinho quando a conexão voltar.
--------------------------------------------------------------------------- */

// Atalho de desenvolvimento: pula a tela de login pra não ter que autenticar a
// cada rebuild. Ligado só pelo `npm run dev` (o build normal deixa em false).
// Sem sessão real não há JWT, então neste modo não existe nuvem: tudo fica
// no localStorage deste navegador.
const DEV_NO_AUTH = typeof __DEV_NO_AUTH__ !== 'undefined' && __DEV_NO_AUTH__;
const DEV_USER_ID = 'dev-local';

// Injetada no build a partir do package.json. Aparece na tela inicial e vai
// junto de todo reporte de bug: sem saber a versão, um relato de problema é
// quase sempre impossível de reproduzir.
const VERSAO = typeof __VERSAO__ !== 'undefined' ? __VERSAO__ : 'dev';

const SUPABASE_REST = `${SUPABASE_URL}/rest/v1`;
const PUSH_DELAY = 1200;      // espera o aluno parar de digitar antes de subir
const RETRY_EVERY = 20000;    // varredura periódica atrás de coisa pendente

const INDEX_KEY = 'cadernos-index';
const notebookKey = (materiaId) => `notebook:${materiaId}`;

function createCloud(getToken) {
  async function req(path, { method = 'GET', body, headers } = {}) {
    const token = await getToken();
    const res = await fetch(`${SUPABASE_REST}${path}`, {
      method,
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      const err = new Error(`supabase ${res.status}: ${detail.slice(0, 200)}`);
      err.status = res.status;   // com status = o servidor respondeu; sem = a rede falhou
      throw err;
    }
    if (res.status === 204) return null;
    return res.json().catch(() => null);
  }

  const eq = (key) => `doc_key=eq.${encodeURIComponent(key)}`;

  return {
    async get(docKey) {
      const rows = await req(`/documents?${eq(docKey)}&select=data,version,updated_at`);
      return rows && rows[0] ? rows[0] : null;
    },
    async put(userId, docKey, data) {
      const rows = await req('/documents?on_conflict=user_id,doc_key', {
        method: 'POST',
        body: [{ user_id: userId, doc_key: docKey, data }],
        headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
      });
      return rows && rows[0] ? rows[0] : null;
    },
    async remove(docKey) {
      await req(`/documents?${eq(docKey)}`, { method: 'DELETE' });
    },
    async history(docKey) {
      const rows = await req(
        `/document_history?${eq(docKey)}&select=id,data,version,created_at&order=created_at.desc&limit=40`
      );
      return rows || [];
    },
    async everything() {
      return (await req('/documents?select=doc_key,data,version,updated_at')) || [];
    },
    async insert(table, row) {
      return req(`/${table}`, { method: 'POST', body: [row], headers: { Prefer: 'return=minimal' } });
    },
    // Storage não é PostgREST: o corpo é o arquivo cru, não JSON.
    async uploadFile(bucket, path, file) {
      const token = await getToken();
      const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${bucket}/${encodeURI(path)}`, {
        method: 'POST',
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${token}`,
          'Content-Type': file.type || 'application/octet-stream',
        },
        body: file,
      });
      if (!res.ok) {
        const detail = await res.text().catch(() => '');
        const err = new Error(`storage ${res.status}: ${detail.slice(0, 200)}`);
        err.status = res.status;
        throw err;
      }
      return path;
    },
  };
}

/* ---------------------------------------------------------------------------
   Reporte de bug
--------------------------------------------------------------------------- */

const BUG_BUCKET = 'bug-reports';
const MAX_ANEXO_BYTES = 25 * 1024 * 1024;   // igual ao limite do bucket
const MAX_ANEXOS = 3;
const TIPOS_ACEITOS = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'video/mp4', 'video/webm', 'video/quicktime'];

const novoId = () => (
  typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`
);

export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// Diz por que um arquivo não serve, ou null se ele serve. Mensagem em português
// porque vai direto pra tela do aluno.
export function recusarAnexo(file) {
  if (!TIPOS_ACEITOS.includes(file.type)) {
    return `"${file.name}": só aceitamos imagem (PNG, JPG, WEBP, GIF) ou vídeo (MP4, WEBM, MOV).`;
  }
  if (file.size > MAX_ANEXO_BYTES) {
    return `"${file.name}" tem ${formatBytes(file.size)}. O limite é ${formatBytes(MAX_ANEXO_BYTES)} por arquivo.`;
  }
  return null;
}

// Contexto do navegador. Sem isso todo reporte vira "não funciona aqui" e não
// dá pra reproduzir nada.
function coletarDiagnostico() {
  try {
    return {
      versao: VERSAO,
      navegador: navigator.userAgent,
      idioma: navigator.language,
      tela: `${window.screen.width}x${window.screen.height}`,
      janela: `${window.innerWidth}x${window.innerHeight}`,
      quando: new Date().toISOString(),
    };
  } catch (err) {
    return {};
  }
}

function createBugReporter({ userId, cloud }) {
  return {
    async submit({ description, files, onStep }) {
      const reportId = novoId();
      const attachments = [];

      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        onStep(`Enviando anexo ${i + 1} de ${files.length}...`);
        const nomeSeguro = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80);
        const path = `${userId}/${reportId}/${i}-${nomeSeguro}`;
        await cloud.uploadFile(BUG_BUCKET, path, file);
        attachments.push({ path, name: file.name, type: file.type, size: file.size });
      }

      onStep('Enviando o reporte...');
      await cloud.insert('bug_reports', {
        id: reportId,
        user_id: userId,
        description,
        attachments,
        diagnostics: coletarDiagnostico(),
      });
      return reportId;
    },
  };
}

// No modo dev não há sessão, então não há upload. Em vez de desabilitar a tela
// (o que impediria de trabalhar nela), o envio roda de mentira: valida tudo,
// mostra os mesmos passos e avisa no fim que nada saiu daqui.
function createDryRunReporter() {
  const pausa = () => new Promise((r) => setTimeout(r, 350));
  return {
    dryRun: true,
    async submit({ description, files, onStep }) {
      for (let i = 0; i < files.length; i++) {
        onStep(`Enviando anexo ${i + 1} de ${files.length}...`);
        await pausa();
      }
      onStep('Enviando o reporte...');
      await pausa();
      console.info('[modo dev] reporte NÃO enviado:', { description, anexos: files.map((f) => f.name) });
      return 'dry-run';
    },
  };
}

/* ---------------------------------------------------------------------------
   Instrumentação

   O cronômetro é a peça delicada: contar tempo demais é pior que contar de
   menos, porque um número inflado faz o aluno confiar num progresso que não
   existe. Só conta quando a aba está visível E houve alguma interação nos
   últimos minutos — aba aberta durante o almoço não vira tempo de estudo.
--------------------------------------------------------------------------- */

const TICK_MS = 15000;      // granularidade do cronômetro
const OCIOSO_MS = 180000;   // 3 min sem tocar em nada = parou de estudar

const METRICAS_KEY = 'metricas';

function useCronometro(ativa, aoContar) {
  const ultimaAtividade = useRef(Date.now());

  useEffect(() => {
    if (!ativa) return undefined;

    const marcar = () => { ultimaAtividade.current = Date.now(); };
    const eventos = ['mousemove', 'mousedown', 'keydown', 'wheel', 'touchstart'];
    eventos.forEach((e) => window.addEventListener(e, marcar, { passive: true }));
    marcar();

    const id = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - ultimaAtividade.current > OCIOSO_MS) return;
      aoContar(TICK_MS / 1000);
    }, TICK_MS);

    return () => {
      clearInterval(id);
      eventos.forEach((e) => window.removeEventListener(e, marcar));
    };
  }, [ativa, aoContar]);
}

function useMetricas(store) {
  const [metricas, setMetricas] = useState({ dias: {} });
  const [carregado, setCarregado] = useState(false);

  useEffect(() => {
    let cancelado = false;
    (async () => {
      try {
        const salvo = await store.load(METRICAS_KEY);
        if (!cancelado && salvo && salvo.dias) setMetricas(podar(salvo, hojeISO()));
      } catch (err) {
        /* ainda não mediu nada */
      } finally {
        if (!cancelado) setCarregado(true);
      }
    })();
    return () => { cancelado = true; };
  }, [store]);

  useEffect(() => {
    if (!carregado) return undefined;
    const t = setTimeout(() => { store.save(METRICAS_KEY, metricas); }, 5000);
    return () => clearTimeout(t);
  }, [metricas, carregado, store]);

  // Um único dono das métricas, no topo. Se cada matéria aberta escrevesse o
  // documento por conta própria, uma sobrescreveria a outra.
  const registrarNoDia = useCallback((transforma) => {
    setMetricas((prev) => {
      const hoje = hojeISO();
      const dia = prev.dias[hoje] || DIA_VAZIO;
      return { ...prev, dias: { ...prev.dias, [hoje]: transforma(dia) } };
    });
  }, []);

  const registrarTempo = useCallback((materiaId, segundos) => {
    registrarNoDia((dia) => registrarTempoNoDia(dia, materiaId, segundos));
  }, [registrarNoDia]);

  const registrarRevisao = useCallback((acertou) => {
    registrarNoDia((dia) => registrarRevisaoNoDia(dia, acertou));
  }, [registrarNoDia]);

  return { metricas, registrarTempo, registrarRevisao };
}

const BugReportContext = React.createContext(null);
const useBugReporter = () => useContext(BugReportContext);

// Nuvem de mentira pro modo dev: aceita tudo e não guarda nada. Assim o
// createStore funciona igual, só que o localStorage vira o fim da linha.
function createLocalOnlyCloud() {
  return {
    async get() { return null; },
    async put(userId, docKey, data) { return { data, version: 0 }; },
    async remove() {},
    async history() { return []; },
    async everything() { return []; },
  };
}

// Envelope local: { data, version, dirty, stamp }. `version` é a do servidor,
// `stamp` identifica esta gravação (pra saber se alguém escreveu por cima
// enquanto o upload estava em voo).
function normalizeEnvelope(parsed) {
  if (parsed && typeof parsed === 'object' && 'data' in parsed && 'stamp' in parsed) return parsed;
  // formato antigo (pré-nuvem): trata como pendente pra migrar sozinho
  return { data: parsed, version: 0, dirty: true, stamp: 0 };
}

function createStore({ userId, cloud, onStatus }) {
  const prefix = `${userId}:`;
  const timers = new Map();
  let stampCounter = 0;

  const nextStamp = () => `${Date.now()}-${++stampCounter}`;

  async function readLocal(docKey) {
    try {
      const result = await window.storage.get(prefix + docKey, false);
      if (result && result.value) return normalizeEnvelope(JSON.parse(result.value));
    } catch (err) { /* nada salvo ainda */ }
    return null;
  }

  async function writeLocal(docKey, env) {
    try {
      await window.storage.set(prefix + docKey, JSON.stringify(env), false);
    } catch (err) {
      // cota estourada ou storage indisponível — a nuvem ainda é a rede de segurança
      onStatus('error');
    }
  }

  async function push(docKey) {
    const env = await readLocal(docKey);
    if (!env || !env.dirty) return;
    onStatus('saving');
    try {
      const row = await cloud.put(userId, docKey, env.data);
      const current = await readLocal(docKey);
      // só limpa o "dirty" se ninguém escreveu por cima enquanto subíamos
      if (current && current.stamp === env.stamp) {
        await writeLocal(docKey, { ...current, dirty: false, version: row ? row.version : current.version });
        onStatus('synced');
      } else {
        schedulePush(docKey, PUSH_DELAY);
      }
    } catch (err) {
      // Sem `status`, o fetch nem chegou ao servidor: é rede, não é falha nossa.
      // Não vale assustar o aluno com erro vermelho — o trabalho está salvo aqui
      // e sobe sozinho. (navigator.onLine não serve: dá true em wi-fi sem internet.)
      onStatus(err && err.status ? 'error' : 'offline');
    }
  }

  function schedulePush(docKey, delay) {
    clearTimeout(timers.get(docKey));
    timers.set(docKey, setTimeout(() => { timers.delete(docKey); push(docKey); }, delay));
  }

  async function load(docKey) {
    const local = await readLocal(docKey);

    let remote = null;
    let failure = null;
    try { remote = await cloud.get(docKey); } catch (err) { failure = err; }

    if (failure) {
      onStatus(failure.status ? 'error' : 'offline');
      return local ? local.data : null;
    }
    if (local && local.dirty) {
      // há trabalho local que ainda não subiu: ele vence e vai pra fila
      schedulePush(docKey, 0);
      return local.data;
    }
    if (remote) {
      await writeLocal(docKey, { data: remote.data, version: remote.version, dirty: false, stamp: nextStamp() });
      onStatus('synced');
      return remote.data;
    }
    if (local) {
      await writeLocal(docKey, { ...local, dirty: true });
      schedulePush(docKey, 0);
      return local.data;
    }
    onStatus('synced');
    return null;
  }

  async function save(docKey, data) {
    const prev = await readLocal(docKey);
    await writeLocal(docKey, {
      data,
      version: prev ? prev.version : 0,
      dirty: true,
      stamp: nextStamp(),
    });
    onStatus('saving');
    schedulePush(docKey, PUSH_DELAY);
  }

  async function remove(docKey) {
    clearTimeout(timers.get(docKey));
    timers.delete(docKey);
    try { await window.storage.delete(prefix + docKey, false); } catch (err) { /* já não existia */ }
    try { await cloud.remove(docKey); } catch (err) { /* fica órfão na nuvem; inofensivo */ }
  }

  // Varredura: pega tudo que ficou pendente (rede caiu, aba fechou no meio).
  async function flushPending() {
    let keys = [];
    try {
      const result = await window.storage.list(prefix, false);
      keys = (result && result.keys) || [];
    } catch (err) { return; }

    let anyDirty = false;
    for (const fullKey of keys) {
      const docKey = fullKey.slice(prefix.length);
      if (docKey === SESSION_KEY) continue;
      const env = await readLocal(docKey);
      if (env && env.dirty) { anyDirty = true; await push(docKey); }
    }
    if (!anyDirty) onStatus('synced');
  }

  return { load, save, remove, flushPending, history: cloud.history, everything: cloud.everything };
}

const SyncContext = React.createContext(null);
const useStore = () => useContext(SyncContext);

const STICKY_COLORS = [
  { bg: '#4a3b2a', accent: '#d9a55c' },
  { bg: '#2f3d33', accent: '#8ebf7a' },
  { bg: '#3d2f3a', accent: '#d6828c' },
  { bg: '#2a3540', accent: '#7aa2bf' },
];

const HIGHLIGHT_COLORS = [
  { name: 'âmbar', value: 'rgba(217, 165, 92, 0.4)' },
  { name: 'verde', value: 'rgba(142, 191, 122, 0.38)' },
  { name: 'rosa', value: 'rgba(214, 130, 140, 0.38)' },
  { name: 'azul', value: 'rgba(122, 162, 191, 0.38)' },
];

const SHAPE_COLORS = ['#d9a55c', '#8ebf7a', '#d6828c', '#7aa2bf', '#ece7db'];
const TEXT_COLORS = ['#ece7db', '#d9a55c', '#8ebf7a', '#d6828c', '#7aa2bf'];

const GRID_MINOR = 24;
const GRID_MAJOR = 120;
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 3;

let uid = 1;
const nextId = () => uid++;
const bumpUid = (rawId) => {
  const n = typeof rawId === 'number' ? rawId : parseInt(String(rawId).replace(/[^0-9]/g, ''), 10);
  if (!isNaN(n) && n >= uid) uid = n + 1;
};
const clamp = (val, min, max) => Math.min(max, Math.max(min, val));

const DAY_MS = 24 * 60 * 60 * 1000;

function scheduleReview(srs, rating) {
  let { interval = 0, ease = 2.5, reps = 0 } = srs || {};
  if (rating === 'again') {
    reps = 0;
    interval = 0.02;
    ease = Math.max(1.3, ease - 0.2);
  } else {
    reps += 1;
    if (rating === 'hard') ease = Math.max(1.3, ease - 0.15);
    if (rating === 'easy') ease += 0.15;
    if (reps === 1) interval = 1;
    else if (reps === 2) interval = 3;
    else interval = Math.round(interval * ease * (rating === 'hard' ? 0.8 : 1));
    interval = Math.max(1, interval);
  }
  return { interval, ease, reps, nextReview: Date.now() + interval * DAY_MS };
}

const dotStyle = { width: 4, height: 4, borderRadius: '50%', background: 'rgba(232,227,216,0.25)', display: 'inline-block' };

function LoadingScreen() {
  return (
    <div style={{
      width: '100%', height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
      backgroundColor: '#101218', color: 'rgba(232,227,216,0.4)',
      fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif", fontSize: 13,
    }}>
      Carregando...
    </div>
  );
}

const SYNC_LABELS = {
  synced:  { text: 'Salvo na nuvem',      color: 'rgba(142,191,122,0.9)',  Icon: Check },
  saving:  { text: 'Salvando...',          color: 'rgba(232,227,216,0.5)',  Icon: Cloud },
  offline: { text: 'Offline — salvo aqui', color: 'rgba(217,165,92,0.95)',  Icon: CloudOff },
  error:   { text: 'Falha ao sincronizar', color: 'rgba(214,130,140,0.95)', Icon: CloudOff },
};

// Aviso de nova versão. Aparece discreto e sai do caminho: quem está no meio
// de uma anotação não pode ser interrompido por causa de uma atualização.
function AvisoAtualizacao({ atualizacao, onDispensar }) {
  const [progresso, setProgresso] = useState(null);
  const [erro, setErro] = useState(false);
  const instalando = progresso !== null;

  const atualizar = async () => {
    setErro(false);
    setProgresso(0);
    try {
      await instalarEReiniciar(atualizacao, setProgresso);
    } catch (err) {
      setProgresso(null);
      setErro(true);
    }
  };

  return (
    <div style={{
      position: 'fixed', bottom: 20, left: '50%', transform: 'translateX(-50%)', zIndex: 5500,
      display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', justifyContent: 'center',
      maxWidth: 'calc(100vw - 40px)',
      background: 'rgba(29,32,41,0.96)', backdropFilter: 'blur(10px)',
      border: '1px solid rgba(217,165,92,0.32)', borderRadius: 12,
      padding: '11px 15px', boxShadow: '0 12px 34px rgba(0,0,0,0.5)',
      fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
    }}>
      <span style={{ color: '#ece7db', fontSize: 12.5 }}>
        {erro
          ? 'Não deu pra atualizar agora. Tente mais tarde.'
          : instalando
            ? (progresso === null ? 'Baixando...' : `Baixando... ${progresso}%`)
            : <>Versão <strong style={{ color: '#d9a55c' }}>{atualizacao.version}</strong> disponível</>}
      </span>

      {!instalando && (
        <>
          <button
            onClick={atualizar}
            style={{
              background: 'rgba(217,165,92,0.2)', border: '1px solid rgba(217,165,92,0.4)',
              color: '#d9a55c', borderRadius: 8, cursor: 'pointer',
              padding: '6px 14px', fontSize: 12.5, fontWeight: 600, whiteSpace: 'nowrap',
            }}
          >
            Atualizar e reiniciar
          </button>
          <button
            onClick={onDispensar}
            style={{ background: 'none', border: 'none', color: 'rgba(232,227,216,0.45)', cursor: 'pointer', fontSize: 12.5, padding: '6px 4px' }}
          >
            Depois
          </button>
        </>
      )}
    </div>
  );
}

// Faixa fixa no topo. Existe pra que ninguém confunda o build de dev (sem
// login, sem nuvem) com o app real.
function DevBanner() {
  return (
    <div style={{
      position: 'fixed', top: 0, left: 0, right: 0, zIndex: 5000,
      background: 'rgba(217,165,92,0.16)', borderBottom: '1px solid rgba(217,165,92,0.4)',
      color: '#d9a55c', fontSize: 11.5, textAlign: 'center', padding: '3px 8px',
      fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
      pointerEvents: 'none', letterSpacing: 0.2,
    }}>
      modo dev — login desativado, nada é salvo na nuvem
    </div>
  );
}

function SyncStatus({ status, devMode, onRetry }) {
  const info = devMode
    ? { text: 'Modo dev — só neste navegador', color: 'rgba(217,165,92,0.95)', Icon: CloudOff }
    : (SYNC_LABELS[status] || SYNC_LABELS.synced);
  const { Icon } = info;
  const clickable = !devMode && (status === 'offline' || status === 'error');
  return (
    <button
      onClick={clickable ? onRetry : undefined}
      title={devMode ? 'Build de dev: sem login e sem nuvem' : (clickable ? 'Tentar sincronizar agora' : 'Seu trabalho está na nuvem')}
      style={{
        position: 'fixed', bottom: 16, right: 16, zIndex: 3000,
        display: 'flex', alignItems: 'center', gap: 7,
        background: 'rgba(29,32,41,0.9)', backdropFilter: 'blur(10px)',
        border: '1px solid rgba(232,227,216,0.12)', borderRadius: 10,
        padding: '7px 12px', color: info.color, fontSize: 12,
        fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
        cursor: clickable ? 'pointer' : 'default',
      }}
    >
      <Icon size={14} />
      <span>{info.text}</span>
    </button>
  );
}

function formatSnapshotDate(iso) {
  const d = new Date(iso);
  const hoje = new Date();
  const mesmoDia = d.toDateString() === hoje.toDateString();
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  if (mesmoDia) return `Hoje, ${hora}`;
  return `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })}, ${hora}`;
}

function describeSnapshot(data) {
  const notas = Array.isArray(data?.notes) ? data.notes.length : 0;
  const formas = Array.isArray(data?.shapes) ? data.shapes.length : 0;
  const partes = [];
  if (notas) partes.push(`${notas} ${notas === 1 ? 'bloco' : 'blocos'}`);
  if (formas) partes.push(`${formas} ${formas === 1 ? 'forma' : 'formas'}`);
  return partes.length ? partes.join(' · ') : 'vazio';
}

// Painel de histórico: cada snapshot é o estado da matéria ANTES de um
// salvamento. É a saída de emergência pra quem apagou algo sem querer.
function HistoryPanel({ docKey, onClose, onRestore }) {
  const store = useStore();
  const [snapshots, setSnapshots] = useState(null);
  const [failed, setFailed] = useState(false);
  const [restoringId, setRestoringId] = useState(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const rows = await store.history(docKey);
        if (!cancelled) setSnapshots(rows);
      } catch (err) {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => { cancelled = true; };
  }, [store, docKey]);

  const restore = async (snap) => {
    setRestoringId(snap.id);
    await onRestore(snap.data);
    onClose();
  };

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed', inset: 0, zIndex: 4000, background: 'rgba(16,18,24,0.72)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 420, maxWidth: '90vw', maxHeight: '76vh', display: 'flex', flexDirection: 'column',
          background: '#1d2029', border: '1px solid rgba(232,227,216,0.12)',
          borderRadius: 14, boxShadow: '0 20px 60px rgba(0,0,0,0.5)', overflow: 'hidden',
        }}
      >
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '14px 16px', borderBottom: '1px solid rgba(232,227,216,0.1)',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#ece7db', fontSize: 14 }}>
            <History size={15} /> Histórico desta matéria
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'rgba(232,227,216,0.5)', cursor: 'pointer', padding: 4 }}>
            <X size={15} />
          </button>
        </div>

        <div style={{ overflowY: 'auto', padding: 8 }}>
          {failed && (
            <p style={{ color: 'rgba(214,130,140,0.9)', fontSize: 13, padding: 16, margin: 0 }}>
              Não deu pra buscar o histórico agora. Verifique a conexão e tente de novo.
            </p>
          )}
          {!failed && snapshots === null && (
            <p style={{ color: 'rgba(232,227,216,0.4)', fontSize: 13, padding: 16, margin: 0 }}>Carregando...</p>
          )}
          {!failed && snapshots && snapshots.length === 0 && (
            <p style={{ color: 'rgba(232,227,216,0.4)', fontSize: 13, padding: 16, margin: 0, lineHeight: 1.5 }}>
              Ainda não há versões anteriores. Assim que você editar e salvar,
              as versões antigas ficam guardadas aqui.
            </p>
          )}
          {!failed && snapshots && snapshots.map((snap) => (
            <div
              key={snap.id}
              style={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                gap: 12, padding: '10px 12px', borderRadius: 9,
                background: 'rgba(232,227,216,0.03)', marginBottom: 6,
              }}
            >
              <div>
                <div style={{ color: '#ece7db', fontSize: 13 }}>{formatSnapshotDate(snap.created_at)}</div>
                <div style={{ color: 'rgba(232,227,216,0.4)', fontSize: 11.5, marginTop: 2 }}>
                  {describeSnapshot(snap.data)}
                </div>
              </div>
              <button
                onClick={() => restore(snap)}
                disabled={restoringId !== null}
                style={{
                  background: 'rgba(217,165,92,0.14)', border: '1px solid rgba(217,165,92,0.35)',
                  color: '#d9a55c', borderRadius: 8, padding: '6px 12px', fontSize: 12,
                  cursor: restoringId !== null ? 'default' : 'pointer', whiteSpace: 'nowrap',
                }}
              >
                {restoringId === snap.id ? 'Restaurando...' : 'Restaurar'}
              </button>
            </div>
          ))}
        </div>

        <div style={{
          padding: '10px 16px', borderTop: '1px solid rgba(232,227,216,0.1)',
          color: 'rgba(232,227,216,0.35)', fontSize: 11.5, lineHeight: 1.5,
        }}>
          Restaurar não apaga nada: a versão atual também vira um ponto no histórico.
        </div>
      </div>
    </div>
  );
}

function BugReportModal({ onClose }) {
  const reporter = useBugReporter();
  const [description, setDescription] = useState('');
  const [files, setFiles] = useState([]);
  const [aviso, setAviso] = useState(null);
  const [passo, setPasso] = useState(null);     // texto enquanto envia
  const [erro, setErro] = useState(null);
  const [enviado, setEnviado] = useState(false);
  const inputRef = useRef(null);

  const enviando = passo !== null;
  const dryRun = !!(reporter && reporter.dryRun);

  const adicionarArquivos = (lista) => {
    setAviso(null);
    const novos = [];
    for (const file of lista) {
      if (files.length + novos.length >= MAX_ANEXOS) {
        setAviso(`Máximo de ${MAX_ANEXOS} anexos por reporte.`);
        break;
      }
      const recusa = recusarAnexo(file);
      if (recusa) { setAviso(recusa); continue; }
      novos.push(file);
    }
    if (novos.length) setFiles((prev) => [...prev, ...novos]);
  };

  const enviar = async () => {
    const texto = description.trim();
    if (!texto) { setAviso('Descreva o que aconteceu antes de enviar.'); return; }
    if (!reporter) { setErro('Entre na sua conta para enviar um reporte.'); return; }
    setErro(null);
    setAviso(null);
    try {
      await reporter.submit({ description: texto, files, onStep: setPasso });
      setEnviado(true);
    } catch (err) {
      setPasso(null);
      setErro(
        err && err.status
          ? 'O servidor recusou o envio. Se persistir, me avise por outro canal.'
          : 'Não deu pra enviar agora — parece problema de conexão. Tente de novo em instantes.'
      );
    }
  };

  const campo = {
    width: '100%', boxSizing: 'border-box',
    background: 'rgba(232,227,216,0.06)', border: '1px solid rgba(232,227,216,0.15)',
    borderRadius: 9, padding: '10px 12px', color: '#ece7db', fontSize: 13.5, outline: 'none',
    fontFamily: 'inherit',
  };

  return (
    <div
      onMouseDown={(e) => e.stopPropagation()}
      onClick={enviando ? undefined : onClose}
      style={{
        position: 'fixed', inset: 0, zIndex: 4000, background: 'rgba(10,11,15,0.85)',
        backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 440, maxWidth: '92vw', maxHeight: '86vh', overflowY: 'auto',
          background: '#1d2029', border: '1px solid rgba(232,227,216,0.12)',
          borderRadius: 16, padding: 26, boxShadow: '0 24px 60px rgba(0,0,0,0.5)',
        }}
      >
        {enviado ? (
          <div style={{ textAlign: 'center', padding: '12px 0' }}>
            <div style={{ color: dryRun ? '#d9a55c' : '#8ebf7a', marginBottom: 10 }}>
              {dryRun ? <Bug size={26} /> : <Check size={26} />}
            </div>
            <div style={{ color: '#ece7db', fontSize: 16, marginBottom: 8, fontFamily: 'Georgia, serif' }}>
              {dryRun ? 'Simulado — nada foi enviado' : 'Reporte enviado'}
            </div>
            <p style={{ color: 'rgba(232,227,216,0.5)', fontSize: 13, lineHeight: 1.6, margin: '0 0 20px' }}>
              {dryRun
                ? <>Este build está sem login, então o reporte não saiu daqui. Os detalhes foram para o console. Rode <code style={{ color: '#d9a55c' }}>npm start</code> para enviar de verdade.</>
                : 'Obrigado. Isso ajuda mais do que parece — sem o relato de quem usou, a maioria dos bugs nunca aparece.'}
            </p>
            <button onClick={onClose} style={{ background: 'rgba(217,165,92,0.18)', color: '#d9a55c', border: 'none', borderRadius: 8, cursor: 'pointer', padding: '9px 20px', fontSize: 13, fontWeight: 600 }}>
              Fechar
            </button>
          </div>
        ) : (
          <>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
              <div style={{ color: '#ece7db', fontSize: 17, fontFamily: 'Georgia, serif' }}>Reportar um problema</div>
              {!enviando && (
                <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'rgba(232,227,216,0.45)', cursor: 'pointer', padding: 4 }}>
                  <X size={16} />
                </button>
              )}
            </div>
            <p style={{ color: 'rgba(232,227,216,0.45)', fontSize: 12.5, lineHeight: 1.6, margin: '0 0 18px' }}>
              Conte o que você esperava que acontecesse e o que aconteceu.
              Se der, diga em que tela estava.
            </p>

            <textarea
              autoFocus
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              disabled={enviando}
              rows={5}
              placeholder="Ex: cliquei em Revisar na matéria de Biologia e a tela ficou preta."
              style={{ ...campo, resize: 'vertical', minHeight: 96, marginBottom: 14, lineHeight: 1.5 }}
            />

            <input
              ref={inputRef}
              type="file"
              accept={TIPOS_ACEITOS.join(',')}
              multiple
              onChange={(e) => { adicionarArquivos(Array.from(e.target.files || [])); e.target.value = ''; }}
              style={{ display: 'none' }}
            />
            <button
              onClick={() => inputRef.current && inputRef.current.click()}
              disabled={enviando || files.length >= MAX_ANEXOS}
              style={{
                width: '100%', boxSizing: 'border-box',
                background: 'rgba(232,227,216,0.05)', border: '1px dashed rgba(232,227,216,0.22)',
                borderRadius: 9, padding: '11px 12px', color: 'rgba(232,227,216,0.6)',
                fontSize: 12.5, cursor: (enviando || files.length >= MAX_ANEXOS) ? 'default' : 'pointer',
                marginBottom: files.length ? 10 : 14,
              }}
            >
              {files.length >= MAX_ANEXOS
                ? `Máximo de ${MAX_ANEXOS} anexos`
                : 'Anexar print ou vídeo (opcional)'}
            </button>

            {files.map((f, i) => (
              <div key={`${f.name}-${i}`} style={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10,
                background: 'rgba(232,227,216,0.04)', borderRadius: 8, padding: '8px 11px', marginBottom: 6,
              }}>
                <div style={{ overflow: 'hidden' }}>
                  <div style={{ color: '#ece7db', fontSize: 12.5, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{f.name}</div>
                  <div style={{ color: 'rgba(232,227,216,0.35)', fontSize: 11 }}>{formatBytes(f.size)}</div>
                </div>
                {!enviando && (
                  <button
                    onClick={() => setFiles((prev) => prev.filter((_, j) => j !== i))}
                    title="Remover anexo"
                    style={{ background: 'none', border: 'none', color: 'rgba(232,227,216,0.4)', cursor: 'pointer', padding: 3, flexShrink: 0 }}
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
            ))}

            {aviso && (
              <p style={{ color: '#d9a55c', fontSize: 12, lineHeight: 1.5, margin: '10px 0 0' }}>{aviso}</p>
            )}
            {erro && (
              <p style={{ color: '#d6828c', fontSize: 12, lineHeight: 1.5, margin: '10px 0 0' }}>{erro}</p>
            )}

            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', alignItems: 'center', marginTop: 18 }}>
              {enviando && <span style={{ color: 'rgba(232,227,216,0.45)', fontSize: 12, marginRight: 'auto' }}>{passo}</span>}
              {!enviando && (
                <button onClick={onClose} style={{ background: 'transparent', border: 'none', color: 'rgba(232,227,216,0.5)', cursor: 'pointer', padding: '9px 14px', fontSize: 13 }}>
                  Cancelar
                </button>
              )}
              <button
                onClick={enviar}
                disabled={enviando}
                style={{
                  background: 'rgba(217,165,92,0.18)', color: '#d9a55c', border: 'none', borderRadius: 8,
                  cursor: enviando ? 'default' : 'pointer', padding: '9px 18px', fontSize: 13, fontWeight: 600,
                  opacity: enviando ? 0.6 : 1,
                }}
              >
                {enviando ? 'Enviando...' : 'Enviar'}
              </button>
            </div>

            <p style={{ color: 'rgba(232,227,216,0.28)', fontSize: 11, lineHeight: 1.5, margin: '16px 0 0' }}>
              Junto vai o seu navegador e o tamanho da tela, pra ajudar a reproduzir o problema.
              Suas anotações não são enviadas.
            </p>
          </>
        )}
      </div>
    </div>
  );
}

function AuthInput({ label, type, value, onChange, autoFocus, maxLength, center, errorState, onEnter }) {
  return (
    <div style={{ marginBottom: 14 }}>
      <label style={{ display: 'block', fontSize: 11.5, color: 'rgba(232,227,216,0.5)', marginBottom: 5 }}>{label}</label>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && onEnter) onEnter(); }}
        autoFocus={autoFocus}
        maxLength={maxLength}
        style={{
          width: '100%', background: 'rgba(232,227,216,0.06)',
          border: `1px solid ${errorState ? 'rgba(214,130,140,0.5)' : 'rgba(232,227,216,0.15)'}`,
          borderRadius: 9, padding: '10px 12px', color: '#ece7db', fontSize: 14, outline: 'none',
          boxSizing: 'border-box', textAlign: center ? 'center' : 'left',
          letterSpacing: center ? 4 : 'normal', fontFamily: 'inherit',
        }}
      />
    </div>
  );
}

function AuthErrorText({ children }) {
  return <div style={{ fontSize: 12, color: '#d6828c', marginBottom: 12, lineHeight: 1.4 }}>{children}</div>;
}

function AuthButton({ children, loading, disabled, onClick }) {
  const off = loading || disabled;
  return (
    <button
      type="button"
      onClick={off ? undefined : onClick}
      disabled={off}
      style={{
        width: '100%', background: off ? 'rgba(217,165,92,0.1)' : 'rgba(217,165,92,0.18)',
        color: off ? 'rgba(217,165,92,0.5)' : '#d9a55c',
        border: 'none', borderRadius: 9, padding: '11px 0', fontSize: 14, fontWeight: 600,
        cursor: off ? 'not-allowed' : 'pointer', marginTop: 4, marginBottom: 16,
      }}
    >
      {loading ? '...' : children}
    </button>
  );
}

function SwitchLink({ children, onClick }) {
  return (
    <div onClick={onClick} style={{ textAlign: 'center', fontSize: 12.5, color: 'rgba(232,227,216,0.45)', cursor: 'pointer' }}>
      {children}
    </div>
  );
}

function AuthScreen({ onAuthenticated }) {
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [loading, setLoading] = useState(false);

  const passwordsMatch = password.length > 0 && password === confirmPassword;
  const passwordsDontMatch = confirmPassword.length > 0 && password !== confirmPassword;

  const handleLogin = async () => {
    setError('');
    if (!email.trim() || !password) { setError('Preencha e-mail e senha.'); return; }
    setLoading(true);
    try {
      const data = await supabaseAuthFetch('/token?grant_type=password', { email: email.trim(), password });
      onAuthenticated(toSession(data));
    } catch (err) {
      const msg = (err.message || '').toLowerCase();
      setError(msg.includes('confirm') ? 'Confirme seu e-mail antes de entrar.' : 'E-mail ou senha incorretos.');
    } finally {
      setLoading(false);
    }
  };

  const handleSignup = async () => {
    setError('');
    if (!email.trim()) { setError('Digite um e-mail.'); return; }
    if (password.length < 6) { setError('A senha precisa ter pelo menos 6 caracteres.'); return; }
    if (password !== confirmPassword) { setError('As senhas não coincidem.'); return; }
    setLoading(true);
    try {
      const data = await supabaseAuthFetch('/signup', { email: email.trim(), password });
      if (data.access_token) {
        onAuthenticated(toSession(data));
      } else {
        setMode('verify');
        setInfo(`Enviamos um código pra ${email.trim()}`);
      }
    } catch (err) {
      const msg = (err.message || '');
      setError(msg.toLowerCase().includes('already') ? 'Esse e-mail já tem conta.' : (msg || 'Não foi possível criar a conta.'));
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async () => {
    setError('');
    if (!code.trim()) { setError('Digite o código recebido por e-mail.'); return; }
    setLoading(true);
    try {
      let data;
      try {
        data = await supabaseAuthFetch('/verify', { type: 'signup', email: email.trim(), token: code.trim() });
      } catch (firstErr) {
        data = await supabaseAuthFetch('/verify', { type: 'email', email: email.trim(), token: code.trim() });
      }
      onAuthenticated(toSession(data));
    } catch (err) {
      setError('Código inválido ou expirado.');
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    setError('');
    setInfo('');
    try {
      await supabaseAuthFetch('/resend', { type: 'signup', email: email.trim() });
      setInfo('Reenviamos o código.');
    } catch (err) {
      setError('Não foi possível reenviar agora.');
    }
  };

  return (
    <div style={{
      width: '100%', height: '100vh', position: 'relative', overflow: 'hidden',
      backgroundColor: '#101218',
      backgroundImage: 'linear-gradient(rgba(232,227,216,0.035) 1px, transparent 1px), linear-gradient(90deg, rgba(232,227,216,0.035) 1px, transparent 1px)',
      backgroundSize: '26px 26px',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
    }}>
      <div style={{
        width: 340, background: '#1a1c24', border: '1px solid rgba(232,227,216,0.12)', borderRadius: 18,
        padding: 32, boxShadow: '0 30px 70px rgba(0,0,0,0.55)', boxSizing: 'border-box',
      }}>
        <div style={{ fontSize: 22, fontWeight: 700, color: '#ece7db', fontFamily: "Georgia, 'Iowan Old Style', serif", marginBottom: 4, textAlign: 'center' }}>
          Meu Caderno Digital
        </div>
        <div style={{ fontSize: 12.5, color: 'rgba(232,227,216,0.4)', marginBottom: 26, textAlign: 'center' }}>
          {mode === 'login' ? 'Entre na sua conta' : mode === 'signup' ? 'Crie sua conta' : 'Confirme seu e-mail'}
        </div>

        {mode === 'login' && (
          <div>
            <AuthInput label="E-mail" type="email" value={email} onChange={setEmail} autoFocus onEnter={handleLogin} />
            <AuthInput label="Senha" type="password" value={password} onChange={setPassword} onEnter={handleLogin} />
            {error && <AuthErrorText>{error}</AuthErrorText>}
            <AuthButton loading={loading} onClick={handleLogin}>Entrar</AuthButton>
            <SwitchLink onClick={() => { setMode('signup'); setError(''); }}>
              Não tem conta? <span style={{ color: '#d9a55c', fontWeight: 600 }}>Criar conta</span>
            </SwitchLink>
          </div>
        )}

        {mode === 'signup' && (
          <div>
            <AuthInput label="E-mail" type="email" value={email} onChange={setEmail} autoFocus onEnter={handleSignup} />
            <AuthInput label="Senha" type="password" value={password} onChange={setPassword} onEnter={handleSignup} />
            <AuthInput label="Confirmar senha" type="password" value={confirmPassword} onChange={setConfirmPassword} errorState={passwordsDontMatch} onEnter={handleSignup} />
            {passwordsDontMatch && <AuthErrorText>As senhas não coincidem</AuthErrorText>}
            {error && <AuthErrorText>{error}</AuthErrorText>}
            <AuthButton loading={loading} onClick={handleSignup}>Criar conta</AuthButton>
            <SwitchLink onClick={() => { setMode('login'); setError(''); }}>
              Já tem conta? <span style={{ color: '#d9a55c', fontWeight: 600 }}>Entrar</span>
            </SwitchLink>
          </div>
        )}

        {mode === 'verify' && (
          <div>
            {info && <div style={{ fontSize: 12.5, color: 'rgba(232,227,216,0.55)', marginBottom: 16, textAlign: 'center', lineHeight: 1.5 }}>{info}</div>}
            <AuthInput label="Código de 6 dígitos" type="text" value={code} onChange={setCode} autoFocus maxLength={6} center onEnter={handleVerify} />
            {error && <AuthErrorText>{error}</AuthErrorText>}
            <AuthButton loading={loading} onClick={handleVerify}>Confirmar</AuthButton>
            <SwitchLink onClick={handleResend}>Reenviar código</SwitchLink>
          </div>
        )}
      </div>
    </div>
  );
}

function toolBtnStyle(active) {
  return {
    display: 'flex', alignItems: 'center', gap: 6,
    padding: '7px 10px', borderRadius: 9, border: 'none',
    background: active ? 'rgba(217,165,92,0.18)' : 'transparent',
    color: active ? '#d9a55c' : '#ece7db',
    fontSize: 12.5, cursor: 'pointer', whiteSpace: 'nowrap',
  };
}

const miniBtnStyle = {
  fontSize: 11, padding: '3px 8px', borderRadius: 6,
  border: '1px solid rgba(232,227,216,0.15)',
  background: 'rgba(232,227,216,0.05)',
  color: 'rgba(232,227,216,0.7)', cursor: 'pointer',
};

const swatchStyle = (color, isSelected) => ({
  width: 18, height: 18, borderRadius: '50%', background: color,
  border: isSelected ? '2px solid #ece7db' : '1px solid rgba(255,255,255,0.25)',
  cursor: 'pointer', padding: 0,
});

const miniToolBtn = {
  background: 'transparent', border: 'none', color: '#ece7db', cursor: 'pointer',
  padding: 4, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 5,
};

function ShapeEl({ shape, onDelete, preview }) {
  if (shape.type === 'circle') {
    const cx = (shape.x1 + shape.x2) / 2;
    const cy = (shape.y1 + shape.y2) / 2;
    const rx = Math.abs(shape.x2 - shape.x1) / 2;
    const ry = Math.abs(shape.y2 - shape.y1) / 2;
    return (
      <ellipse
        cx={cx} cy={cy} rx={rx || 0.5} ry={ry || 0.5}
        fill="none"
        stroke={shape.color} strokeWidth={2.5}
        strokeDasharray={preview ? '5,4' : undefined}
        opacity={preview ? 0.7 : 1}
        style={{ pointerEvents: onDelete ? 'all' : 'none', cursor: onDelete ? 'pointer' : 'default' }}
        onClick={onDelete ? (e) => { e.stopPropagation(); onDelete(shape.id); } : undefined}
      />
    );
  }
  if (shape.type === 'rect') {
    const x = Math.min(shape.x1, shape.x2);
    const y = Math.min(shape.y1, shape.y2);
    const w = Math.abs(shape.x2 - shape.x1);
    const h = Math.abs(shape.y2 - shape.y1);
    return (
      <rect
        x={x} y={y} width={w || 1} height={h || 1}
        fill="none"
        stroke={shape.color} strokeWidth={2.5}
        strokeDasharray={preview ? '5,4' : undefined}
        opacity={preview ? 0.7 : 1}
        style={{ pointerEvents: onDelete ? 'all' : 'none', cursor: onDelete ? 'pointer' : 'default' }}
        onClick={onDelete ? (e) => { e.stopPropagation(); onDelete(shape.id); } : undefined}
      />
    );
  }
  if (shape.type === 'triangle') {
    const x = Math.min(shape.x1, shape.x2);
    const y = Math.min(shape.y1, shape.y2);
    const w = Math.abs(shape.x2 - shape.x1);
    const h = Math.abs(shape.y2 - shape.y1);
    const points = `${x + w / 2},${y} ${x},${y + h} ${x + w},${y + h}`;
    return (
      <polygon
        points={points}
        fill="none"
        stroke={shape.color} strokeWidth={2.5}
        strokeDasharray={preview ? '5,4' : undefined}
        opacity={preview ? 0.7 : 1}
        style={{ pointerEvents: onDelete ? 'all' : 'none', cursor: onDelete ? 'pointer' : 'default' }}
        onClick={onDelete ? (e) => { e.stopPropagation(); onDelete(shape.id); } : undefined}
      />
    );
  }
  return (
    <line
      x1={shape.x1} y1={shape.y1} x2={shape.x2} y2={shape.y2}
      stroke={shape.color} strokeWidth={2.5} strokeLinecap="round"
      strokeDasharray={preview ? '5,4' : undefined}
      opacity={preview ? 0.7 : 1}
      markerEnd={shape.type === 'arrow' ? `url(#arrow-${shape.color.replace('#', '')})` : undefined}
      style={{ pointerEvents: onDelete ? 'stroke' : 'none', cursor: onDelete ? 'pointer' : 'default' }}
      onClick={onDelete ? (e) => { e.stopPropagation(); onDelete(shape.id); } : undefined}
    />
  );
}

function NoteCard({ note, isDragging, isAttachTarget, isSearchHit, onDragStart, onDelete, onContentInput, onFocusNote, onNameChange }) {
  const isSticky = note.type === 'sticky';
  const rotation = isSticky ? (isDragging ? 0 : note.rotation) : 0;
  const highlighted = isAttachTarget || isSearchHit;

  return (
    <div
      style={{
        position: 'absolute', left: note.x, top: note.y,
        width: note.width, minHeight: note.height, zIndex: note.z,
        background: isSticky ? note.color.bg : '#1d2029',
        border: highlighted ? '1px solid #d9a55c' : (isSticky ? `1px solid ${note.color.accent}40` : '1px solid rgba(232,227,216,0.1)'),
        borderRadius: isSticky ? 4 : 10,
        boxShadow: highlighted
          ? '0 0 0 3px rgba(217,165,92,0.25), 0 10px 24px rgba(0,0,0,0.32)'
          : (isDragging ? '0 20px 40px rgba(0,0,0,0.5)' : '0 10px 24px rgba(0,0,0,0.32)'),
        transform: `rotate(${rotation}deg) scale(${isDragging ? 1.02 : 1})`,
        transition: isDragging ? 'none' : 'box-shadow 0.15s ease, transform 0.15s ease, border 0.15s ease',
        display: 'flex', flexDirection: 'column',
      }}
    >
      <div
        onMouseDown={(e) => onDragStart(e, note)}
        style={{
          height: 24, cursor: isDragging ? 'grabbing' : 'grab',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '0 8px', borderBottom: isSticky ? 'none' : '1px solid rgba(232,227,216,0.08)',
          flexShrink: 0, userSelect: 'none', WebkitUserSelect: 'none',
        }}
      >
        <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
          <span style={dotStyle} /><span style={dotStyle} /><span style={dotStyle} />
          {isSticky && note.attachedTo && <Pin size={10} style={{ color: 'rgba(232,227,216,0.4)', marginLeft: 2 }} />}
        </div>
        {note.type === 'text' && (
          <input
            value={note.name || ''}
            onChange={(e) => onNameChange(note.id, e.target.value)}
            onMouseDown={(e) => e.stopPropagation()}
            placeholder="nome do bloco"
            style={{
              flex: 1, textAlign: 'center', background: 'transparent', border: 'none', outline: 'none',
              color: 'rgba(232,227,216,0.55)', fontSize: 11, margin: '0 6px', minWidth: 0,
            }}
          />
        )}
        <button
          onClick={() => onDelete(note.id)}
          style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'rgba(232,227,216,0.35)', display: 'flex', padding: 2 }}
        >
          <X size={13} />
        </button>
      </div>
      <Editavel
        html={note.content}
        className="note-content"
        onChange={(html) => onContentInput(note.id, html)}
        onFocus={() => onFocusNote(note.id)}
        data-placeholder={isSticky ? 'Escreva aqui...' : 'Comece a escrever...'}
        style={{
          flex: 1, padding: '2px 12px 12px', outline: 'none',
          color: '#ece7db', fontSize: isSticky ? 13.5 : 14.5, lineHeight: 1.55,
          cursor: 'text', overflowWrap: 'break-word',
        }}
      />
    </div>
  );
}

function TableNote({ note, isDragging, isSearchHit, onDragStart, onDelete, onFocusNote, onAddRow, onRemoveRow, onAddCol, onRemoveCol, onCellInput }) {
  return (
    <div
      style={{
        position: 'absolute', left: note.x, top: note.y, zIndex: note.z,
        background: '#1d2029',
        border: isSearchHit ? '1px solid #d9a55c' : '1px solid rgba(232,227,216,0.1)',
        borderRadius: 10,
        boxShadow: isSearchHit
          ? '0 0 0 3px rgba(217,165,92,0.3), 0 10px 24px rgba(0,0,0,0.32)'
          : (isDragging ? '0 20px 40px rgba(0,0,0,0.5)' : '0 10px 24px rgba(0,0,0,0.32)'),
        transform: `scale(${isDragging ? 1.02 : 1})`,
        transition: isDragging ? 'none' : 'box-shadow 0.15s ease, border 0.15s ease',
      }}
    >
      <div
        onMouseDown={(e) => onDragStart(e, note)}
        style={{
          height: 24, cursor: isDragging ? 'grabbing' : 'grab',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '0 8px', borderBottom: '1px solid rgba(232,227,216,0.08)',
          userSelect: 'none', WebkitUserSelect: 'none',
        }}
      >
        <div style={{ display: 'flex', gap: 3 }}>
          <span style={dotStyle} /><span style={dotStyle} /><span style={dotStyle} />
        </div>
        <button onClick={() => onDelete(note.id)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'rgba(232,227,216,0.35)', display: 'flex', padding: 2 }}>
          <X size={13} />
        </button>
      </div>
      <div style={{ padding: 10, display: 'flex', alignItems: 'flex-start', gap: 6 }}>
        <table style={{ borderCollapse: 'collapse' }}>
          <tbody>
            {note.rowIds.map((rowId, ri) => (
              <tr key={rowId}>
                {note.colIds.map((colId) => (
                  <Editavel
                    as="td"
                    key={colId}
                    texto
                    html={(note.cellContent || {})[`${rowId}-${colId}`]}
                    onFocus={() => onFocusNote(note.id)}
                    onChange={(conteudo) => onCellInput(note.id, `${rowId}-${colId}`, conteudo)}
                    style={{
                      border: '1px solid rgba(232,227,216,0.12)',
                      minWidth: 64, padding: '5px 8px', fontSize: 13.5,
                      color: '#ece7db', outline: 'none',
                      background: ri === 0 ? 'rgba(217,165,92,0.08)' : 'transparent',
                    }}
                  />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <button onClick={() => onAddCol(note.id)} title="Adicionar coluna" style={miniBtnStyle}>+ col</button>
          {note.colIds.length > 1 && <button onClick={() => onRemoveCol(note.id)} title="Remover última coluna" style={miniBtnStyle}>− col</button>}
        </div>
      </div>
      <div style={{ display: 'flex', gap: 4, padding: '0 10px 10px 10px' }}>
        <button onClick={() => onAddRow(note.id)} title="Adicionar linha" style={miniBtnStyle}>+ linha</button>
        {note.rowIds.length > 1 && <button onClick={() => onRemoveRow(note.id)} title="Remover última linha" style={miniBtnStyle}>− linha</button>}
      </div>
    </div>
  );
}

function FlashcardNote({ note, isDragging, isSearchHit, onDragStart, onDelete, onFocusNote, onFlip, onSideInput, onSetDifficulty }) {
  const faceBorder = isSearchHit ? '1px solid #d9a55c' : '1px solid rgba(232,227,216,0.12)';
  const faceShadow = isSearchHit
    ? '0 0 0 3px rgba(217,165,92,0.3), 0 10px 24px rgba(0,0,0,0.32)'
    : (isDragging ? '0 20px 40px rgba(0,0,0,0.5)' : '0 10px 24px rgba(0,0,0,0.32)');

  return (
    <div style={{ position: 'absolute', left: note.x, top: note.y, zIndex: note.z, width: note.width }}>
      <div
        onMouseDown={(e) => onDragStart(e, note)}
        style={{
          height: 22, cursor: isDragging ? 'grabbing' : 'grab',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '0 4px', marginBottom: 3, userSelect: 'none', WebkitUserSelect: 'none',
        }}
      >
        <div style={{ display: 'flex', gap: 3 }}>
          <span style={dotStyle} /><span style={dotStyle} /><span style={dotStyle} />
        </div>
        {note.ia && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginLeft: 'auto', marginRight: 6 }}>
            <span title="Gerado por IA — confira antes de estudar" style={{ fontSize: 9.5, letterSpacing: 0.4, color: '#d9a55c', border: '1px solid rgba(217,165,92,0.35)', borderRadius: 4, padding: '0 4px', lineHeight: '14px' }}>IA</span>
            {note.ia.fonte && (
              <button
                onMouseDown={(e) => e.stopPropagation()}
                onClick={() => abrirLink(note.ia.fonte)}
                title={note.ia.fonte}
                style={{ display: 'flex', alignItems: 'center', gap: 3, background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'rgba(232,227,216,0.45)', fontSize: 10.5 }}
              >
                <ExternalLink size={10} /> fonte
              </button>
            )}
          </div>
        )}
        <button onClick={() => onDelete(note.id)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'rgba(232,227,216,0.4)', display: 'flex', padding: 2 }}>
          <X size={13} />
        </button>
      </div>

      <div style={{ perspective: 1000 }}>
        <div
          className="flip-card-inner"
          style={{ position: 'relative', width: '100%', height: note.height, transform: note.flipped ? 'rotateY(180deg)' : 'rotateY(0deg)' }}
        >
          <div className="flip-card-face" style={{ position: 'absolute', inset: 0, background: '#232030', border: faceBorder, boxShadow: faceShadow, borderRadius: 10, padding: '10px 12px', display: 'flex', flexDirection: 'column', overflow: 'auto' }}>
            <div style={{ fontSize: 10, color: 'rgba(232,227,216,0.35)', marginBottom: 4, textTransform: 'uppercase', letterSpacing: 0.5 }}>Frente</div>
            <Editavel
              html={note.front}
              className="note-content"
              onFocus={() => onFocusNote(note.id)}
              onChange={(html) => onSideInput(note.id, 'front', html)}
              data-placeholder="Pergunta..."
              style={{ flex: 1, outline: 'none', color: '#ece7db', fontSize: 14, lineHeight: 1.5, cursor: 'text' }}
            />
          </div>
          <div className="flip-card-face" style={{ position: 'absolute', inset: 0, background: '#2a2436', border: faceBorder, boxShadow: faceShadow, borderRadius: 10, padding: '10px 12px', display: 'flex', flexDirection: 'column', overflow: 'auto', transform: 'rotateY(180deg)' }}>
            <div style={{ fontSize: 10, color: 'rgba(232,227,216,0.35)', marginBottom: 4, textTransform: 'uppercase', letterSpacing: 0.5 }}>Verso</div>
            <Editavel
              html={note.back}
              className="note-content"
              onFocus={() => onFocusNote(note.id)}
              onChange={(html) => onSideInput(note.id, 'back', html)}
              data-placeholder="Resposta..."
              style={{ flex: 1, outline: 'none', color: '#ece7db', fontSize: 14, lineHeight: 1.5, cursor: 'text' }}
            />
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 6, padding: '0 2px' }}>
        <div style={{ display: 'flex', gap: 1 }}>
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              onClick={() => onSetDifficulty(note.id, n === note.difficulty ? 0 : n)}
              style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 1, display: 'flex' }}
              title={`Dificuldade ${n}`}
            >
              <Star size={12} fill={n <= note.difficulty ? '#d9a55c' : 'none'} stroke={n <= note.difficulty ? '#d9a55c' : 'rgba(232,227,216,0.3)'} />
            </button>
          ))}
        </div>
        <button
          onClick={() => onFlip(note.id)}
          title="Virar carta"
          style={{ background: 'rgba(232,227,216,0.08)', border: 'none', borderRadius: 6, cursor: 'pointer', padding: 4, display: 'flex', color: '#ece7db' }}
        >
          <RotateCw size={12} />
        </button>
      </div>
    </div>
  );
}

function FloatingText({ note, isDragging, onDragStart, onDelete, onContentInput, onFocusNote }) {
  return (
    <div style={{ position: 'absolute', left: note.x, top: note.y, zIndex: note.z }} className="floating-text-wrap">
      <div
        onMouseDown={(e) => onDragStart(e, note)}
        className="floating-text-handle"
        style={{
          position: 'absolute', left: -2, top: -20, display: 'flex', gap: 2,
          cursor: isDragging ? 'grabbing' : 'grab', padding: 3, opacity: 0, transition: 'opacity 0.15s ease',
        }}
      >
        <span style={dotStyle} /><span style={dotStyle} /><span style={dotStyle} />
      </div>
      <button
        onClick={() => onDelete(note.id)}
        className="floating-text-delete"
        style={{
          position: 'absolute', right: -22, top: -3, background: 'rgba(20,22,29,0.75)', border: 'none',
          borderRadius: '50%', width: 17, height: 17, display: 'flex', alignItems: 'center', justifyContent: 'center',
          cursor: 'pointer', color: 'rgba(232,227,216,0.6)', opacity: 0, transition: 'opacity 0.15s ease',
        }}
      >
        <X size={10} />
      </button>
      <Editavel
        html={note.content}
        className="note-content-floating"
        onChange={(html) => onContentInput(note.id, html)}
        onFocus={() => onFocusNote(note.id)}
        data-placeholder="Texto..."
        style={{ outline: 'none', color: '#ece7db', fontSize: 17, fontWeight: 600, cursor: 'text', minWidth: 24, whiteSpace: 'pre-wrap' }}
      />
    </div>
  );
}

function DigitalNotebook({ materiaId, materiaNome, ativa, onTempo, onRevisao, foco, onBuscaGlobal }) {
  const store = useStore();
  const docKey = notebookKey(materiaId);
  const contarTempo = useCallback((segundos) => onTempo(materiaId, segundos), [onTempo, materiaId]);
  useCronometro(ativa, contarTempo);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);
  const [pdfAberto, setPdfAberto] = useState(null);
  const [painelIA, setPainelIA] = useState(false);
  const [importando, setImportando] = useState(null);
  const [avisoArquivo, setAvisoArquivo] = useState(null);
  const [arrastandoArquivo, setArrastandoArquivo] = useState(false);
  const [notes, setNotes] = useState([]);
  const [shapes, setShapes] = useState([]);
  const [viewport, setViewport] = useState({ panX: 0, panY: 0, zoom: 1 });
  const [activeTool, setActiveTool] = useState('select');
  const [highlightColor, setHighlightColor] = useState(HIGHLIGHT_COLORS[0].value);
  const [shapeColor, setShapeColor] = useState(SHAPE_COLORS[0]);
  const [dragState, setDragState] = useState(null);
  const [panState, setPanState] = useState(null);
  const [drawState, setDrawState] = useState(null);
  const [attachHoverId, setAttachHoverId] = useState(null);
  const [maxZ, setMaxZ] = useState(1);
  const [activeNoteId, setActiveNoteId] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchHighlightId, setSearchHighlightId] = useState(null);
  const [reviewQueue, setReviewQueue] = useState(null);
  const [reviewIndex, setReviewIndex] = useState(0);
  const [reviewShowBack, setReviewShowBack] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const outerRef = useRef(null);
  const worldRef = useRef(null);
  const formatToolbarRef = useRef(null);
  const viewportRef = useRef(viewport);
  const stickyColorIndex = useRef(0);

  useEffect(() => { viewportRef.current = viewport; }, [viewport]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await store.load(docKey);
        if (!cancelled && data) {
          if (Array.isArray(data.notes)) {
            data.notes.forEach((n) => {
              bumpUid(n.id);
              if (n.type === 'table') {
                (n.rowIds || []).forEach(bumpUid);
                (n.colIds || []).forEach(bumpUid);
              }
            });
            setNotes(data.notes);
          }
          if (Array.isArray(data.shapes)) {
            data.shapes.forEach((s) => bumpUid(s.id));
            setShapes(data.shapes);
          }
          if (data.viewport) setViewport(data.viewport);
          if (typeof data.maxZ === 'number') setMaxZ(data.maxZ);
        }
      } catch (err) {
        /* nada salvo ainda pra essa matéria */
      } finally {
        if (!cancelled) setLoaded(true);
      }
    })();
    return () => { cancelled = true; };
  }, [store, docKey, reloadToken]);

  useEffect(() => {
    if (!loaded) return;
    const timeout = setTimeout(() => { store.save(docKey, { notes, shapes, viewport, maxZ }); }, 800);
    return () => clearTimeout(timeout);
  }, [notes, shapes, viewport, maxZ, loaded, store, docKey]);

  // Restaurar = salvar o snapshot por cima. O estado atual não some: o trigger
  // do banco arquiva a versão que está sendo substituída.
  const restoreSnapshot = useCallback(async (data) => {
    setLoaded(false);
    await store.save(docKey, data);
    setReloadToken((n) => n + 1);
  }, [store, docKey]);

  // Arrastar um PDF pra dentro do caderno.
  //
  // Os BYTES ficam só neste dispositivo (IndexedDB). As ANOTAÇÕES vão na nota
  // e sincronizam com o resto — então o grifo atravessa dispositivos, o arquivo
  // ainda não. O leitor avisa quando o arquivo não está aqui.
  const importarPdf = async (file, x, y) => {
    const recusa = recusarPdf(file);
    if (recusa) { setAvisoArquivo(recusa); return; }

    const arquivoId = novoArquivoId();
    setImportando(file.name);
    try {
      await salvarArquivo(arquivoId, file);

      let paginas = null;
      try {
        const doc = await abrirDocumento(file);
        paginas = doc.numPages;
      } catch (err) {
        // sem a contagem o cartão ainda funciona; não vale abortar a importação
      }

      setMaxZ((prevZ) => {
        const novoZ = prevZ + 1;
        setNotes((prev) => [...prev, {
          id: nextId(), type: 'pdf', x, y, z: novoZ,
          arquivoId, nome: file.name, tamanho: file.size, paginas, anotacoes: [],
        }]);
        return novoZ;
      });
      setAvisoArquivo(null);
    } catch (err) {
      setAvisoArquivo('Não deu pra guardar o PDF neste navegador. Ele pode estar sem espaço.');
    } finally {
      setImportando(null);
    }
  };

  // O aviso "Solte o PDF aqui" só vale para arquivo vindo de fora. Arrastar
  // texto dentro do caderno (às vezes sem querer, ao selecionar uma palavra)
  // também dispara os eventos de arrastar, e o aviso ficava preso na tela:
  // nada garante um "dragleave" no fim. Por isso: só arquivo conta, e o aviso
  // some sozinho 300 ms depois do último "dragover" (que o navegador repete
  // sem parar enquanto o arquivo está sobre a janela).
  const fimDoArrasto = useRef(null);
  const temArquivo = (e) => Array.from((e.dataTransfer && e.dataTransfer.types) || []).includes('Files');
  const aoArrastarPorCima = (e) => {
    if (!temArquivo(e)) return;
    e.preventDefault();
    setArrastandoArquivo(true);
    clearTimeout(fimDoArrasto.current);
    fimDoArrasto.current = setTimeout(() => setArrastandoArquivo(false), 300);
  };
  useEffect(() => () => clearTimeout(fimDoArrasto.current), []);

  const aoSoltarArquivos = (e) => {
    clearTimeout(fimDoArrasto.current);
    setArrastandoArquivo(false);
    if (!temArquivo(e)) return;   // texto solto num bloco: o navegador cuida
    e.preventDefault();
    const arquivos = Array.from((e.dataTransfer && e.dataTransfer.files) || []);
    if (!arquivos.length) return;
    const centro = screenToWorld(e.clientX, e.clientY);
    arquivos.forEach((file, i) => importarPdf(file, centro.x + i * 24, centro.y + i * 24));
  };

  // Botão "PDF": abre a janela do Windows para escolher o arquivo. Arrastar
  // não é óbvio para todo mundo — este caminho funciona sempre.
  const inputPdfRef = useRef(null);
  const aoEscolherPdfs = (e) => {
    const arquivos = Array.from(e.target.files || []);
    e.target.value = '';   // permite escolher o mesmo arquivo de novo depois
    if (!arquivos.length || !outerRef.current) return;
    const rect = outerRef.current.getBoundingClientRect();
    const centro = screenToWorld(rect.left + rect.width / 2, rect.top + rect.height / 2);
    arquivos.forEach((file, i) => importarPdf(file, centro.x - 105 + i * 24, centro.y - 80 + i * 24));
  };

  // Cartões aprovados no painel da IA viram flashcards comuns — entram no modo
  // Revisar como qualquer outro —, mas guardam de onde vieram (modo e fonte),
  // para o cartão mostrar que foi gerado por IA e permitir conferir a fonte.
  const adicionarCartoesIA = (cartoes, modo) => {
    if (!cartoes.length || !outerRef.current) return;
    const rect = outerRef.current.getBoundingClientRect();
    // matéria aberta no fundo (outra tela visível) mede 0: usa o tamanho da janela
    const largura = rect.width || window.innerWidth;
    const altura = rect.height || window.innerHeight;
    const centro = screenToWorld(rect.left + largura / 2, rect.top + altura / 2);
    const colunas = Math.min(3, cartoes.length);
    const x0 = centro.x - (colunas * 240) / 2;
    const y0 = centro.y - 110;
    setMaxZ((prevZ) => {
      let z = prevZ;
      const novos = cartoes.map((c, i) => {
        z += 1;
        return {
          id: nextId(), type: 'flashcard',
          x: x0 + (i % colunas) * 240, y: y0 + Math.floor(i / colunas) * 230,
          width: 220, height: 150, z,
          front: textoParaHtml(c.frente), back: textoParaHtml(c.verso),
          flipped: false, difficulty: 0, srs: null,
          ia: { modo, fonte: c.fonte || null, em: Date.now() },
        };
      });
      setNotes((prev) => [...prev, ...novos]);
      return z;
    });
  };

  // Flashcards vindos de fora do canvas (questões erradas da prova), quando
  // esta matéria está aberta: entram pelo estado dela, senão o próximo
  // salvamento automático daqui apagaria o que fosse gravado por fora.
  const adicionarCartoesRef = useRef(null);
  adicionarCartoesRef.current = adicionarCartoesIA;
  useEffect(() => {
    const ouvir = (e) => {
      if (e.detail && e.detail.materiaId === materiaId) adicionarCartoesRef.current(e.detail.cartoes, e.detail.modo || 'prova');
    };
    window.addEventListener('caderno:novos-flashcards', ouvir);
    return () => window.removeEventListener('caderno:novos-flashcards', ouvir);
  }, [materiaId]);

  const atualizarAnotacoes = useCallback((noteId, anotacoes) => {
    setNotes((prev) => prev.map((n) => (n.id === noteId ? { ...n, anotacoes } : n)));
  }, []);

  const screenToWorld = useCallback((clientX, clientY) => {
    const rect = outerRef.current.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const { panX, panY, zoom } = viewportRef.current;
    return { x: (sx - panX) / zoom, y: (sy - panY) / zoom };
  }, []);

  const bringToFront = useCallback((id) => {
    setMaxZ((prevZ) => {
      const newZ = prevZ + 1;
      setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, z: newZ } : n)));
      return newZ;
    });
  }, []);

  const handleNoteFocus = useCallback((id) => {
    bringToFront(id);
    setActiveNoteId(id);
  }, [bringToFront]);

  const applyFormat = (command, value) => {
    try { document.execCommand(command, false, value); } catch (err) { /* no-op */ }
  };

  const addNote = (type) => {
    const rect = outerRef.current.getBoundingClientRect();
    const center = screenToWorld(rect.left + rect.width / 2, rect.top + rect.height / 2);
    const count = notes.length;
    const x = center.x - 130 + (count % 6) * 26;
    const y = center.y - 90 + (count % 6) * 26;
    setMaxZ((prevZ) => {
      const newZ = prevZ + 1;
      if (type === 'sticky') {
        const color = STICKY_COLORS[stickyColorIndex.current % STICKY_COLORS.length];
        stickyColorIndex.current += 1;
        setNotes((prev) => [...prev, {
          id: nextId(), type: 'sticky', x, y, width: 190, height: 170,
          color, rotation: (Math.random() * 6 - 3).toFixed(1), attachedTo: null, z: newZ,
        }]);
      } else if (type === 'table') {
        setNotes((prev) => [...prev, {
          id: nextId(), type: 'table', x, y, z: newZ,
          rowIds: [String(nextId()), String(nextId()), String(nextId())],
          colIds: [String(nextId()), String(nextId()), String(nextId())],
        }]);
      } else if (type === 'flashcard') {
        setNotes((prev) => [...prev, {
          id: nextId(), type: 'flashcard', x, y, width: 220, height: 150, z: newZ,
          front: '', back: '', flipped: false, difficulty: 0, srs: null,
        }]);
      } else if (type === 'floating') {
        setNotes((prev) => [...prev, { id: nextId(), type: 'floating', x, y, z: newZ }]);
      } else if (type === 'timeline') {
        setNotes((prev) => [...prev, novaLinhaDoTempo({ id: nextId(), x: center.x - 320, y: center.y, z: newZ })]);
      } else {
        setNotes((prev) => [...prev, { id: nextId(), type: 'text', x, y, width: 300, height: 150, z: newZ, name: '' }]);
      }
      return newZ;
    });
  };

  const deleteNote = (id) => {
    setNotes((prev) => {
      // Tirar o cartão do caderno joga fora os bytes do PDF também, senão o
      // IndexedDB acumula arquivos que nada mais referencia.
      const alvo = prev.find((n) => n.id === id);
      if (alvo && alvo.type === 'pdf' && alvo.arquivoId) apagarArquivo(alvo.arquivoId).catch(() => {});
      return prev.filter((n) => n.id !== id).map((n) => (n.attachedTo === id ? { ...n, attachedTo: null } : n));
    });
    if (pdfAberto === id) setPdfAberto(null);
  };

  const deleteShape = useCallback((id) => {
    setShapes((prev) => prev.filter((s) => s.id !== id));
  }, []);

  // Para blocos com estrutura própria (linha do tempo): o bloco diz como mudar.
  const atualizarNota = useCallback((id, fn) => {
    setNotes((prev) => prev.map((n) => (n.id === id ? fn(n) : n)));
  }, []);

  const updateContent = (id, html) => {
    setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, content: html } : n)));
  };

  const updateNoteName = (id, name) => {
    setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, name } : n)));
  };

  const updateCellContent = (noteId, cellKey, text) => {
    setNotes((prev) => prev.map((n) => (n.id === noteId ? { ...n, cellContent: { ...(n.cellContent || {}), [cellKey]: text } } : n)));
  };

  const updateFlashcardSide = (id, side, html) => {
    setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, [side]: html } : n)));
  };

  const flipFlashcard = (id) => {
    setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, flipped: !n.flipped } : n)));
  };

  const setFlashcardDifficulty = (id, stars) => {
    setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, difficulty: stars } : n)));
  };

  const stripHtml = (html) => (html || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

  const searchResults = (() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return notes.filter((n) => {
      if (n.type === 'text' || n.type === 'sticky') return stripHtml(n.content).toLowerCase().includes(q);
      if (n.type === 'flashcard') return stripHtml(n.front).toLowerCase().includes(q) || stripHtml(n.back).toLowerCase().includes(q);
      if (n.type === 'table') return Object.values(n.cellContent || {}).some((v) => (v || '').toLowerCase().includes(q));
      if (n.type === 'timeline') return textoDaLinhaDoTempo(n, stripHtml).toLowerCase().includes(q);
      return false;
    }).slice(0, 8);
  })();

  const goToNote = (note) => {
    const rect = outerRef.current.getBoundingClientRect();
    const w = note.width || 200;
    const h = note.type === 'timeline' ? 0 : (note.height || 170);   // na linha do tempo, y já é a linha
    const targetX = note.x + w / 2;
    const targetY = note.y + h / 2;
    setViewport({ zoom: 1, panX: rect.width / 2 - targetX, panY: rect.height / 2 - targetY });
    bringToFront(note.id);
    setSearchHighlightId(note.id);
    setSearchOpen(false);
    setTimeout(() => setSearchHighlightId((cur) => (cur === note.id ? null : cur)), 2000);
  };

  // Veio da busca em todos os cadernos: assim que a matéria carregar, vai até o bloco.
  useEffect(() => {
    if (!foco || !loaded) return;
    const alvo = notes.find((n) => n.id === foco.noteId);
    if (alvo) goToNote(alvo);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [foco, loaded]);

  const startReview = () => {
    const now = Date.now();
    const due = notes.filter((n) => n.type === 'flashcard' && (!n.srs || !n.srs.nextReview || n.srs.nextReview <= now));
    if (due.length === 0) {
      setReviewQueue([]);
      return;
    }
    setReviewQueue(due.map((n) => n.id));
    setReviewIndex(0);
    setReviewShowBack(false);
  };

  const rateCurrentReviewCard = (rating) => {
    const id = reviewQueue[reviewIndex];
    setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, srs: scheduleReview(n.srs, rating), flipped: false } : n)));
    // "Difícil" conta como acerto: o aluno chegou na resposta, só custou. Errar
    // é só o "Errei". Contar "difícil" como erro puniria justamente o que ele
    // está aprendendo agora.
    onRevisao(rating !== 'again');
    setReviewShowBack(false);
    if (reviewIndex + 1 >= reviewQueue.length) {
      setReviewQueue(null);
    } else {
      setReviewIndex((i) => i + 1);
    }
  };

  const addTableRow = (id) => setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, rowIds: [...n.rowIds, String(nextId())] } : n)));
  const removeTableRow = (id) => setNotes((prev) => prev.map((n) => (n.id === id && n.rowIds.length > 1 ? { ...n, rowIds: n.rowIds.slice(0, -1) } : n)));
  const addTableCol = (id) => setNotes((prev) => prev.map((n) => (n.id === id ? { ...n, colIds: [...n.colIds, String(nextId())] } : n)));
  const removeTableCol = (id) => setNotes((prev) => prev.map((n) => (n.id === id && n.colIds.length > 1 ? { ...n, colIds: n.colIds.slice(0, -1) } : n)));

  const handleNoteDragStart = (e, note) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    bringToFront(note.id);
    const world = screenToWorld(e.clientX, e.clientY);
    setDragState({ id: note.id, offsetX: world.x - note.x, offsetY: world.y - note.y });
  };

  useEffect(() => {
    if (!dragState) return;
    const handleMove = (e) => {
      const world = screenToWorld(e.clientX, e.clientY);
      const newX = Math.round(world.x - dragState.offsetX);
      const newY = Math.round(world.y - dragState.offsetY);
      setNotes((prev) => {
        const dragged = prev.find((n) => n.id === dragState.id);
        if (!dragged) return prev;
        const dx = newX - dragged.x;
        const dy = newY - dragged.y;
        if (dragged.type === 'sticky') {
          const cx = newX + dragged.width / 2;
          const cy = newY + dragged.height / 2;
          const target = prev.find((n) => n.type === 'text' && n.id !== dragged.id &&
            cx >= n.x && cx <= n.x + n.width && cy >= n.y && cy <= n.y + n.height);
          setAttachHoverId(target ? target.id : null);
        }
        return prev.map((n) => {
          if (n.id === dragState.id) return { ...n, x: newX, y: newY };
          if (n.attachedTo === dragState.id) return { ...n, x: n.x + dx, y: n.y + dy };
          return n;
        });
      });
    };
    const handleUp = () => {
      setNotes((prev) => {
        const dragged = prev.find((n) => n.id === dragState.id);
        if (dragged && dragged.type === 'sticky') {
          const cx = dragged.x + dragged.width / 2;
          const cy = dragged.y + dragged.height / 2;
          const target = prev.find((n) => n.type === 'text' && n.id !== dragged.id &&
            cx >= n.x && cx <= n.x + n.width && cy >= n.y && cy <= n.y + n.height);
          return prev.map((n) => (n.id === dragged.id ? { ...n, attachedTo: target ? target.id : null } : n));
        }
        return prev;
      });
      setAttachHoverId(null);
      setDragState(null);
    };
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
  }, [dragState, screenToWorld]);

  useEffect(() => {
    if (!panState) return;
    const handleMove = (e) => {
      const dx = e.clientX - panState.startClientX;
      const dy = e.clientY - panState.startClientY;
      setViewport((v) => ({ ...v, panX: panState.startPanX + dx, panY: panState.startPanY + dy }));
    };
    const handleUp = () => setPanState(null);
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
  }, [panState]);

  useEffect(() => {
    if (!drawState) return;
    const handleMove = (e) => {
      const world = screenToWorld(e.clientX, e.clientY);
      setDrawState((ds) => (ds ? { ...ds, x2: world.x, y2: world.y } : ds));
    };
    const handleUp = () => {
      setDrawState((ds) => {
        if (ds) {
          const dist = Math.hypot(ds.x2 - ds.x1, ds.y2 - ds.y1);
          if (dist > 5) {
            setShapes((prev) => [...prev, { id: nextId(), type: ds.type, x1: ds.x1, y1: ds.y1, x2: ds.x2, y2: ds.y2, color: shapeColor }]);
          }
        }
        return null;
      });
    };
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
  }, [drawState, screenToWorld, shapeColor]);

  useEffect(() => {
    const handleKey = (e) => {
      if (e.key === 'Escape') {
        setActiveTool('select');
        setDrawState(null);
        setSearchOpen(false);
        setReviewQueue(null);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, []);

  useEffect(() => {
    const el = outerRef.current;
    if (!el) return;
    const handleWheelNative = (e) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;
      if (e.ctrlKey || e.metaKey) {
        setViewport((v) => {
          const factor = Math.pow(1.0015, -e.deltaY);
          const newZoom = clamp(v.zoom * factor, MIN_ZOOM, MAX_ZOOM);
          const newPanX = cx - (cx - v.panX) * (newZoom / v.zoom);
          const newPanY = cy - (cy - v.panY) * (newZoom / v.zoom);
          return { panX: newPanX, panY: newPanY, zoom: newZoom };
        });
      } else {
        setViewport((v) => ({ ...v, panX: v.panX - e.deltaX, panY: v.panY - e.deltaY }));
      }
    };
    el.addEventListener('wheel', handleWheelNative, { passive: false });
    return () => el.removeEventListener('wheel', handleWheelNative);
  }, []);

  useEffect(() => {
    const handleGlobalMouseDown = (e) => {
      const target = e.target;
      const insideNoteContent = target.closest && target.closest('.note-content');
      const insideToolbar = formatToolbarRef.current && formatToolbarRef.current.contains(target);
      if (!insideNoteContent && !insideToolbar) {
        setActiveNoteId(null);
      }
    };
    window.addEventListener('mousedown', handleGlobalMouseDown);
    return () => window.removeEventListener('mousedown', handleGlobalMouseDown);
  }, []);

  const handleWorldMouseDown = (e) => {
    if (e.target !== e.currentTarget && e.target !== worldRef.current) return;
    if (['line', 'arrow', 'circle', 'rect', 'triangle'].includes(activeTool)) {
      const world = screenToWorld(e.clientX, e.clientY);
      setDrawState({ type: activeTool, x1: world.x, y1: world.y, x2: world.x, y2: world.y });
    } else {
      setPanState({
        startClientX: e.clientX, startClientY: e.clientY,
        startPanX: viewportRef.current.panX, startPanY: viewportRef.current.panY,
      });
    }
  };

  // Grifar: o aluno liga a ferramenta, escolhe a cor e depois seleciona o texto.
  //
  // O "soltar o mouse" é ouvido no documento inteiro, não no bloco. Quem
  // arrasta para selecionar quase sempre passa do fim da frase e solta fora do
  // bloco — antes, nesse caso, nada acontecia. E vale para qualquer bloco com
  // texto (anotação, flashcard, tabela, texto solto), não só para as notas.
  useEffect(() => {
    if (!ativa || activeTool !== 'highlight') return undefined;

    const grifarSelecao = () => {
      const selecao = window.getSelection();
      if (!selecao || selecao.isCollapsed || !selecao.toString().trim()) return;

      const trecho = selecao.getRangeAt(0);
      const no = trecho.commonAncestorContainer;
      const elemento = no.nodeType === 1 ? no : no.parentElement;
      const editavel = elemento && elemento.closest('[contenteditable="true"]');
      // seleção que atravessa dois blocos, ou fora deste caderno: não mexe
      if (!editavel || !outerRef.current || !outerRef.current.contains(editavel)) return;

      // o execCommand age sobre o elemento com foco; focar pode mexer na seleção
      if (document.activeElement !== editavel) {
        editavel.focus();
        selecao.removeAllRanges();
        selecao.addRange(trecho);
      }
      try {
        document.execCommand('hiliteColor', false, highlightColor);
      } catch (err) {
        try { document.execCommand('backColor', false, highlightColor); } catch (err2) { /* no-op */ }
      }
      // o próprio execCommand dispara o "input" do bloco, que salva o conteúdo
      selecao.collapseToEnd();
    };

    document.addEventListener('mouseup', grifarSelecao);
    return () => document.removeEventListener('mouseup', grifarSelecao);
  }, [ativa, activeTool, highlightColor]);

  const zoomBy = (factor) => {
    const rect = outerRef.current.getBoundingClientRect();
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    setViewport((v) => {
      const newZoom = clamp(v.zoom * factor, MIN_ZOOM, MAX_ZOOM);
      const newPanX = cx - (cx - v.panX) * (newZoom / v.zoom);
      const newPanY = cy - (cy - v.panY) * (newZoom / v.zoom);
      return { panX: newPanX, panY: newPanY, zoom: newZoom };
    });
  };

  const resetView = () => setViewport({ panX: 0, panY: 0, zoom: 1 });
  const selectTool = (tool) => setActiveTool((prev) => (prev === tool ? 'select' : tool));

  const worldCursor = drawState || ['line', 'arrow', 'circle', 'rect', 'triangle'].includes(activeTool)
    ? 'crosshair'
    : (panState ? 'grabbing' : 'grab');

  const minorPx = GRID_MINOR * viewport.zoom;
  const majorPx = GRID_MAJOR * viewport.zoom;
  const gridBg = {
    backgroundColor: '#14161d',
    backgroundImage: [
      'linear-gradient(rgba(232,227,216,0.045) 1px, transparent 1px)',
      'linear-gradient(90deg, rgba(232,227,216,0.045) 1px, transparent 1px)',
      'linear-gradient(rgba(232,227,216,0.09) 1px, transparent 1px)',
      'linear-gradient(90deg, rgba(232,227,216,0.09) 1px, transparent 1px)',
    ].join(', '),
    backgroundSize: `${minorPx}px ${minorPx}px, ${minorPx}px ${minorPx}px, ${majorPx}px ${majorPx}px, ${majorPx}px ${majorPx}px`,
    backgroundPosition: `${viewport.panX}px ${viewport.panY}px, ${viewport.panX}px ${viewport.panY}px, ${viewport.panX}px ${viewport.panY}px, ${viewport.panX}px ${viewport.panY}px`,
  };

  const toolHint = activeTool === 'highlight'
    ? 'Selecione o texto que quer grifar, em qualquer bloco. Ctrl+Z desfaz.'
    : activeTool === 'line' ? 'Clique e arraste no caderno pra desenhar uma linha'
    : activeTool === 'arrow' ? 'Clique e arraste no caderno pra desenhar uma seta'
    : activeTool === 'circle' ? 'Clique e arraste no caderno pra desenhar um círculo'
    : activeTool === 'rect' ? 'Clique e arraste no caderno pra desenhar um retângulo'
    : activeTool === 'triangle' ? 'Clique e arraste no caderno pra desenhar um triângulo'
    : null;

  return (
    <div
      ref={outerRef}
      onMouseDown={handleWorldMouseDown}
      onDragOver={aoArrastarPorCima}
      onDragLeave={(e) => { if (e.currentTarget === e.target) setArrastandoArquivo(false); }}
      onDrop={aoSoltarArquivos}
      style={{
        width: '100%', height: '100vh', minHeight: 600,
        position: 'relative', overflow: 'hidden',
        fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
        ...gridBg,
      }}
    >
      <style>{`
        .note-content:empty:before {
          content: attr(data-placeholder);
          color: rgba(232,227,216,0.32);
          font-style: italic;
          pointer-events: none;
        }
        .note-content mark { border-radius: 2px; padding: 0 1px; color: inherit; }
        .note-content h2 { font-size: 1.35em; font-weight: 700; margin: 4px 0; }
        .note-content h3 { font-size: 1.12em; font-weight: 600; margin: 3px 0; }
        /* o botão "P" (texto normal) cria <p>, que o navegador separa com 1em
           em cima e embaixo; o texto digitado direto no bloco não tem margem */
        .note-content p { margin: 0; }
        .note-content hr { border: none; border-top: 1px solid rgba(232,227,216,0.25); margin: 8px 0; }
        .note-content b, .note-content strong { font-weight: 700; }
        .note-content i, .note-content em { font-style: italic; }
        .caderno-btn:hover { background: rgba(232,227,216,0.08); }
        .flip-card-inner { transition: transform 0.6s; transform-style: preserve-3d; }
        .flip-card-face { backface-visibility: hidden; -webkit-backface-visibility: hidden; }
        .note-content-floating:empty:before { content: attr(data-placeholder); color: rgba(232,227,216,0.3); font-style: italic; }
        .floating-text-wrap:hover .floating-text-handle, .floating-text-wrap:hover .floating-text-delete { opacity: 1; }
        ${CSS_LINHA_DO_TEMPO}
      `}</style>

      <div style={{
        // max-content: com left 50% o "espaço disponível" seria só meia tela, e a
        // barra quebrava em duas linhas mesmo cabendo numa. A folga dos lados é
        // a largura do botão de voltar (medida por ele, ver BotaoVoltar), igual
        // dos dois lados porque a barra é centrada.
        position: 'absolute', top: 20, left: '50%', transform: 'translateX(-50%)', zIndex: 1000, width: 'max-content', boxSizing: 'border-box',
        display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap', maxWidth: 'calc(100% - 2 * var(--folga-voltar, 150px))', justifyContent: 'center',
        background: 'rgba(29, 32, 41, 0.9)', backdropFilter: 'blur(12px)',
        border: '1px solid rgba(232,227,216,0.1)', borderRadius: 14, padding: '7px 9px',
        boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
      }}>
        <button className="caderno-btn" onClick={() => addNote('text')} style={toolBtnStyle(false)}>
          <FileText size={15} /><span>Texto</span>
        </button>
        <button className="caderno-btn" onClick={() => addNote('sticky')} style={toolBtnStyle(false)}>
          <StickyNote size={15} /><span>Anotação</span>
        </button>
        <button className="caderno-btn" onClick={() => addNote('table')} style={toolBtnStyle(false)}>
          <LayoutGrid size={15} /><span>Tabela</span>
        </button>
        <button className="caderno-btn" onClick={() => addNote('flashcard')} style={toolBtnStyle(false)}>
          <Layers size={15} /><span>Flashcard</span>
        </button>
        <button className="caderno-btn" onClick={() => addNote('timeline')} title="Linha do tempo: passe o mouse na linha e clique para anotar" style={toolBtnStyle(false)}>
          <LinhaTempo size={15} /><span>Linha do tempo</span>
        </button>
        <button className="caderno-btn" onClick={() => setPainelIA(true)} title="Gerar flashcards com IA" style={toolBtnStyle(painelIA)}>
          <Sparkles size={15} /><span>IA</span>
        </button>
        <button className="caderno-btn" onClick={() => inputPdfRef.current && inputPdfRef.current.click()} title="Importar PDF (ou arraste o arquivo para o caderno)" style={toolBtnStyle(false)}>
          <FileUp size={15} /><span>PDF</span>
        </button>
        <input
          ref={inputPdfRef}
          type="file"
          accept="application/pdf,.pdf"
          multiple
          onChange={aoEscolherPdfs}
          style={{ display: 'none' }}
        />

        <div style={{ width: 1, height: 22, background: 'rgba(232,227,216,0.12)', margin: '0 2px' }} />

        <button className="caderno-btn" onClick={startReview} title="Revisar flashcards" style={toolBtnStyle(false)}>
          <Brain size={15} /><span>Revisar</span>
        </button>
        <button className="caderno-btn" onClick={() => setSearchOpen((v) => !v)} title="Pesquisar" style={toolBtnStyle(searchOpen)}>
          <Search size={15} />
        </button>
        <button className="caderno-btn" onClick={() => setHistoryOpen(true)} title="Histórico e recuperação" style={toolBtnStyle(historyOpen)}>
          <History size={15} />
        </button>

        <div style={{ width: 1, height: 22, background: 'rgba(232,227,216,0.12)', margin: '0 2px' }} />

        <button className="caderno-btn" onClick={() => selectTool('highlight')} style={toolBtnStyle(activeTool === 'highlight')}>
          <Highlighter size={15} /><span>Grifar</span>
        </button>
        {activeTool === 'highlight' && (
          <div style={{ display: 'flex', gap: 5, marginLeft: 2 }}>
            {HIGHLIGHT_COLORS.map((c) => (
              <button key={c.value} onClick={() => setHighlightColor(c.value)} title={c.name} style={swatchStyle(c.value, highlightColor === c.value)} />
            ))}
          </div>
        )}

        <div style={{ width: 1, height: 22, background: 'rgba(232,227,216,0.12)', margin: '0 2px' }} />

        <button className="caderno-btn" onClick={() => selectTool('line')} title="Linha" style={toolBtnStyle(activeTool === 'line')}>
          <Slash size={15} />
        </button>
        <button className="caderno-btn" onClick={() => selectTool('arrow')} title="Seta" style={toolBtnStyle(activeTool === 'arrow')}>
          <ArrowUpRight size={15} />
        </button>
        <button className="caderno-btn" onClick={() => selectTool('circle')} title="Círculo" style={toolBtnStyle(activeTool === 'circle')}>
          <Circle size={15} />
        </button>
        <button className="caderno-btn" onClick={() => selectTool('rect')} title="Retângulo" style={toolBtnStyle(activeTool === 'rect')}>
          <Square size={15} />
        </button>
        <button className="caderno-btn" onClick={() => selectTool('triangle')} title="Triângulo" style={toolBtnStyle(activeTool === 'triangle')}>
          <Triangle size={15} />
        </button>
        {['line', 'arrow', 'circle', 'rect', 'triangle'].includes(activeTool) && (
          <div style={{ display: 'flex', gap: 5, marginLeft: 2 }}>
            {SHAPE_COLORS.map((c) => (
              <button key={c} onClick={() => setShapeColor(c)} title={c} style={swatchStyle(c, shapeColor === c)} />
            ))}
          </div>
        )}

        <div style={{ width: 1, height: 22, background: 'rgba(232,227,216,0.12)', margin: '0 2px' }} />

        <button className="caderno-btn" onClick={() => addNote('floating')} title="Texto flutuante (sem bloco)" style={toolBtnStyle(false)}>
          <Type size={15} />
        </button>
      </div>

      {toolHint && (
        <div style={{
          position: 'absolute', top: 62, left: '50%', transform: 'translateX(-50%)',
          fontSize: 12, color: 'rgba(232,227,216,0.45)', fontStyle: 'italic', zIndex: 999, whiteSpace: 'nowrap',
        }}>
          {toolHint}
        </div>
      )}

      {searchOpen && (
        <div style={{
          position: 'absolute', top: 68, left: '50%', transform: 'translateX(-50%)', zIndex: 1001,
          width: 280, background: 'rgba(29,32,41,0.96)', backdropFilter: 'blur(12px)',
          border: '1px solid rgba(232,227,216,0.12)', borderRadius: 12, padding: 10,
          boxShadow: '0 12px 32px rgba(0,0,0,0.45)',
        }}>
          <input
            autoFocus
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Pesquisar no caderno..."
            style={{
              width: '100%', background: 'rgba(232,227,216,0.06)', border: '1px solid rgba(232,227,216,0.12)',
              borderRadius: 8, padding: '7px 10px', color: '#ece7db', fontSize: 13, outline: 'none', boxSizing: 'border-box',
            }}
          />
          {searchQuery.trim() && (
            <div style={{ marginTop: 8, maxHeight: 220, overflowY: 'auto' }}>
              {searchResults.length === 0 ? (
                <div style={{ color: 'rgba(232,227,216,0.4)', fontSize: 12.5, padding: '6px 4px' }}>Nada encontrado</div>
              ) : (
                searchResults.map((n) => {
                  const label = n.type === 'table' ? 'Tabela' : n.type === 'flashcard' ? 'Flashcard' : n.type === 'sticky' ? 'Anotação' : n.type === 'timeline' ? 'Linha do tempo' : 'Texto';
                  const snippetSource = n.type === 'flashcard'
                    ? `${stripHtml(n.front)} ${stripHtml(n.back)}`
                    : n.type === 'table' ? Object.values(n.cellContent || {}).join(' ')
                    : n.type === 'timeline' ? textoDaLinhaDoTempo(n, stripHtml).replace(/^Linha do tempo:?\s*/, '')
                    : stripHtml(n.content);
                  return (
                    <button
                      key={n.id}
                      onClick={() => goToNote(n)}
                      style={{ display: 'block', width: '100%', textAlign: 'left', background: 'transparent', border: 'none', borderRadius: 8, padding: '7px 8px', cursor: 'pointer', marginBottom: 2 }}
                      onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(232,227,216,0.06)'; }}
                      onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
                    >
                      <div style={{ fontSize: 10.5, color: '#d9a55c', textTransform: 'uppercase', letterSpacing: 0.4 }}>{label}</div>
                      <div style={{ fontSize: 13, color: '#ece7db', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {snippetSource.slice(0, 60) || '(vazio)'}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          )}
          <button
            onClick={() => { setSearchOpen(false); onBuscaGlobal(searchQuery); }}
            style={{
              display: 'flex', alignItems: 'center', gap: 6, width: '100%', marginTop: 8, padding: '7px 8px',
              background: 'transparent', border: 'none', borderTop: '1px solid rgba(232,227,216,0.08)',
              color: 'rgba(232,227,216,0.55)', fontSize: 12, cursor: 'pointer', textAlign: 'left',
            }}
          >
            <Sparkles size={12} /> Buscar em todos os cadernos ou perguntar à IA
          </button>
        </div>
      )}

      {(() => {
        const active = notes.find((n) => n.id === activeNoteId && (n.type === 'text' || n.type === 'sticky'));
        if (!active) return null;
        const screenX = active.x * viewport.zoom + viewport.panX;
        const screenY = active.y * viewport.zoom + viewport.panY;
        return (
          <div
            ref={formatToolbarRef}
            onMouseDown={(e) => e.preventDefault()}
            style={{
              position: 'absolute', left: screenX, top: Math.max(4, screenY - 38), zIndex: 1002,
              display: 'flex', alignItems: 'center', gap: 3,
              background: 'rgba(29,32,41,0.95)', backdropFilter: 'blur(10px)',
              border: '1px solid rgba(232,227,216,0.12)', borderRadius: 9, padding: '4px 6px',
              boxShadow: '0 8px 20px rgba(0,0,0,0.4)',
            }}
          >
            <button onMouseDown={(e) => e.preventDefault()} onClick={() => applyFormat('bold')} style={miniToolBtn} title="Negrito"><Bold size={12} /></button>
            <button onMouseDown={(e) => e.preventDefault()} onClick={() => applyFormat('italic')} style={miniToolBtn} title="Itálico"><Italic size={12} /></button>
            <div style={{ width: 1, height: 16, background: 'rgba(232,227,216,0.15)' }} />
            <button onMouseDown={(e) => e.preventDefault()} onClick={() => applyFormat('formatBlock', 'h2')} style={{ ...miniToolBtn, fontSize: 10, fontWeight: 700 }} title="Título">T1</button>
            <button onMouseDown={(e) => e.preventDefault()} onClick={() => applyFormat('formatBlock', 'h3')} style={{ ...miniToolBtn, fontSize: 10, fontWeight: 700 }} title="Subtítulo">T2</button>
            <button onMouseDown={(e) => e.preventDefault()} onClick={() => applyFormat('formatBlock', 'p')} style={{ ...miniToolBtn, fontSize: 10 }} title="Texto normal">P</button>
            <div style={{ width: 1, height: 16, background: 'rgba(232,227,216,0.15)' }} />
            <button onMouseDown={(e) => e.preventDefault()} onClick={() => applyFormat('insertHorizontalRule')} style={miniToolBtn} title="Linha divisória"><Minus size={12} /></button>
            <div style={{ width: 1, height: 16, background: 'rgba(232,227,216,0.15)' }} />
            {TEXT_COLORS.map((c) => (
              <button
                key={c}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => applyFormat('foreColor', c)}
                style={{ width: 14, height: 14, borderRadius: '50%', background: c, border: '1px solid rgba(255,255,255,0.25)', cursor: 'pointer', padding: 0 }}
                title="Cor do texto"
              />
            ))}
          </div>
        );
      })()}

      <div style={{
        position: 'absolute', bottom: 20, right: 20, zIndex: 1000,
        display: 'flex', alignItems: 'center', gap: 2,
        background: 'rgba(29, 32, 41, 0.9)', backdropFilter: 'blur(12px)',
        border: '1px solid rgba(232,227,216,0.1)', borderRadius: 12, padding: '6px 8px',
        boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
      }}>
        <button className="caderno-btn" onClick={() => zoomBy(0.85)} style={{ ...toolBtnStyle(false), padding: '4px 9px', fontSize: 15 }}>−</button>
        <span style={{ fontSize: 11.5, color: 'rgba(232,227,216,0.7)', minWidth: 36, textAlign: 'center' }}>
          {Math.round(viewport.zoom * 100)}%
        </span>
        <button className="caderno-btn" onClick={() => zoomBy(1 / 0.85)} style={{ ...toolBtnStyle(false), padding: '4px 9px', fontSize: 15 }}>+</button>
        <div style={{ width: 1, height: 18, background: 'rgba(232,227,216,0.15)', margin: '0 3px' }} />
        <button className="caderno-btn" onClick={resetView} title="Centralizar visão" style={{ ...toolBtnStyle(false), padding: '5px 7px' }}>
          <Maximize size={13} />
        </button>
      </div>

      {notes.length === 0 && (
        <div style={{
          position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)',
          textAlign: 'center', color: '#5f6270', fontFamily: "Georgia, 'Iowan Old Style', serif",
          fontStyle: 'italic', pointerEvents: 'none', zIndex: 1,
        }}>
          <div style={{ fontSize: 18, marginBottom: 6 }}>Seu caderno está em branco</div>
          <div style={{ fontSize: 13, opacity: 0.8 }}>Use os botões acima pra criar sua primeira nota</div>
        </div>
      )}

      <div
        ref={worldRef}
        style={{
          position: 'absolute', inset: 0,
          transform: `translate(${viewport.panX}px, ${viewport.panY}px) scale(${viewport.zoom})`,
          transformOrigin: '0 0',
          cursor: worldCursor,
        }}
      >
        <svg style={{ position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', overflow: 'visible', pointerEvents: 'none' }}>
          <defs>
            {SHAPE_COLORS.map((color) => (
              <marker key={color} id={`arrow-${color.replace('#', '')}`} markerWidth="8" markerHeight="8" refX="6" refY="4" orient="auto">
                <path d="M0,0 L8,4 L0,8 Z" fill={color} />
              </marker>
            ))}
          </defs>
          {shapes.map((shape) => (
            <ShapeEl key={shape.id} shape={shape} onDelete={deleteShape} />
          ))}
          {drawState && <ShapeEl shape={{ ...drawState, color: shapeColor }} preview />}
        </svg>

        {notes.map((note) => (
          note.type === 'timeline' ? (
            <LinhaDoTempo
              key={note.id}
              note={note}
              isDragging={dragState?.id === note.id}
              isSearchHit={searchHighlightId === note.id}
              onDragStart={handleNoteDragStart}
              onDelete={deleteNote}
              onFocusNote={bringToFront}
              onAtualizar={atualizarNota}
            />
          ) : note.type === 'pdf' ? (
            <PdfCard
              key={note.id}
              note={note}
              isDragging={dragState?.id === note.id}
              onDragStart={handleNoteDragStart}
              onDelete={deleteNote}
              onAbrir={setPdfAberto}
            />
          ) : note.type === 'table' ? (
            <TableNote
              key={note.id}
              note={note}
              isDragging={dragState?.id === note.id}
              isSearchHit={searchHighlightId === note.id}
              onDragStart={handleNoteDragStart}
              onDelete={deleteNote}
              onFocusNote={handleNoteFocus}
              onAddRow={addTableRow}
              onRemoveRow={removeTableRow}
              onAddCol={addTableCol}
              onRemoveCol={removeTableCol}
              onCellInput={updateCellContent}
            />
          ) : note.type === 'flashcard' ? (
            <FlashcardNote
              key={note.id}
              note={note}
              isDragging={dragState?.id === note.id}
              isSearchHit={searchHighlightId === note.id}
              onDragStart={handleNoteDragStart}
              onDelete={deleteNote}
              onFocusNote={handleNoteFocus}
              onFlip={flipFlashcard}
              onSideInput={updateFlashcardSide}
              onSetDifficulty={setFlashcardDifficulty}
            />
          ) : note.type === 'floating' ? (
            <FloatingText
              key={note.id}
              note={note}
              isDragging={dragState?.id === note.id}
              onDragStart={handleNoteDragStart}
              onDelete={deleteNote}
              onContentInput={updateContent}
              onFocusNote={handleNoteFocus}
            />
          ) : (
            <NoteCard
              key={note.id}
              note={note}
              isDragging={dragState?.id === note.id}
              isAttachTarget={attachHoverId === note.id}
              isSearchHit={searchHighlightId === note.id}
              onDragStart={handleNoteDragStart}
              onDelete={deleteNote}
              onContentInput={updateContent}
              onFocusNote={handleNoteFocus}
              onNameChange={updateNoteName}
            />
          )
        ))}
      </div>

      {reviewQueue !== null && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 2000,
          background: 'rgba(10,11,15,0.92)', backdropFilter: 'blur(4px)',
          display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
          fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
        }}>
          {reviewQueue.length === 0 ? (
            <div style={{ textAlign: 'center', color: '#ece7db' }}>
              <div style={{ fontSize: 18, marginBottom: 12 }}>Nenhum flashcard pra revisar agora</div>
              <button onClick={() => setReviewQueue(null)} style={{ ...toolBtnStyle(false), background: 'rgba(232,227,216,0.1)', padding: '8px 18px' }}>Fechar</button>
            </div>
          ) : (() => {
            const card = notes.find((n) => n.id === reviewQueue[reviewIndex]);
            if (!card) return null;
            return (
              <>
                <div style={{ color: 'rgba(232,227,216,0.5)', fontSize: 13, marginBottom: 16 }}>
                  Cartão {reviewIndex + 1} de {reviewQueue.length}
                </div>
                <div style={{ perspective: 1200, width: 340 }}>
                  <div className="flip-card-inner" style={{ position: 'relative', width: '100%', height: 220, transform: reviewShowBack ? 'rotateY(180deg)' : 'rotateY(0deg)' }}>
                    <div className="flip-card-face" style={{ position: 'absolute', inset: 0, background: '#232030', border: '1px solid rgba(232,227,216,0.15)', borderRadius: 14, padding: 24, display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', boxShadow: '0 20px 50px rgba(0,0,0,0.5)' }}>
                      <div className="note-content" style={{ color: '#ece7db', fontSize: 17, lineHeight: 1.5 }} dangerouslySetInnerHTML={{ __html: card.front || '<span style="opacity:0.4">(sem pergunta)</span>' }} />
                    </div>
                    <div className="flip-card-face" style={{ position: 'absolute', inset: 0, background: '#2a2436', border: '1px solid rgba(217,165,92,0.25)', borderRadius: 14, padding: 24, display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', transform: 'rotateY(180deg)', boxShadow: '0 20px 50px rgba(0,0,0,0.5)' }}>
                      <div className="note-content" style={{ color: '#ece7db', fontSize: 17, lineHeight: 1.5 }} dangerouslySetInnerHTML={{ __html: card.back || '<span style="opacity:0.4">(sem resposta)</span>' }} />
                      {card.ia && card.ia.fonte && (
                        <button
                          onClick={() => abrirLink(card.ia.fonte)}
                          style={{ position: 'absolute', bottom: 12, left: 0, right: 0, margin: '0 auto', width: 'fit-content', display: 'flex', alignItems: 'center', gap: 4, background: 'none', border: 'none', color: '#d9a55c', fontSize: 11.5, cursor: 'pointer' }}
                        >
                          <ExternalLink size={11} /> fonte: {dominio(card.ia.fonte)}
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {!reviewShowBack ? (
                  <button onClick={() => setReviewShowBack(true)} style={{ ...toolBtnStyle(false), background: 'rgba(232,227,216,0.12)', padding: '10px 24px', marginTop: 24, fontSize: 14 }}>
                    Virar cartão
                  </button>
                ) : (
                  <div style={{ display: 'flex', gap: 8, marginTop: 24 }}>
                    <button onClick={() => rateCurrentReviewCard('again')} style={{ ...toolBtnStyle(false), background: 'rgba(214,130,140,0.18)', color: '#d6828c', padding: '9px 16px' }}>Errei</button>
                    <button onClick={() => rateCurrentReviewCard('hard')} style={{ ...toolBtnStyle(false), background: 'rgba(217,165,92,0.15)', color: '#d9a55c', padding: '9px 16px' }}>Difícil</button>
                    <button onClick={() => rateCurrentReviewCard('good')} style={{ ...toolBtnStyle(false), background: 'rgba(142,191,122,0.15)', color: '#8ebf7a', padding: '9px 16px' }}>Bom</button>
                    <button onClick={() => rateCurrentReviewCard('easy')} style={{ ...toolBtnStyle(false), background: 'rgba(122,162,191,0.15)', color: '#7aa2bf', padding: '9px 16px' }}>Fácil</button>
                  </div>
                )}
                <button onClick={() => setReviewQueue(null)} style={{ background: 'transparent', border: 'none', color: 'rgba(232,227,216,0.4)', fontSize: 12, marginTop: 20, cursor: 'pointer' }}>
                  Encerrar revisão
                </button>
              </>
            );
          })()}
        </div>
      )}

      {historyOpen && (
        <HistoryPanel docKey={docKey} onClose={() => setHistoryOpen(false)} onRestore={restoreSnapshot} />
      )}

      {painelIA && (
        <PainelIA
          notes={notes}
          materiaNome={materiaNome}
          onAdicionar={adicionarCartoesIA}
          onFechar={() => setPainelIA(false)}
        />
      )}

      {(arrastandoArquivo || importando) && (
        <div style={{
          position: 'absolute', inset: 0, zIndex: 2400, pointerEvents: 'none',
          background: 'rgba(16,18,24,0.6)', border: '2px dashed rgba(217,165,92,0.5)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          color: '#d9a55c', fontSize: 15,
        }}>
          {importando ? `Importando ${importando}...` : 'Solte o PDF aqui'}
        </div>
      )}

      {avisoArquivo && (
        <div
          onClick={() => setAvisoArquivo(null)}
          style={{
            position: 'absolute', bottom: 22, left: '50%', transform: 'translateX(-50%)', zIndex: 2500,
            background: 'rgba(214,130,140,0.16)', border: '1px solid rgba(214,130,140,0.4)',
            borderRadius: 10, padding: '9px 14px', color: '#d6828c', fontSize: 12.5, cursor: 'pointer',
          }}
        >
          {avisoArquivo}
        </div>
      )}

      {pdfAberto !== null && (() => {
        const note = notes.find((n) => n.id === pdfAberto);
        if (!note) return null;
        return (
          <PdfViewer
            note={note}
            onFechar={() => setPdfAberto(null)}
            onAnotacoes={(anotacoes) => atualizarAnotacoes(note.id, anotacoes)}
          />
        );
      })()}
    </div>
  );
}

function CadernoCover({ name, count }) {
  return (
    <div style={{
      width: 210, height: 280, borderRadius: 16,
      background: '#1a1c24',
      backgroundImage: 'linear-gradient(rgba(232,227,216,0.04) 1px, transparent 1px), linear-gradient(90deg, rgba(232,227,216,0.04) 1px, transparent 1px)',
      backgroundSize: '20px 20px',
      border: '1px solid rgba(232,227,216,0.12)',
      boxShadow: '0 24px 60px rgba(0,0,0,0.55)',
      display: 'flex', flexDirection: 'column', justifyContent: 'flex-end',
      padding: 22, position: 'relative', overflow: 'hidden', boxSizing: 'border-box',
    }}>
      <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 9, background: 'linear-gradient(180deg, #d9a55c, #a9773f)' }} />
      <div style={{ fontSize: 21, fontWeight: 700, color: '#ece7db', fontFamily: "Georgia, 'Iowan Old Style', serif", lineHeight: 1.25, wordBreak: 'break-word' }}>
        {name}
      </div>
      <div style={{ fontSize: 12, color: 'rgba(232,227,216,0.45)', marginTop: 8 }}>
        {count} {count === 1 ? 'matéria' : 'matérias'}
      </div>
    </div>
  );
}

function AddCover({ label }) {
  return (
    <div style={{
      width: 210, height: 280, borderRadius: 16,
      border: '2px dashed rgba(232,227,216,0.18)',
      display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
      gap: 8, color: 'rgba(232,227,216,0.4)', boxSizing: 'border-box',
    }}>
      <Plus size={28} />
      <div style={{ fontSize: 13 }}>{label}</div>
    </div>
  );
}

function HomeScreen({ cadernos, onOpen, onCreate, onDelete, onLogout, onOpenPlanner, onOpenDashboard, onOpenBusca, onOpenProva }) {
  const [index, setIndex] = useState(cadernos.length > 0 ? cadernos.length - 1 : 0);
  const [dragX, setDragX] = useState(null);
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const [manageMode, setManageMode] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [showBugReport, setShowBugReport] = useState(false);
  const startXRef = useRef(0);

  const total = cadernos.length + 1;
  const clampedIndex = clamp(index, 0, total - 1);

  useEffect(() => {
    if (dragX === null) return;
    const handleMove = (e) => setDragX(e.clientX - startXRef.current);
    const handleUp = () => {
      setDragX((d) => {
        if (d !== null) {
          if (d < -60) setIndex((i) => clamp(i + 1, 0, total - 1));
          else if (d > 60) setIndex((i) => clamp(i - 1, 0, total - 1));
        }
        return null;
      });
    };
    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);
    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
  }, [dragX, total]);

  const handleMouseDown = (e) => {
    startXRef.current = e.clientX;
    setDragX(0);
  };

  const handleCardClick = (i) => {
    if (dragX !== null && Math.abs(dragX) > 8) return;
    if (i === clampedIndex) {
      if (manageMode) return;
      if (i === cadernos.length) setShowCreate(true);
      else onOpen(cadernos[i].id);
    } else {
      setIndex(i);
    }
  };

  const handleDeleteClick = (id) => {
    if (confirmDeleteId === id) {
      onDelete(id);
      setConfirmDeleteId(null);
    } else {
      setConfirmDeleteId(id);
    }
  };

  return (
    <div
      onMouseDown={handleMouseDown}
      style={{
        width: '100%', height: '100vh', position: 'relative', overflow: 'hidden',
        backgroundColor: '#101218',
        backgroundImage: 'linear-gradient(rgba(232,227,216,0.035) 1px, transparent 1px), linear-gradient(90deg, rgba(232,227,216,0.035) 1px, transparent 1px)',
        backgroundSize: '26px 26px',
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
        fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
        cursor: dragX !== null ? 'grabbing' : 'grab',
      }}
    >
      {/* Em janela estreita estes botões corriam por baixo do "Gerenciar", no
          canto oposto. Quebram em linhas e param antes da faixa dele. */}
      <div style={{
        position: 'fixed', top: 20, left: 20, zIndex: 500,
        display: 'flex', gap: 8, flexWrap: 'wrap', maxWidth: 'calc(100% - 170px)',
      }}>
        <button
          onMouseDown={(e) => e.stopPropagation()}
          onClick={onLogout}
          title="Sair da conta"
          style={{
            display: 'flex', alignItems: 'center', gap: 6,
            background: 'rgba(29,32,41,0.85)', color: 'rgba(232,227,216,0.5)',
            border: '1px solid rgba(232,227,216,0.12)', borderRadius: 10, padding: '8px 14px',
            cursor: 'pointer', fontSize: 12.5,
          }}
        >
          <LogOut size={14} /> Sair
        </button>
        <button
          onMouseDown={(e) => e.stopPropagation()}
          onClick={onOpenPlanner}
          title="Provas, trabalhos, metas e rotina de estudo"
          style={{
            display: 'flex', alignItems: 'center', gap: 6,
            background: 'rgba(29,32,41,0.85)', color: 'rgba(232,227,216,0.6)',
            border: '1px solid rgba(232,227,216,0.12)', borderRadius: 10, padding: '8px 14px',
            cursor: 'pointer', fontSize: 12.5,
          }}
        >
          <Calendar size={14} /> Planner
        </button>
        <button
          onMouseDown={(e) => e.stopPropagation()}
          onClick={onOpenDashboard}
          title="Seu tempo de estudo, acertos e sequência"
          style={{
            display: 'flex', alignItems: 'center', gap: 6,
            background: 'rgba(29,32,41,0.85)', color: 'rgba(232,227,216,0.6)',
            border: '1px solid rgba(232,227,216,0.12)', borderRadius: 10, padding: '8px 14px',
            cursor: 'pointer', fontSize: 12.5,
          }}
        >
          <Star size={14} /> Desempenho
        </button>
        <button
          onMouseDown={(e) => e.stopPropagation()}
          onClick={onOpenBusca}
          title="Buscar em todos os cadernos, ou perguntar à IA (Ctrl+K)"
          style={{
            display: 'flex', alignItems: 'center', gap: 6,
            background: 'rgba(29,32,41,0.85)', color: 'rgba(232,227,216,0.6)',
            border: '1px solid rgba(232,227,216,0.12)', borderRadius: 10, padding: '8px 14px',
            cursor: 'pointer', fontSize: 12.5,
          }}
        >
          <Search size={14} /> Buscar
        </button>
        <button
          onMouseDown={(e) => e.stopPropagation()}
          onClick={onOpenProva}
          title="A IA monta uma prova com o seu material, com cronômetro e nota"
          style={{
            display: 'flex', alignItems: 'center', gap: 6,
            background: 'rgba(29,32,41,0.85)', color: 'rgba(232,227,216,0.6)',
            border: '1px solid rgba(232,227,216,0.12)', borderRadius: 10, padding: '8px 14px',
            cursor: 'pointer', fontSize: 12.5,
          }}
        >
          <Prancheta size={14} /> Prova
        </button>
      </div>

      <button
        onMouseDown={(e) => e.stopPropagation()}
        onClick={() => setShowBugReport(true)}
        title="Achou algum problema? Conte pra gente"
        style={{
          position: 'fixed', bottom: 20, left: 20, zIndex: 500,
          display: 'flex', alignItems: 'center', gap: 6,
          background: 'rgba(29,32,41,0.85)', color: 'rgba(232,227,216,0.5)',
          border: '1px solid rgba(232,227,216,0.12)', borderRadius: 10, padding: '8px 14px',
          cursor: 'pointer', fontSize: 12.5,
        }}
      >
        <Bug size={14} /> Reportar bug
      </button>

      <div style={{
        position: 'fixed', bottom: 24, left: 152, zIndex: 500,
        color: 'rgba(232,227,216,0.22)', fontSize: 11, pointerEvents: 'none',
      }}>
        v{VERSAO}
      </div>

      {showBugReport && <BugReportModal onClose={() => setShowBugReport(false)} />}

      {cadernos.length > 0 && (
        <button
          onMouseDown={(e) => e.stopPropagation()}
          onClick={() => { setManageMode((v) => !v); setConfirmDeleteId(null); }}
          style={{
            position: 'fixed', top: 20, right: 20, zIndex: 500,
            display: 'flex', alignItems: 'center', gap: 6,
            background: manageMode ? 'rgba(217,165,92,0.18)' : 'rgba(29,32,41,0.85)',
            color: manageMode ? '#d9a55c' : 'rgba(232,227,216,0.6)',
            border: '1px solid rgba(232,227,216,0.12)', borderRadius: 10, padding: '8px 14px',
            cursor: 'pointer', fontSize: 12.5,
          }}
        >
          {manageMode ? 'Concluído' : <><Settings2 size={14} /> Gerenciar</>}
        </button>
      )}

      <div style={{ fontSize: 13, letterSpacing: 2, textTransform: 'uppercase', color: 'rgba(232,227,216,0.35)', marginBottom: 28 }}>
        Meus Cadernos
      </div>

      <div style={{ position: 'relative', width: '100%', height: 300 }}>
        {Array.from({ length: total }).map((_, i) => {
          const offset = i - clampedIndex;
          if (Math.abs(offset) > 3) return null;
          const drag = dragX || 0;
          const scale = offset === 0 ? 1 : Math.max(0.62, 1 - Math.abs(offset) * 0.17);
          const opacity = offset === 0 ? 1 : Math.max(0.18, 1 - Math.abs(offset) * 0.32);
          const isAddCard = i === cadernos.length;
          return (
            <div
              key={isAddCard ? '__add__' : cadernos[i].id}
              onClick={() => handleCardClick(i)}
              style={{
                position: 'absolute', left: '50%', top: '50%',
                transform: `translate(-50%, -50%) translateX(${offset * 230 + drag}px) scale(${scale})`,
                opacity, zIndex: 100 - Math.abs(offset),
                transition: dragX !== null ? 'none' : 'transform 0.45s cubic-bezier(0.22,1,0.36,1), opacity 0.45s ease',
                cursor: 'pointer',
              }}
            >
              {isAddCard ? <AddCover label="Novo caderno" /> : (
                <div style={{ position: 'relative' }}>
                  <CadernoCover name={cadernos[i].name} count={cadernos[i].materias.length} />
                  {manageMode && offset === 0 && (
                    <button
                      onClick={(e) => { e.stopPropagation(); handleDeleteClick(cadernos[i].id); }}
                      title={confirmDeleteId === cadernos[i].id ? 'Clique de novo pra confirmar' : 'Apagar caderno'}
                      style={{
                        position: 'absolute', top: 10, right: 10, zIndex: 10,
                        background: confirmDeleteId === cadernos[i].id ? '#d6828c' : 'rgba(10,11,15,0.75)',
                        border: 'none', borderRadius: '50%', width: 32, height: 32,
                        display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: '#fff',
                      }}
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div style={{ display: 'flex', gap: 6, marginTop: 28 }}>
        {Array.from({ length: total }).map((_, i) => (
          <div key={i} style={{ width: i === clampedIndex ? 18 : 6, height: 6, borderRadius: 3, background: i === clampedIndex ? '#d9a55c' : 'rgba(232,227,216,0.2)', transition: 'all 0.3s ease' }} />
        ))}
      </div>

      {showCreate && (
        <div
          onMouseDown={(e) => e.stopPropagation()}
          style={{ position: 'fixed', inset: 0, zIndex: 3000, background: 'rgba(10,11,15,0.85)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
        >
          <div style={{ background: '#1d2029', border: '1px solid rgba(232,227,216,0.12)', borderRadius: 16, padding: 28, width: 320, boxShadow: '0 24px 60px rgba(0,0,0,0.5)' }}>
            <div style={{ color: '#ece7db', fontSize: 16, marginBottom: 14, fontFamily: "Georgia, serif" }}>Novo caderno</div>
            <input
              autoFocus
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && newName.trim()) { onCreate(newName.trim()); setNewName(''); setShowCreate(false); } }}
              placeholder="Ex: Concurso, Faculdade..."
              style={{ width: '100%', background: 'rgba(232,227,216,0.06)', border: '1px solid rgba(232,227,216,0.15)', borderRadius: 9, padding: '9px 12px', color: '#ece7db', fontSize: 14, outline: 'none', boxSizing: 'border-box', marginBottom: 16 }}
            />
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button onClick={() => { setShowCreate(false); setNewName(''); }} style={{ background: 'transparent', border: 'none', color: 'rgba(232,227,216,0.5)', cursor: 'pointer', padding: '8px 14px', fontSize: 13 }}>Cancelar</button>
              <button
                onClick={() => { if (newName.trim()) { onCreate(newName.trim()); setNewName(''); setShowCreate(false); } }}
                style={{ background: 'rgba(217,165,92,0.18)', color: '#d9a55c', border: 'none', borderRadius: 8, cursor: 'pointer', padding: '8px 16px', fontSize: 13, fontWeight: 600 }}
              >
                Criar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function MateriasScreen({ caderno, onOpen, onCreate, onBack, onDelete }) {
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const [manageMode, setManageMode] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  if (!caderno) return null;

  const handleDeleteClick = (id) => {
    if (confirmDeleteId === id) {
      onDelete(id);
      setConfirmDeleteId(null);
    } else {
      setConfirmDeleteId(id);
    }
  };

  return (
    <div style={{
      width: '100%', height: '100vh', overflowY: 'auto', boxSizing: 'border-box',
      backgroundColor: '#101218',
      backgroundImage: 'linear-gradient(rgba(232,227,216,0.035) 1px, transparent 1px), linear-gradient(90deg, rgba(232,227,216,0.035) 1px, transparent 1px)',
      backgroundSize: '26px 26px',
      fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
      padding: '70px 40px 40px',
    }}>
      <button
        onClick={onBack}
        style={{
          position: 'fixed', top: 16, left: 16, zIndex: 10,
          display: 'flex', alignItems: 'center', gap: 6,
          background: 'rgba(29,32,41,0.9)', backdropFilter: 'blur(10px)',
          border: '1px solid rgba(232,227,216,0.12)', borderRadius: 10, padding: '8px 14px',
          color: '#ece7db', cursor: 'pointer', fontSize: 13,
        }}
      >
        <ChevronLeft size={15} /> Cadernos
      </button>

      {caderno.materias.length > 0 && (
        <button
          onClick={() => { setManageMode((v) => !v); setConfirmDeleteId(null); }}
          style={{
            position: 'fixed', top: 16, right: 20, zIndex: 10,
            display: 'flex', alignItems: 'center', gap: 6,
            background: manageMode ? 'rgba(217,165,92,0.18)' : 'rgba(29,32,41,0.9)',
            color: manageMode ? '#d9a55c' : 'rgba(232,227,216,0.6)',
            border: '1px solid rgba(232,227,216,0.12)', borderRadius: 10, padding: '8px 14px',
            cursor: 'pointer', fontSize: 12.5,
          }}
        >
          {manageMode ? 'Concluído' : <><Settings2 size={14} /> Gerenciar</>}
        </button>
      )}

      <div style={{ fontSize: 26, fontWeight: 700, color: '#ece7db', fontFamily: "Georgia, 'Iowan Old Style', serif", marginBottom: 4 }}>
        {caderno.name}
      </div>
      <div style={{ fontSize: 13, color: 'rgba(232,227,216,0.4)', marginBottom: 32 }}>
        {caderno.materias.length} {caderno.materias.length === 1 ? 'matéria' : 'matérias'}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(170px, 1fr))', gap: 18, maxWidth: 900 }}>
        {caderno.materias.map((m) => (
          <div
            key={m.id}
            onClick={() => { if (!manageMode) onOpen(m.id); }}
            style={{
              background: '#1d2029', border: '1px solid rgba(232,227,216,0.1)', borderRadius: 14,
              padding: 20, height: 120, display: 'flex', alignItems: 'flex-end', cursor: 'pointer',
              boxShadow: '0 10px 24px rgba(0,0,0,0.32)', transition: 'transform 0.15s ease, box-shadow 0.15s ease',
              position: 'relative',
            }}
            onMouseEnter={(e) => { e.currentTarget.style.transform = 'translateY(-3px)'; e.currentTarget.style.boxShadow = '0 14px 30px rgba(0,0,0,0.4)'; }}
            onMouseLeave={(e) => { e.currentTarget.style.transform = 'translateY(0)'; e.currentTarget.style.boxShadow = '0 10px 24px rgba(0,0,0,0.32)'; }}
          >
            {manageMode && (
              <button
                onClick={(e) => { e.stopPropagation(); handleDeleteClick(m.id); }}
                title={confirmDeleteId === m.id ? 'Clique de novo pra confirmar' : 'Apagar matéria'}
                style={{
                  position: 'absolute', top: 8, right: 8, zIndex: 5,
                  background: confirmDeleteId === m.id ? '#d6828c' : 'rgba(10,11,15,0.75)',
                  border: 'none', borderRadius: '50%', width: 26, height: 26,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: '#fff',
                }}
              >
                <Trash2 size={13} />
              </button>
            )}
            <div style={{ fontSize: 15.5, fontWeight: 600, color: '#ece7db' }}>{m.name}</div>
          </div>
        ))}
        <div
          onClick={() => setShowCreate(true)}
          style={{
            border: '2px dashed rgba(232,227,216,0.18)', borderRadius: 14, height: 120,
            display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6,
            color: 'rgba(232,227,216,0.4)', cursor: 'pointer',
          }}
        >
          <Plus size={22} />
          <div style={{ fontSize: 12.5 }}>Nova matéria</div>
        </div>
      </div>

      {showCreate && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 3000, background: 'rgba(10,11,15,0.85)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ background: '#1d2029', border: '1px solid rgba(232,227,216,0.12)', borderRadius: 16, padding: 28, width: 320, boxShadow: '0 24px 60px rgba(0,0,0,0.5)' }}>
            <div style={{ color: '#ece7db', fontSize: 16, marginBottom: 14, fontFamily: "Georgia, serif" }}>Nova matéria</div>
            <input
              autoFocus
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && newName.trim()) { onCreate(newName.trim()); setNewName(''); setShowCreate(false); } }}
              placeholder="Ex: Português, Matemática..."
              style={{ width: '100%', background: 'rgba(232,227,216,0.06)', border: '1px solid rgba(232,227,216,0.15)', borderRadius: 9, padding: '9px 12px', color: '#ece7db', fontSize: 14, outline: 'none', boxSizing: 'border-box', marginBottom: 16 }}
            />
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button onClick={() => { setShowCreate(false); setNewName(''); }} style={{ background: 'transparent', border: 'none', color: 'rgba(232,227,216,0.5)', cursor: 'pointer', padding: '8px 14px', fontSize: 13 }}>Cancelar</button>
              <button
                onClick={() => { if (newName.trim()) { onCreate(newName.trim()); setNewName(''); setShowCreate(false); } }}
                style={{ background: 'rgba(217,165,92,0.18)', color: '#d9a55c', border: 'none', borderRadius: 8, cursor: 'pointer', padding: '8px 16px', fontSize: 13, fontWeight: 600 }}
              >
                Criar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Voltar do canvas para as matérias, com o nome da matéria. Nome longo
// encurta com "…" (o inteiro aparece ao passar o mouse), e o botão publica a
// largura dele em --folga-voltar: a barra de ferramentas do canvas, centrada,
// guarda essa folga dos dois lados para nunca passar por baixo dele.
function BotaoVoltar({ nome, onClick }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const raiz = document.documentElement;
    if (!el) return undefined;
    const medir = () => {
      const r = el.getBoundingClientRect();
      if (r.width) raiz.style.setProperty('--folga-voltar', `${Math.max(150, Math.ceil(r.right + 12))}px`);
    };
    medir();
    const obs = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(medir) : null;
    if (obs) obs.observe(el);
    return () => { if (obs) obs.disconnect(); raiz.style.removeProperty('--folga-voltar'); };
  }, [nome]);

  return (
    <button
      ref={ref}
      onClick={onClick}
      title={nome}
      style={{
        position: 'fixed', top: 16, left: 16, zIndex: 2500, maxWidth: 220,
        display: 'flex', alignItems: 'center', gap: 6,
        background: 'rgba(29,32,41,0.9)', backdropFilter: 'blur(10px)',
        border: '1px solid rgba(232,227,216,0.12)', borderRadius: 10, padding: '8px 14px',
        color: '#ece7db', cursor: 'pointer', fontSize: 13,
      }}
    >
      <ChevronLeft size={15} style={{ flexShrink: 0 }} />
      <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{nome}</span>
    </button>
  );
}

function App({ onLogout, email }) {
  const store = useStore();
  const { metricas, registrarTempo, registrarRevisao } = useMetricas(store);
  const [cadernos, setCadernos] = useState([]);
  const [view, setView] = useState('home');
  const [activeCadernoId, setActiveCadernoId] = useState(null);
  const [activeMateriaId, setActiveMateriaId] = useState(null);
  const [openedMateriaIds, setOpenedMateriaIds] = useState([]);
  const [dataLoaded, setDataLoaded] = useState(false);
  const [busca, setBusca] = useState(null);   // null = fechada; { consulta } = aberta
  const [foco, setFoco] = useState(null);     // { materiaId, noteId, t }: levar o canvas até um bloco

  // Ctrl+K abre a busca de qualquer tela.
  useEffect(() => {
    const atalho = (e) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        setBusca((b) => b || { consulta: '' });
      }
    };
    window.addEventListener('keydown', atalho);
    return () => window.removeEventListener('keydown', atalho);
  }, []);

  // Avisos do planner: valem com o planner fechado (e com a janela escondida
  // ao lado do relógio). O planner é lido ao abrir o app e, depois, chega
  // pela tela do planner a cada mudança. A lista é refeita a cada 15 min
  // (virada do dia) e mandada ao app, que dispara na hora certa.
  const [planner, setPlanner] = useState(null);
  useEffect(() => {
    let cancelado = false;
    store.load(PLANNER_KEY)
      .then((d) => { if (!cancelado) setPlanner((atual) => atual || d || { itens: [], rotina: [] }); })
      .catch(() => {});
    return () => { cancelado = true; };
  }, [store]);
  useEffect(() => {
    if (!planner || !avisosDisponiveis()) return undefined;
    const config = configDe(planner);
    const mandar = () => { enviarAvisos(calcularAvisos(planner, new Date(), config)).catch(() => {}); };
    mandar();
    configurarBandeja(config.ativo && config.bandeja).catch(() => {});
    const id = setInterval(mandar, 15 * 60 * 1000);
    return () => clearInterval(id);
  }, [planner]);

  const carregarNotas = useCallback(async (materiaId) => {
    const dados = await store.load(notebookKey(materiaId));
    return (dados && Array.isArray(dados.notes)) ? dados.notes : [];
  }, [store]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await store.load(INDEX_KEY);
        if (!cancelled && data && Array.isArray(data.cadernos)) {
          data.cadernos.forEach((c) => {
            bumpUid(c.id);
            (c.materias || []).forEach((m) => bumpUid(m.id));
          });
          setCadernos(data.cadernos);
        }
      } catch (err) {
        /* nada salvo ainda */
      } finally {
        if (!cancelled) setDataLoaded(true);
      }
    })();
    return () => { cancelled = true; };
  }, [store]);

  useEffect(() => {
    if (!dataLoaded) return;
    const timeout = setTimeout(() => { store.save(INDEX_KEY, { cadernos }); }, 500);
    return () => clearTimeout(timeout);
  }, [cadernos, dataLoaded, store]);

  const createCaderno = (name) => {
    const id = 'cad-' + nextId();
    setCadernos((prev) => [...prev, { id, name, materias: [] }]);
    setActiveCadernoId(id);
    setView('materias');
  };

  const openCaderno = (id) => {
    setActiveCadernoId(id);
    setView('materias');
  };

  const deleteCaderno = (id) => {
    const caderno = cadernos.find((c) => c.id === id);
    (caderno?.materias || []).forEach((m) => { store.remove(notebookKey(m.id)); });
    setCadernos((prev) => prev.filter((c) => c.id !== id));
    setOpenedMateriaIds((prev) => prev.filter((mid) => !(caderno?.materias || []).some((m) => m.id === mid)));
    if (activeCadernoId === id) { setActiveCadernoId(null); setView('home'); }
  };

  const createMateria = (name) => {
    const id = 'mat-' + nextId();
    setCadernos((prev) => prev.map((c) => (c.id === activeCadernoId ? { ...c, materias: [...c.materias, { id, name }] } : c)));
    setActiveMateriaId(id);
    setOpenedMateriaIds((prev) => [...prev, id]);
    setView('canvas');
  };

  // Flashcards de uma prova, na matéria de cada questão. Matéria aberta
  // (montada, mesmo escondida) recebe pelo próprio canvas; fechada, grava
  // direto no documento dela, no meio do que estava na tela da última vez.
  const abertasRef = useRef(openedMateriaIds);
  abertasRef.current = openedMateriaIds;
  const adicionarFlashcardsNaMateria = useCallback(async (materiaId, cartoes) => {
    if (!cartoes.length) return;
    if (abertasRef.current.includes(materiaId)) {
      window.dispatchEvent(new CustomEvent('caderno:novos-flashcards', { detail: { materiaId, cartoes, modo: 'prova' } }));
      return;
    }
    const dados = (await store.load(notebookKey(materiaId))) || {};
    const notes = Array.isArray(dados.notes) ? dados.notes : [];
    // ids são numéricos e globais: sem isto, o novo poderia repetir um desta matéria
    notes.forEach((n) => {
      bumpUid(n.id);
      if (n.type === 'table') { (n.rowIds || []).forEach(bumpUid); (n.colIds || []).forEach(bumpUid); }
    });
    const vp = dados.viewport || { panX: 0, panY: 0, zoom: 1 };
    const cx = (window.innerWidth / 2 - vp.panX) / vp.zoom;
    const cy = (window.innerHeight / 2 - vp.panY) / vp.zoom;
    const colunas = Math.min(3, cartoes.length);
    let z = typeof dados.maxZ === 'number' ? dados.maxZ : notes.reduce((m, n) => Math.max(m, n.z || 0), 1);
    const novos = cartoes.map((c, i) => ({
      id: nextId(), type: 'flashcard',
      x: Math.round(cx - (colunas * 240) / 2 + (i % colunas) * 240), y: Math.round(cy - 110 + Math.floor(i / colunas) * 230),
      width: 220, height: 150, z: ++z,
      front: textoParaHtml(c.frente), back: textoParaHtml(c.verso),
      flipped: false, difficulty: 0, srs: null,
      ia: { modo: 'prova', fonte: null, em: Date.now() },
    }));
    await store.save(notebookKey(materiaId), {
      ...dados, notes: [...notes, ...novos], shapes: dados.shapes || [], viewport: vp, maxZ: z,
    });
  }, [store]);

  const openMateria = (id) => {
    setActiveMateriaId(id);
    setOpenedMateriaIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
    setView('canvas');
  };

  const deleteMateria = (materiaId) => {
    store.remove(notebookKey(materiaId));
    setCadernos((prev) => prev.map((c) => ({ ...c, materias: c.materias.filter((m) => m.id !== materiaId) })));
    setOpenedMateriaIds((prev) => prev.filter((mid) => mid !== materiaId));
    if (activeMateriaId === materiaId) { setActiveMateriaId(null); setView('materias'); }
  };

  const activeCaderno = cadernos.find((c) => c.id === activeCadernoId);

  // Resultado da busca: abre a matéria e leva o canvas até o bloco.
  const irParaNota = (materiaId, noteId) => {
    const caderno = cadernos.find((c) => (c.materias || []).some((m) => m.id === materiaId));
    if (caderno) setActiveCadernoId(caderno.id);
    openMateria(materiaId);
    setFoco({ materiaId, noteId, t: Date.now() });
    setBusca(null);
  };

  return (
    <div style={{ position: 'relative', width: '100%', height: '100vh', overflow: 'hidden' }}>
      <div style={{ display: view === 'home' ? 'block' : 'none', position: 'absolute', inset: 0 }}>
        <HomeScreen
          cadernos={cadernos}
          onOpen={openCaderno}
          onCreate={createCaderno}
          onDelete={deleteCaderno}
          onLogout={onLogout}
          onOpenPlanner={() => setView('planner')}
          onOpenDashboard={() => setView('dashboard')}
          onOpenBusca={() => setBusca({ consulta: '' })}
          onOpenProva={() => setView('prova')}
        />
      </div>

      {view === 'prova' && (
        <ProvaScreen
          store={store}
          cadernos={cadernos}
          carregarNotas={carregarNotas}
          onFlashcards={adicionarFlashcardsNaMateria}
          onBack={() => setView('home')}
        />
      )}

      {view === 'planner' && (
        <PlannerScreen store={store} cadernos={cadernos} onBack={() => setView('home')} onDados={setPlanner} />
      )}

      {view === 'dashboard' && (
        <DashboardScreen
          store={store}
          cadernos={cadernos}
          metricas={metricas}
          email={email}
          onBack={() => setView('home')}
        />
      )}

      {view === 'materias' && activeCaderno && (
        <MateriasScreen key={activeCadernoId} caderno={activeCaderno} onOpen={openMateria} onCreate={createMateria} onBack={() => setView('home')} onDelete={deleteMateria} />
      )}

      {openedMateriaIds.map((mid) => (
        <div key={mid} style={{ display: (view === 'canvas' && activeMateriaId === mid) ? 'block' : 'none', position: 'absolute', inset: 0 }}>
          <DigitalNotebook
            materiaId={mid}
            materiaNome={(cadernos.flatMap((c) => c.materias || []).find((m) => m.id === mid) || {}).name}
            ativa={view === 'canvas' && activeMateriaId === mid}
            onTempo={registrarTempo}
            onRevisao={registrarRevisao}
            foco={foco && foco.materiaId === mid ? foco : null}
            onBuscaGlobal={(consulta) => setBusca({ consulta })}
          />
        </div>
      ))}

      {busca && (
        <PainelBusca
          cadernos={cadernos}
          carregarNotas={carregarNotas}
          consultaInicial={busca.consulta}
          onIr={irParaNota}
          onFechar={() => setBusca(null)}
        />
      )}

      {view === 'canvas' && (
        <BotaoVoltar
          nome={activeCaderno?.materias.find((m) => m.id === activeMateriaId)?.name || 'Voltar'}
          onClick={() => setView('materias')}
        />
      )}
    </div>
  );
}

export default function Root() {
  const [authState, setAuthState] = useState('checking');
  const [session, setSession] = useState(null);
  const [syncStatus, setSyncStatus] = useState('synced');
  const [atualizacao, setAtualizacao] = useState(null);
  const sessionRef = useRef(null);

  // Procura versão nova alguns segundos depois de abrir, nunca antes: a
  // primeira coisa que o aluno quer é o caderno na tela, não uma checagem de
  // rede. Fora do Tauri isto não faz nada.
  useEffect(() => {
    const id = setTimeout(() => {
      procurarAtualizacao().then((nova) => { if (nova) setAtualizacao(nova); });
    }, 4000);
    return () => clearTimeout(id);
  }, []);

  useEffect(() => { sessionRef.current = session; }, [session]);

  // Todo request à nuvem passa por aqui, então o token nunca vence no meio de um save.
  const getToken = useCallback(async () => {
    const current = sessionRef.current;
    if (!current) throw new Error('sem sessão');
    const now = Math.floor(Date.now() / 1000);
    if (current.expires_at && current.expires_at <= now + 60) {
      const fresh = await refreshSession(current.refresh_token);
      sessionRef.current = fresh;
      await saveSession(fresh);
      setSession(fresh);
      return fresh.access_token;
    }
    return current.access_token;
  }, []);

  const userId = DEV_NO_AUTH ? DEV_USER_ID : (session ? session.userId : null);
  const store = useMemo(() => {
    if (!userId) return null;
    const cloud = DEV_NO_AUTH ? createLocalOnlyCloud() : createCloud(getToken);
    return createStore({ userId, cloud, onStatus: setSyncStatus });
  }, [userId, getToken]);

  // Sem sessão real não há como enviar reporte: o modal avisa em vez de falhar.
  const bugReporter = useMemo(() => {
    if (DEV_NO_AUTH) return createDryRunReporter();
    if (!userId) return null;
    return createBugReporter({ userId, cloud: createCloud(getToken) });
  }, [userId, getToken]);

  // Rede voltou, ou aba ficou aberta: varre o que não subiu e sobe.
  useEffect(() => {
    if (!store) return;
    const sweep = () => { store.flushPending(); };
    const id = setInterval(sweep, RETRY_EVERY);
    window.addEventListener('online', sweep);
    return () => { clearInterval(id); window.removeEventListener('online', sweep); };
  }, [store]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const saved = await loadSession();
      if (!saved || !saved.refresh_token) { if (!cancelled) setAuthState('out'); return; }
      const now = Math.floor(Date.now() / 1000);
      if (saved.expires_at && saved.expires_at > now + 60) {
        if (!cancelled) { setSession(saved); setAuthState('in'); }
        return;
      }
      try {
        const fresh = await refreshSession(saved.refresh_token);
        await saveSession(fresh);
        if (!cancelled) { setSession(fresh); setAuthState('in'); }
      } catch (err) {
        await clearSession();
        if (!cancelled) setAuthState('out');
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const handleAuthenticated = async (newSession) => {
    await saveSession(newSession);
    setSession(newSession);
    setAuthState('in');
  };

  const handleLogout = async () => {
    await clearSession();
    setSession(null);
    setAuthState('out');
  };

  // O aviso de atualização aparece em TODAS as telas, inclusive no login. Se
  // uma versão sair com o login quebrado, a correção só chega ao aluno se ele
  // puder vê-la sem conseguir entrar — que é exatamente para isso que o canal
  // de atualização existe.
  const aviso = atualizacao && (
    <AvisoAtualizacao atualizacao={atualizacao} onDispensar={() => setAtualizacao(null)} />
  );

  if (!DEV_NO_AUTH) {
    if (authState === 'checking') return <><LoadingScreen />{aviso}</>;
    if (authState === 'out') return <><AuthScreen onAuthenticated={handleAuthenticated} />{aviso}</>;
  }
  return (
    <SyncContext.Provider value={store}>
      <BugReportContext.Provider value={bugReporter}>
        <App onLogout={handleLogout} email={session ? session.email : null} />
        <SyncStatus status={syncStatus} devMode={DEV_NO_AUTH} onRetry={() => store && store.flushPending()} />
        {DEV_NO_AUTH && <DevBanner />}
        {aviso}
      </BugReportContext.Provider>
    </SyncContext.Provider>
  );
}

// Exportado só para os testes de sincronização (test/sync.test.mjs).
// O bundle do artifact usa apenas o export default acima.
export { createStore, createCloud, normalizeEnvelope };
