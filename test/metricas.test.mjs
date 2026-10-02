// Contas do dashboard.
//
// Os dois casos que mais importam aqui não são de matemática, são de honestidade:
// a sequência não pode zerar à meia-noite, e "0% de acertos" não pode aparecer
// pra quem simplesmente não respondeu nada.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  diaDe, ultimosDias, somar, percentualAcertos, sequencia, formatarDuracao,
  porMateriaAgregado, podar, registrarTempoNoDia, registrarRevisaoNoDia, gerarExemplo,
} from '../src/metricas.js';

const HOJE = '2026-09-07';
const dia = (segundos, revisoes = 0, acertos = 0, porMateria = {}) => ({ segundos, revisoes, acertos, porMateria });

test('dia sem registro devolve zeros, não quebra', () => {
  const d = diaDe({ dias: {} }, HOJE);
  assert.equal(d.segundos, 0);
  assert.equal(d.revisoes, 0);
  assert.equal(diaDe(undefined, HOJE).segundos, 0, 'nem com métricas ausentes');
});

test('ultimosDias inclui os dias parados, em ordem', () => {
  const m = { dias: { '2026-09-07': dia(600), '2026-09-05': dia(1200) } };
  const r = ultimosDias(m, HOJE, 4);
  assert.deepEqual(r.map((d) => d.iso), ['2026-09-04', '2026-09-05', '2026-09-06', '2026-09-07']);
  assert.deepEqual(r.map((d) => d.segundos), [0, 1200, 0, 600], 'buraco no meio tem que aparecer');
});

test('somar acumula os três números', () => {
  const t = somar([dia(600, 10, 8), dia(300, 5, 5), dia(0)]);
  assert.deepEqual(t, { segundos: 900, revisoes: 15, acertos: 13 });
});

test('percentual de acertos arredonda', () => {
  assert.equal(percentualAcertos(35, 29), 83);
  assert.equal(percentualAcertos(10, 10), 100);
  assert.equal(percentualAcertos(3, 1), 33);
});

test('sem revisões o percentual é null, nunca 0%', () => {
  // Mostrar "0% de acertos" pra quem não respondeu nada é dizer que ele errou
  // tudo. A tela tem que poder distinguir "não respondeu" de "errou".
  assert.equal(percentualAcertos(0, 0), null);
});

// --- sequência ---------------------------------------------------------------

test('sequência conta dias consecutivos até hoje', () => {
  const m = { dias: {
    '2026-09-07': dia(600), '2026-09-06': dia(900), '2026-09-05': dia(300),
    '2026-09-03': dia(600),
  } };
  assert.equal(sequencia(m, HOJE), 3, 'quebra no dia 4, que está vazio');
});

test('sequência não zera só porque hoje ainda não começou', () => {
  // Este é o caso que mais importa: às 00:01, ninguém estudou hoje ainda.
  // Zerar aqui destrói a sequência de todo mundo toda madrugada.
  const m = { dias: { '2026-09-06': dia(900), '2026-09-05': dia(600), '2026-09-04': dia(600) } };
  assert.equal(sequencia(m, HOJE), 3, 'conta a partir de ontem quando hoje está vazio');
});

test('sequência quebra de verdade quando pula um dia inteiro', () => {
  const m = { dias: { '2026-09-05': dia(900), '2026-09-04': dia(600) } };
  assert.equal(sequencia(m, HOJE), 0, 'ontem e hoje vazios: acabou');
});

test('só revisar já conta como dia de estudo', () => {
  const m = { dias: { '2026-09-07': dia(0, 12, 9), '2026-09-06': dia(0, 5, 4) } };
  assert.equal(sequencia(m, HOJE), 2, 'revisar flashcard é estudar');
});

test('dia registrado mas zerado não conta', () => {
  const m = { dias: { '2026-09-07': dia(0), '2026-09-06': dia(600) } };
  assert.equal(sequencia(m, HOJE), 1, 'abrir o app sem estudar não mantém a sequência');
});

test('sequência atravessa a virada do mês', () => {
  const m = { dias: { '2026-09-01': dia(600), '2026-08-31': dia(600), '2026-08-30': dia(600) } };
  assert.equal(sequencia(m, '2026-09-01'), 3);
});

// --- formatação --------------------------------------------------------------

test('formatarDuracao usa o formato que o aluno pediu', () => {
  assert.equal(formatarDuracao(2 * 3600 + 35 * 60), '2h35');
  assert.equal(formatarDuracao(48 * 60), '48min');
  assert.equal(formatarDuracao(0), '0min');
  assert.equal(formatarDuracao(3 * 3600), '3h', 'hora cheia não vira "3h00"');
  assert.equal(formatarDuracao(3600 + 5 * 60), '1h05', 'minuto de um dígito ganha zero');
  assert.equal(formatarDuracao(59), '0min', 'menos de um minuto ainda não é minuto');
});

// --- agregações --------------------------------------------------------------

test('porMateriaAgregado soma cada matéria entre os dias', () => {
  const r = porMateriaAgregado([
    dia(900, 0, 0, { 'mat-1': 600, 'mat-2': 300 }),
    dia(600, 0, 0, { 'mat-1': 600 }),
  ]);
  assert.deepEqual(r, { 'mat-1': 1200, 'mat-2': 300 });
});

test('podar descarta o que passou do limite e mantém o resto', () => {
  const m = { dias: { '2026-09-07': dia(600), '2026-09-01': dia(600), '2025-01-01': dia(600) } };
  const r = podar(m, HOJE, 400);
  assert.ok(r.dias['2026-09-07'] && r.dias['2026-09-01']);
  assert.ok(!r.dias['2025-01-01'], 'mais de 400 dias atrás sai');
});

// --- registro ----------------------------------------------------------------

test('registrar tempo soma no total e na matéria', () => {
  let d = { ...dia(0) };
  d = registrarTempoNoDia(d, 'mat-1', 15);
  d = registrarTempoNoDia(d, 'mat-1', 15);
  d = registrarTempoNoDia(d, 'mat-2', 30);
  assert.equal(d.segundos, 60);
  assert.deepEqual(d.porMateria, { 'mat-1': 30, 'mat-2': 30 });
});

test('registrar revisão conta acerto e erro', () => {
  let d = { ...dia(0) };
  d = registrarRevisaoNoDia(d, true);
  d = registrarRevisaoNoDia(d, false);
  d = registrarRevisaoNoDia(d, true);
  assert.equal(d.revisoes, 3);
  assert.equal(d.acertos, 2);
  assert.equal(percentualAcertos(d.revisoes, d.acertos), 67);
});

// --- exemplo -----------------------------------------------------------------

test('dados de exemplo são estáveis e plausíveis', () => {
  const a = gerarExemplo(HOJE);
  const b = gerarExemplo(HOJE);
  assert.deepEqual(a, b, 'mesma semente, mesmo desenho — a tela não pode dançar');

  const dias = Object.values(a.dias);
  assert.ok(dias.length >= 18 && dias.length <= 30, `${dias.length} dias com atividade em 30`);
  for (const d of dias) {
    assert.ok(d.acertos <= d.revisoes, 'não dá pra acertar mais do que respondeu');
    assert.ok(d.segundos > 0);
    const soma = Object.values(d.porMateria).reduce((x, y) => x + y, 0);
    assert.equal(soma, d.segundos, 'a divisão por matéria tem que fechar com o total');
  }
  assert.ok(a.dias[HOJE], 'hoje sempre tem dado, senão o exemplo abre zerado');
  assert.ok(sequencia(a, HOJE) >= 2);
});
