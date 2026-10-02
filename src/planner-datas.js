// Contas de data do planner.
//
// Regra que vale pra tudo aqui: datas são strings 'YYYY-MM-DD' e representam um
// dia do calendário do aluno, não um instante. Por isso NUNCA use
// `new Date('2026-09-07')` — isso é interpretado como UTC e, a oeste de
// Greenwich (o Brasil inteiro), vira o dia 6 às 21h. É assim que "prova amanhã"
// vira "prova hoje" na tela. Use sempre `deISO`, que constrói no fuso local.

export const DIAS_SEMANA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
export const MESES = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];

export function paraISO(date) {
  const mes = String(date.getMonth() + 1).padStart(2, '0');
  const dia = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${mes}-${dia}`;
}

export function deISO(iso) {
  const [ano, mes, dia] = iso.split('-').map(Number);
  return new Date(ano, mes - 1, dia);
}

export const hojeISO = () => paraISO(new Date());

// Dias de `a` até `b`. Positivo = b é no futuro. Math.round protege do horário
// de verão, que faz alguns dias terem 23 ou 25 horas.
export function diasEntre(isoA, isoB) {
  return Math.round((deISO(isoB) - deISO(isoA)) / 86400000);
}

export function somarDias(iso, n) {
  const d = deISO(iso);
  return paraISO(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
}

export function diaDaSemana(iso) {
  return deISO(iso).getDay();
}

// Semanas de domingo a sábado cobrindo o mês inteiro, incluindo as pontas dos
// meses vizinhos pra grade não ficar torta. Semanas totalmente fora do mês são
// descartadas.
export function gradeDoMes(ano, mes) {
  const primeiro = new Date(ano, mes - 1, 1);
  const inicio = new Date(ano, mes - 1, 1 - primeiro.getDay());
  const semanas = [];

  for (let s = 0; s < 6; s++) {
    const semana = [];
    for (let d = 0; d < 7; d++) {
      const dia = new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate() + s * 7 + d);
      semana.push({ iso: paraISO(dia), numero: dia.getDate(), doMes: dia.getMonth() === mes - 1 });
    }
    semanas.push(semana);
  }
  while (semanas.length && !semanas[semanas.length - 1].some((d) => d.doMes)) semanas.pop();
  return semanas;
}

export function mesAnterior(ano, mes) {
  return mes === 1 ? { ano: ano - 1, mes: 12 } : { ano, mes: mes - 1 };
}

export function mesSeguinte(ano, mes) {
  return mes === 12 ? { ano: ano + 1, mes: 1 } : { ano, mes: mes + 1 };
}

const porDataEHora = (a, b) => a.data.localeCompare(b.data) || (a.hora || '99:99').localeCompare(b.hora || '99:99');

// O que está chegando. É o "lembrete" do planner: o aluno abre e vê o que vem.
export function proximos(itens, hoje, dentroDeDias = 14) {
  return itens
    .filter((i) => !i.concluido)
    .map((i) => ({ ...i, emDias: diasEntre(hoje, i.data) }))
    .filter((i) => i.emDias >= 0 && i.emDias <= dentroDeDias)
    .sort(porDataEHora);
}

// Passou da data e ninguém marcou como feito. Aparece separado e em vermelho:
// esconder isso junto com o resto é como o aluno perde a entrega de um trabalho.
export function atrasados(itens, hoje) {
  return itens
    .filter((i) => !i.concluido && diasEntre(hoje, i.data) < 0)
    .sort((a, b) => b.data.localeCompare(a.data));
}

export function itensDoDia(itens, iso) {
  return itens.filter((i) => i.data === iso).sort(porDataEHora);
}

export function rotuloPrazo(emDias) {
  if (emDias === 0) return 'hoje';
  if (emDias === 1) return 'amanhã';
  if (emDias < 0) return emDias === -1 ? 'ontem' : `há ${Math.abs(emDias)} dias`;
  if (emDias < 7) return `em ${emDias} dias`;
  if (emDias < 14) return 'na semana que vem';
  return `em ${Math.floor(emDias / 7)} semanas`;
}

export function rotuloData(iso) {
  const d = deISO(iso);
  return `${d.getDate()} de ${MESES[d.getMonth()]}`;
}
