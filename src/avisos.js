// Avisos do planner (notificações do Windows): QUANDO avisar e com que texto.
//
// A página calcula a lista dos próximos avisos e manda para o app
// (src-tauri/src/avisos.rs), que dispara cada um na hora — inclusive com a
// janela fechada, se o caderno ficar ao lado do relógio. Aqui é só a conta,
// sem tela (testada em test/avisos.test.mjs).
//
// Tipos de aviso:
// - resumo do dia, num horário escolhido: o que tem hoje, provas e trabalhos
//   de amanhã e o que está atrasado (sem nada disso, não avisa);
// - antes de um compromisso com hora (30 min antes, por padrão);
// - no começo de cada horário da rotina semanal.

import { paraISO, somarDias, diaDaSemana, deISO } from './planner-datas.js';

export const CONFIG_PADRAO = {
  ativo: true,        // liga e desliga tudo
  resumo: '08:00',    // '' = sem resumo do dia
  antes: 30,          // minutos antes dos compromissos com hora; 0 = não avisa
  rotina: true,       // no começo de cada horário da rotina
  bandeja: true,      // fechar a janela deixa o caderno ao lado do relógio, avisando
};

export const OPCOES_ANTES = [0, 10, 15, 30, 60, 120];

const ROTULO = { prova: 'Prova', trabalho: 'Trabalho', meta: 'Meta', estudo: 'Estudo' };
const MAX_LINHAS = 4;

export function configDe(dados) {
  return { ...CONFIG_PADRAO, ...((dados && dados.avisos) || {}) };
}

// 'YYYY-MM-DD' + 'HH:MM' no fuso do aluno (nunca UTC: ver planner-datas.js).
export function instante(iso, hora) {
  const [h, m] = String(hora).split(':').map(Number);
  const d = deISO(iso);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h || 0, m || 0).getTime();
}

export function textoDoTempo(min) {
  if (min >= 60) return min === 60 ? '1 hora' : `${min / 60} horas`;
  return `${min} min`;
}

const nomeDoItem = (i) => `${ROTULO[i.tipo] || 'Compromisso'}: ${i.titulo}`;

function resumoDoDia(itens, iso) {
  const pendentes = (itens || []).filter((i) => !i.concluido);
  const hoje = pendentes
    .filter((i) => i.data === iso)
    .sort((a, b) => (a.hora || '99:99').localeCompare(b.hora || '99:99'))
    .map((i) => `${nomeDoItem(i)}${i.hora ? ` às ${i.hora}` : ''}`);
  const amanha = pendentes
    .filter((i) => i.data === somarDias(iso, 1) && (i.tipo === 'prova' || i.tipo === 'trabalho'))
    .map((i) => `Amanhã — ${nomeDoItem(i)}`);
  const atrasados = pendentes.filter((i) => i.data < iso).length;

  const linhas = [...hoje, ...amanha];
  if (!linhas.length && !atrasados) return null;
  const corpo = linhas.slice(0, MAX_LINHAS);
  if (linhas.length > MAX_LINHAS) corpo.push(`e mais ${linhas.length - MAX_LINHAS}`);
  if (atrasados) corpo.push(atrasados === 1 ? '1 atrasado' : `${atrasados} atrasados`);
  return {
    titulo: hoje.length ? 'Hoje no planner' : 'No planner',
    corpo: corpo.join('\n'),
  };
}

// Os avisos dos próximos `dias` dias que ainda vão acontecer, em ordem.
// Os ids são estáveis: o app não dispara duas vezes o mesmo.
export function calcularAvisos(dados, agora = new Date(), config = configDe(dados), dias = 2) {
  if (!config.ativo) return [];
  const itens = (dados && dados.itens) || [];
  const rotina = (dados && dados.rotina) || [];
  const hoje = paraISO(agora);
  const lista = [];

  for (let d = 0; d <= dias; d++) {
    const iso = somarDias(hoje, d);

    if (config.resumo) {
      const r = resumoDoDia(itens, iso);
      if (r) lista.push({ id: `resumo:${iso}`, quando: instante(iso, config.resumo), ...r });
    }

    if (config.antes > 0) {
      for (const i of itens) {
        if (i.concluido || !i.hora || i.data !== iso) continue;
        lista.push({
          id: `item:${i.id}:${iso}T${i.hora}:${config.antes}`,
          quando: instante(iso, i.hora) - config.antes * 60000,
          titulo: `Daqui a ${textoDoTempo(config.antes)}`,
          corpo: `${nomeDoItem(i)} (às ${i.hora})`,
        });
      }
    }

    if (config.rotina) {
      const semana = diaDaSemana(iso);
      for (const b of rotina) {
        if (b.diaSemana !== semana) continue;
        lista.push({
          id: `rotina:${b.id}:${iso}`,
          quando: instante(iso, b.inicio),
          titulo: 'Hora de estudar',
          corpo: `${b.titulo} · ${b.inicio}–${b.fim}`,
        });
      }
    }
  }

  const t = agora.getTime();
  return lista.filter((a) => a.quando > t).sort((a, b) => a.quando - b.quando || a.id.localeCompare(b.id));
}

// "hoje 19:00", "amanhã 08:00", "qua 14:30" — para a lista de próximos avisos.
export function quandoLegivel(ms, agora = new Date()) {
  const d = new Date(ms);
  const hora = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const iso = paraISO(d);
  const hoje = paraISO(agora);
  if (iso === hoje) return `hoje ${hora}`;
  if (iso === somarDias(hoje, 1)) return `amanhã ${hora}`;
  return `${['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][d.getDay()]} ${hora}`;
}
