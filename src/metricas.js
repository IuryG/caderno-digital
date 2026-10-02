// Métricas de estudo: as contas por trás do dashboard.
//
// Formato guardado (documento 'metricas'):
//   { dias: { '2026-09-07': { segundos, porMateria: {id: seg}, revisoes, acertos } } }
//
// Um dia só existe no objeto se houve atividade nele. Dia ausente = dia parado.

import { paraISO, deISO, somarDias, diasEntre } from './planner-datas.js';

export const DIA_VAZIO = { segundos: 0, porMateria: {}, revisoes: 0, acertos: 0 };

// Quantos dias de histórico guardar. Além disso o documento só cresce sem que
// ninguém olhe — e ele sobe pra nuvem a cada gravação.
export const DIAS_GUARDADOS = 400;

export function diaDe(metricas, iso) {
  return (metricas && metricas.dias && metricas.dias[iso]) || DIA_VAZIO;
}

// Do mais antigo para o mais recente, incluindo os dias parados (o gráfico
// precisa dos buracos: uma barra faltando conta uma história).
export function ultimosDias(metricas, hoje, n) {
  const saida = [];
  for (let i = n - 1; i >= 0; i--) {
    const iso = somarDias(hoje, -i);
    saida.push({ iso, ...diaDe(metricas, iso) });
  }
  return saida;
}

export function somar(dias) {
  return dias.reduce(
    (acc, d) => ({
      segundos: acc.segundos + (d.segundos || 0),
      revisoes: acc.revisoes + (d.revisoes || 0),
      acertos: acc.acertos + (d.acertos || 0),
    }),
    { segundos: 0, revisoes: 0, acertos: 0 }
  );
}

// null quando ninguém revisou nada. Mostrar "0%" nesse caso seria mentira: o
// aluno não errou tudo, ele não respondeu nada.
export function percentualAcertos(revisoes, acertos) {
  if (!revisoes) return null;
  return Math.round((acertos / revisoes) * 100);
}

const teveAtividade = (d) => (d.segundos || 0) > 0 || (d.revisoes || 0) > 0;

// Dias consecutivos de estudo.
//
// A sutileza: se hoje ainda não teve atividade, a sequência NÃO está quebrada —
// o dia mal começou. Contar a partir de hoje zeraria a sequência de todo mundo
// à meia-noite, antes de a pessoa ter chance de estudar. Então quando hoje está
// vazio, a contagem começa em ontem.
export function sequencia(metricas, hoje) {
  const dias = (metricas && metricas.dias) || {};
  let cursor = teveAtividade(dias[hoje] || DIA_VAZIO) ? hoje : somarDias(hoje, -1);
  let total = 0;
  while (teveAtividade(dias[cursor] || DIA_VAZIO)) {
    total += 1;
    cursor = somarDias(cursor, -1);
  }
  return total;
}

// '2h35', '48min', '0min'. O formato que o aluno pediu.
export function formatarDuracao(segundos) {
  const min = Math.floor((segundos || 0) / 60);
  if (min < 60) return `${min}min`;
  const horas = Math.floor(min / 60);
  const resto = min % 60;
  return resto === 0 ? `${horas}h` : `${horas}h${String(resto).padStart(2, '0')}`;
}

export function porMateriaAgregado(dias) {
  const total = {};
  for (const d of dias) {
    for (const [id, seg] of Object.entries(d.porMateria || {})) {
      total[id] = (total[id] || 0) + seg;
    }
  }
  return total;
}

// Descarta dias velhos demais. Roda na leitura, então documentos antigos se
// limpam sozinhos sem migração.
export function podar(metricas, hoje, limite = DIAS_GUARDADOS) {
  const dias = {};
  for (const [iso, dado] of Object.entries((metricas && metricas.dias) || {})) {
    if (diasEntre(iso, hoje) <= limite) dias[iso] = dado;
  }
  return { dias };
}

export function registrarTempoNoDia(dia, materiaId, segundos) {
  return {
    ...dia,
    segundos: (dia.segundos || 0) + segundos,
    porMateria: materiaId
      ? { ...(dia.porMateria || {}), [materiaId]: ((dia.porMateria || {})[materiaId] || 0) + segundos }
      : { ...(dia.porMateria || {}) },
  };
}

export function registrarRevisaoNoDia(dia, acertou) {
  return {
    ...dia,
    revisoes: (dia.revisoes || 0) + 1,
    acertos: (dia.acertos || 0) + (acertou ? 1 : 0),
  };
}

/* ---------------------------------------------------------------------------
   Dados de exemplo

   Só para ver a cara do dashboard antes de existir uso real. NUNCA é salvo:
   quem chama isto usa o resultado direto na tela e descarta. Se virasse dado
   guardado, o aluno veria uma sequência de estudo que ele não fez.
--------------------------------------------------------------------------- */

// Gerador determinístico: a mesma semente dá sempre o mesmo desenho, então a
// tela não fica dançando a cada render.
function sorteio(semente) {
  let s = semente;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}

export function gerarExemplo(hoje, materiaIds = ['mat-a', 'mat-b', 'mat-c'], semente = 7) {
  const rand = sorteio(semente);
  const dias = {};

  for (let i = 29; i >= 0; i--) {
    const iso = somarDias(hoje, -i);
    const diaSemana = deISO(iso).getDay();

    // fim de semana rende menos, e alguns dias são de folga mesmo
    const folga = rand() < (diaSemana === 0 ? 0.55 : diaSemana === 6 ? 0.4 : 0.12);
    if (folga) continue;

    const base = diaSemana === 0 || diaSemana === 6 ? 45 : 95;
    const minutos = Math.round(base * (0.55 + rand() * 0.9));
    const segundos = minutos * 60;

    const porMateria = {};
    let restante = segundos;
    materiaIds.forEach((id, idx) => {
      const fatia = idx === materiaIds.length - 1 ? restante : Math.round(restante * (0.3 + rand() * 0.4));
      if (fatia > 0) porMateria[id] = fatia;
      restante -= fatia;
    });

    const revisoes = Math.round(minutos / 3 * (0.6 + rand() * 0.8));
    // a taxa de acerto sobe devagar ao longo do mês — é o que "evolução" quer dizer
    const taxa = 0.62 + (29 - i) * 0.006 + rand() * 0.12;
    const acertos = Math.min(revisoes, Math.round(revisoes * Math.min(taxa, 0.97)));

    dias[iso] = { segundos, porMateria, revisoes, acertos };
  }

  // garante que hoje e ontem tenham algo, senão a tela de exemplo abre zerada
  for (const iso of [hoje, somarDias(hoje, -1)]) {
    if (!dias[iso]) {
      dias[iso] = {
        segundos: 72 * 60, porMateria: { [materiaIds[0]]: 72 * 60 },
        revisoes: 24, acertos: 20,
      };
    }
  }
  return { dias };
}

export { paraISO };
