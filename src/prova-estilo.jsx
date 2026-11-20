// Cores e peças de tela da Prova, usadas pela prova com IA e pelas provas
// anteriores.

import React from 'react';

export const FUNDO = '#101218';
export const PAINEL = '#1d2029';
export const TEXTO = '#ece7db';
export const AMBAR = '#d9a55c';
export const VERDE = '#8ebf7a';
export const VERMELHO = '#d6828c';
export const fraco = (a) => `rgba(232,227,216,${a})`;

export const corDaNota = (pct) => (pct >= 70 ? VERDE : pct >= 50 ? AMBAR : VERMELHO);

export const chip = (ativo, desabilitado) => ({
  padding: '6px 11px', borderRadius: 8, fontSize: 12.5,
  cursor: desabilitado ? 'default' : 'pointer', opacity: desabilitado ? 0.35 : 1,
  background: ativo ? 'rgba(217,165,92,0.16)' : 'transparent',
  color: ativo ? AMBAR : fraco(0.6),
  border: `1px solid ${ativo ? 'rgba(217,165,92,0.38)' : fraco(0.14)}`,
});
export const botaoPrimario = (ativo = true) => ({
  background: 'rgba(217,165,92,0.2)', color: AMBAR, border: 'none', borderRadius: 9,
  cursor: ativo ? 'pointer' : 'default', opacity: ativo ? 1 : 0.45,
  padding: '10px 20px', fontSize: 13.5, fontWeight: 600,
});
export const botaoSecundario = {
  background: 'transparent', border: `1px solid ${fraco(0.14)}`, color: fraco(0.65),
  borderRadius: 9, cursor: 'pointer', padding: '9px 16px', fontSize: 13,
};
export const numero = {
  width: 52, boxSizing: 'border-box', background: 'rgba(232,227,216,0.06)', border: `1px solid ${fraco(0.15)}`,
  borderRadius: 7, padding: '4px 6px', color: TEXTO, fontSize: 12, textAlign: 'center', outline: 'none', fontFamily: 'inherit',
};

export const dataLegivel = (ms) => {
  const d = new Date(ms);
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export function Secao({ titulo, children, direita }) {
  return (
    <div style={{ marginBottom: 22 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, marginBottom: 9 }}>
        <div style={{ color: fraco(0.4), fontSize: 11.5, letterSpacing: 0.8, textTransform: 'uppercase' }}>{titulo}</div>
        {direita}
      </div>
      {children}
    </div>
  );
}

export function Barra({ rotulo, detalhe, pct }) {
  return (
    <div style={{ marginBottom: 11 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, marginBottom: 5 }}>
        <span style={{ color: fraco(0.7), fontSize: 12.5, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{rotulo}</span>
        <span style={{ color: fraco(0.5), fontSize: 12, flexShrink: 0 }}>{detalhe}</span>
      </div>
      <div style={{ height: 8, background: fraco(0.05), borderRadius: 3, overflow: 'hidden' }}>
        <div style={{ width: `${Math.max(pct, 1.5)}%`, height: '100%', background: corDaNota(pct), opacity: 0.85, borderRadius: 3 }} />
      </div>
    </div>
  );
}
