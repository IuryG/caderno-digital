// Ponte entre a página e os avisos do app (src-tauri/src/avisos.rs). Fora do
// app (navegador), nada disto faz efeito.

import { estaNoAplicativo } from './atualizacao.js';

async function invocar(comando, args) {
  if (!estaNoAplicativo()) return null;
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke(comando, args);
}

export const avisosDisponiveis = () => estaNoAplicativo();
export const enviarAvisos = (avisos) => invocar('agendar_avisos', { avisos });
export const configurarBandeja = (ligada) => invocar('configurar_bandeja', { ligada: !!ligada });
export const testarAviso = () => invocar('testar_aviso');
// sem argumento só consulta; true/false liga ou desliga
export const inicioAutomatico = (ligar) => invocar('inicio_automatico', { ligar: typeof ligar === 'boolean' ? ligar : null });
