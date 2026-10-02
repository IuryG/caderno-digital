// Contas de data do planner.
//
// O teste que mais importa aqui é o de fuso: o Brasil inteiro está a oeste de
// Greenwich, então qualquer data tratada como UTC anda um dia pra trás. Numa
// tela de provas e entregas, isso é a diferença entre chegar e perder.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  paraISO, deISO, diasEntre, somarDias, diaDaSemana, gradeDoMes,
  mesAnterior, mesSeguinte, proximos, atrasados, itensDoDia, rotuloPrazo,
} from '../src/planner-datas.js';

const item = (id, data, extra = {}) => ({ id, data, titulo: `item ${id}`, tipo: 'prova', concluido: false, ...extra });

test('deISO cria a data no fuso local, não em UTC', () => {
  const d = deISO('2026-09-07');
  assert.equal(d.getFullYear(), 2026);
  assert.equal(d.getMonth(), 8, 'setembro é mês 8 (base zero)');
  assert.equal(d.getDate(), 7, 'tem que ser dia 7, não 6');
  assert.equal(paraISO(d), '2026-09-07', 'ida e volta sem perder o dia');
});

test('paraISO preenche mês e dia com zero à esquerda', () => {
  assert.equal(paraISO(new Date(2026, 0, 5)), '2026-01-05');
  assert.equal(paraISO(new Date(2026, 11, 31)), '2026-12-31');
});

test('diasEntre atravessa mês e ano', () => {
  assert.equal(diasEntre('2026-09-07', '2026-09-08'), 1);
  assert.equal(diasEntre('2026-09-08', '2026-09-07'), -1);
  assert.equal(diasEntre('2026-09-07', '2026-09-07'), 0);
  assert.equal(diasEntre('2026-01-31', '2026-02-01'), 1);
  assert.equal(diasEntre('2026-12-31', '2027-01-01'), 1);
});

test('diasEntre sobrevive ao horário de verão', () => {
  // Em fusos com DST alguns dias têm 23 ou 25 horas. Sem arredondar, uma
  // divisão por 86400000 devolve 0.958 ou 1.042 e a conta trunca errado.
  assert.equal(diasEntre('2026-02-14', '2026-02-16'), 2);
  assert.equal(diasEntre('2026-10-17', '2026-10-19'), 2);
  assert.equal(diasEntre('2026-11-01', '2026-11-03'), 2);
});

test('somarDias atravessa a virada do ano', () => {
  assert.equal(somarDias('2026-09-07', 1), '2026-09-08');
  assert.equal(somarDias('2026-12-31', 1), '2027-01-01');
  assert.equal(somarDias('2027-01-01', -1), '2026-12-31');
  assert.equal(somarDias('2026-03-01', -1), '2026-02-28');
});

test('ano bissexto', () => {
  assert.equal(somarDias('2028-02-28', 1), '2028-02-29');
  assert.equal(diasEntre('2028-02-01', '2028-03-01'), 29);
  assert.equal(diasEntre('2026-02-01', '2026-03-01'), 28);
});

test('gradeDoMes começa no domingo e cobre o mês inteiro', () => {
  const grade = gradeDoMes(2026, 9);
  assert.ok(grade.length >= 4 && grade.length <= 6);
  for (const semana of grade) assert.equal(semana.length, 7, 'toda semana tem 7 dias');

  assert.equal(diaDaSemana(grade[0][0].iso), 0, 'a grade abre num domingo');

  const doMes = grade.flat().filter((d) => d.doMes);
  assert.equal(doMes.length, 30, 'setembro tem 30 dias');
  assert.equal(doMes[0].numero, 1);
  assert.equal(doMes[doMes.length - 1].numero, 30);
});

test('gradeDoMes não devolve semana inteiramente fora do mês', () => {
  for (let mes = 1; mes <= 12; mes++) {
    const grade = gradeDoMes(2026, mes);
    const ultima = grade[grade.length - 1];
    assert.ok(ultima.some((d) => d.doMes), `mês ${mes}: última semana não pode ser toda do mês seguinte`);
  }
});

test('navegação de mês vira o ano', () => {
  assert.deepEqual(mesAnterior(2026, 1), { ano: 2025, mes: 12 });
  assert.deepEqual(mesSeguinte(2026, 12), { ano: 2027, mes: 1 });
  assert.deepEqual(mesSeguinte(2026, 9), { ano: 2026, mes: 10 });
});

test('proximos traz só o que está por vir, na ordem', () => {
  const hoje = '2026-09-07';
  const itens = [
    item('daqui-13-dias', '2026-09-20'),
    item('hoje', '2026-09-07'),
    item('passado', '2026-09-01'),
    item('amanha', '2026-09-08'),
    item('longe', '2026-11-01'),
  ];
  const r = proximos(itens, hoje).map((i) => i.id);
  assert.deepEqual(r, ['hoje', 'amanha', 'daqui-13-dias'], 'ordenado por data, sem o passado');
});

test('a janela de proximos é inclusiva no último dia', () => {
  const hoje = '2026-09-07';
  const itens = [item('dia-14', '2026-09-21'), item('dia-15', '2026-09-22')];
  assert.deepEqual(proximos(itens, hoje, 14).map((i) => i.id), ['dia-14']);
  assert.deepEqual(proximos(itens, hoje, 30).map((i) => i.id), ['dia-14', 'dia-15']);
});

test('proximos desempata por hora', () => {
  const itens = [
    item('tarde', '2026-09-08', { hora: '14:00' }),
    item('manha', '2026-09-08', { hora: '08:00' }),
    item('semhora', '2026-09-08'),
  ];
  const r = proximos(itens, '2026-09-07').map((i) => i.id);
  assert.deepEqual(r, ['manha', 'tarde', 'semhora'], 'sem hora vai pro fim do dia');
});

test('proximos ignora o que já foi concluído', () => {
  const itens = [item('feito', '2026-09-08', { concluido: true }), item('aberto', '2026-09-08')];
  assert.deepEqual(proximos(itens, '2026-09-07').map((i) => i.id), ['aberto']);
});

test('atrasados pega o que venceu e não foi feito', () => {
  const hoje = '2026-09-07';
  const itens = [
    item('venceu-ontem', '2026-09-06'),
    item('venceu-semana', '2026-09-01'),
    item('feito', '2026-09-02', { concluido: true }),
    item('hoje', '2026-09-07'),
    item('futuro', '2026-09-10'),
  ];
  const r = atrasados(itens, hoje).map((i) => i.id);
  assert.deepEqual(r, ['venceu-ontem', 'venceu-semana'], 'o mais recente primeiro');
  assert.ok(!r.includes('hoje'), 'o que vence hoje ainda não está atrasado');
});

test('itensDoDia filtra e ordena por hora', () => {
  const itens = [
    item('b', '2026-09-08', { hora: '10:00' }),
    item('a', '2026-09-08', { hora: '07:30' }),
    item('outro', '2026-09-09'),
  ];
  assert.deepEqual(itensDoDia(itens, '2026-09-08').map((i) => i.id), ['a', 'b']);
});

test('rotuloPrazo fala como gente', () => {
  assert.equal(rotuloPrazo(0), 'hoje');
  assert.equal(rotuloPrazo(1), 'amanhã');
  assert.equal(rotuloPrazo(3), 'em 3 dias');
  assert.equal(rotuloPrazo(-1), 'ontem');
  assert.equal(rotuloPrazo(-5), 'há 5 dias');
  assert.equal(rotuloPrazo(9), 'na semana que vem');
  assert.equal(rotuloPrazo(21), 'em 3 semanas');
});
