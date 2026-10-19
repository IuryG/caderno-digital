// Configuração dos avisos do planner (botão "Avisos" no planner).

import React, { useState, useEffect } from 'react';
import { X, Sino } from './icons.js';
import { OPCOES_ANTES, textoDoTempo, quandoLegivel } from './avisos.js';
import { avisosDisponiveis, testarAviso, inicioAutomatico } from './avisos-app.js';

const TEXTO = '#ece7db';
const AMBAR = '#d9a55c';
const fraco = (a) => `rgba(232,227,216,${a})`;

const campo = {
  background: 'rgba(232,227,216,0.06)', border: `1px solid ${fraco(0.15)}`,
  borderRadius: 8, padding: '6px 9px', color: TEXTO, fontSize: 13, outline: 'none', fontFamily: 'inherit',
};

function Chave({ ligada, onMudar, rotulo, desabilitada }) {
  return (
    <button
      role="switch"
      aria-checked={ligada}
      aria-label={rotulo}
      disabled={desabilitada}
      onClick={() => onMudar(!ligada)}
      style={{
        width: 36, height: 20, borderRadius: 10, padding: 2, flexShrink: 0, cursor: desabilitada ? 'default' : 'pointer',
        border: 'none', background: ligada ? 'rgba(217,165,92,0.85)' : fraco(0.18), opacity: desabilitada ? 0.4 : 1,
        display: 'flex', justifyContent: ligada ? 'flex-end' : 'flex-start', transition: 'background 0.15s ease',
      }}
    >
      <span style={{ width: 16, height: 16, borderRadius: '50%', background: ligada ? '#1d2029' : fraco(0.7) }} />
    </button>
  );
}

function Linha({ titulo, detalhe, children, apagada }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '11px 0', borderTop: `1px solid ${fraco(0.07)}`, opacity: apagada ? 0.4 : 1 }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ color: TEXTO, fontSize: 13.5 }}>{titulo}</div>
        {detalhe && <div style={{ color: fraco(0.42), fontSize: 11.5, lineHeight: 1.45, marginTop: 2 }}>{detalhe}</div>}
      </div>
      {children}
    </div>
  );
}

export function PainelAvisos({ config, proximos, onMudar, onFechar }) {
  const noApp = avisosDisponiveis();
  const [comWindows, setComWindows] = useState(null);
  const [teste, setTeste] = useState(null);
  const mudar = (campos) => onMudar({ ...config, ...campos });
  const ativo = config.ativo;

  useEffect(() => {
    if (!noApp) return;
    inicioAutomatico().then((v) => setComWindows(!!v)).catch(() => setComWindows(null));
  }, [noApp]);

  const alternarWindows = async (ligar) => {
    try { setComWindows(!!(await inicioAutomatico(ligar))); } catch (err) { setTeste(String(err && err.message ? err.message : err)); }
  };

  const testar = async () => {
    setTeste('enviando...');
    try { await testarAviso(); setTeste('Aviso enviado: confira no canto da tela.'); } catch (err) { setTeste(String(err && err.message ? err.message : err)); }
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
          width: 470, maxWidth: '92vw', maxHeight: '88vh', overflowY: 'auto',
          background: '#1d2029', border: `1px solid ${fraco(0.12)}`, borderRadius: 16,
          padding: '22px 24px', boxShadow: '0 24px 60px rgba(0,0,0,0.5)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: TEXTO, fontSize: 17, fontFamily: 'Georgia, serif' }}>
            <span style={{ color: AMBAR, display: 'flex' }}><Sino size={17} /></span> Avisos
          </div>
          <button onClick={onFechar} style={{ background: 'none', border: 'none', color: fraco(0.45), cursor: 'pointer', padding: 4 }}>
            <X size={16} />
          </button>
        </div>
        <p style={{ color: fraco(0.45), fontSize: 12.5, lineHeight: 1.55, margin: '0 0 8px' }}>
          {noApp
            ? 'O planner avisa pelo Windows, no canto da tela, mesmo com o caderno em outra tela.'
            : 'Os avisos aparecem no app instalado. Aqui dá para deixar tudo configurado.'}
        </p>

        <Linha titulo="Avisar pelo Windows">
          <Chave ligada={ativo} onMudar={(v) => mudar({ ativo: v })} rotulo="Avisar pelo Windows" />
        </Linha>

        <Linha titulo="Resumo do dia" detalhe="O que tem hoje, provas e trabalhos de amanhã e o que está atrasado." apagada={!ativo}>
          <input
            type="time"
            value={config.resumo || ''}
            disabled={!ativo || !config.resumo}
            onChange={(e) => mudar({ resumo: e.target.value || '08:00' })}
            style={{ ...campo, width: 92 }}
            aria-label="Horário do resumo"
          />
          <Chave ligada={!!config.resumo} desabilitada={!ativo} onMudar={(v) => mudar({ resumo: v ? '08:00' : '' })} rotulo="Resumo do dia" />
        </Linha>

        <Linha titulo="Antes de compromissos com hora" detalhe="Provas, trabalhos e metas que têm horário marcado." apagada={!ativo}>
          <select
            value={config.antes}
            disabled={!ativo}
            onChange={(e) => mudar({ antes: Number(e.target.value) })}
            style={{ ...campo, width: 120 }}
            aria-label="Quanto tempo antes"
          >
            {OPCOES_ANTES.map((m) => <option key={m} value={m}>{m ? `${textoDoTempo(m)} antes` : 'não avisar'}</option>)}
          </select>
        </Linha>

        <Linha titulo="Horários da rotina" detalhe="No começo de cada horário de estudo da rotina semanal." apagada={!ativo}>
          <Chave ligada={config.rotina} desabilitada={!ativo} onMudar={(v) => mudar({ rotina: v })} rotulo="Horários da rotina" />
        </Linha>

        <Linha
          titulo="Avisar com a janela fechada"
          detalhe="Fechar o caderno deixa ele ao lado do relógio, avisando. Para fechar de vez: botão direito no ícone, Sair."
          apagada={!ativo}
        >
          <Chave ligada={config.bandeja} desabilitada={!ativo} onMudar={(v) => mudar({ bandeja: v })} rotulo="Avisar com a janela fechada" />
        </Linha>

        {noApp && (
          <Linha titulo="Abrir com o Windows" detalhe="Ao ligar o computador o caderno já fica ao lado do relógio, sem abrir a janela." apagada={!ativo}>
            <Chave ligada={!!comWindows} desabilitada={!ativo || comWindows === null} onMudar={alternarWindows} rotulo="Abrir com o Windows" />
          </Linha>
        )}

        <div style={{ borderTop: `1px solid ${fraco(0.07)}`, paddingTop: 14, marginTop: 2 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <span style={{ color: fraco(0.4), fontSize: 11, letterSpacing: 0.5, textTransform: 'uppercase' }}>Próximos avisos</span>
            {noApp && (
              <button
                onClick={testar}
                disabled={!ativo}
                style={{ background: 'rgba(217,165,92,0.16)', color: AMBAR, border: 'none', borderRadius: 7, padding: '5px 11px', fontSize: 12, cursor: ativo ? 'pointer' : 'default', opacity: ativo ? 1 : 0.45 }}
              >
                Testar aviso
              </button>
            )}
          </div>
          {teste && <p style={{ color: fraco(0.55), fontSize: 12, margin: '0 0 8px' }}>{teste}</p>}
          {!ativo ? (
            <p style={{ color: fraco(0.32), fontSize: 12.5, margin: 0 }}>Avisos desligados.</p>
          ) : proximos.length === 0 ? (
            <p style={{ color: fraco(0.32), fontSize: 12.5, margin: 0 }}>Nenhum aviso nos próximos dois dias.</p>
          ) : proximos.slice(0, 6).map((a) => (
            <div key={a.id} style={{ display: 'flex', gap: 10, padding: '5px 0', fontSize: 12.5 }}>
              <span style={{ color: AMBAR, minWidth: 92, flexShrink: 0 }}>{quandoLegivel(a.quando)}</span>
              <span style={{ color: fraco(0.75), minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {a.titulo} — {a.corpo.split('\n')[0]}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
