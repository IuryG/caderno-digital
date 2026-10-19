// Quando o planner avisa, e com que texto.
//
// Datas no fuso do aluno: segunda-feira, 19 de outubro de 2026. Um aviso que
// sai na hora errada (o clássico do UTC: 3 horas antes no Brasil) é pior que
// nenhum — o aluno aprende a ignorar.

import test from 'node:test';
import assert from 'node:assert/strict';
import { calcularAvisos, configDe, instante, textoDoTempo, quandoLegivel, CONFIG_PADRAO } from '../src/avisos.js';

const SEG_7H = new Date(2026, 9, 19, 7, 0);   // segunda, 19/10/2026, 07:00
const DADOS = {
  itens: [
    { id: 'p', tipo: 'prova', titulo: 'Biologia', data: '2026-10-19', hora: '14:00' },
    { id: 'm', tipo: 'meta', titulo: 'ler o capítulo 4', data: '2026-10-19', hora: null },
    { id: 't', tipo: 'trabalho', titulo: 'História', data: '2026-10-20', hora: null },
    { id: 'e', tipo: 'estudo', titulo: 'revisão', data: '2026-10-20', hora: null },   // estudo amanhã não entra no resumo de hoje
    { id: 'f', tipo: 'prova', titulo: 'feita', data: '2026-10-19', hora: '10:00', concluido: true },
    { id: 'a', tipo: 'trabalho', titulo: 'atrasado', data: '2026-10-15', hora: null },
  ],
  rotina: [
    { id: 'r1', diaSemana: 1, inicio: '19:00', fim: '20:30', titulo: 'Matemática' },   // segunda
    { id: 'r3', diaSemana: 3, inicio: '18:00', fim: '19:00', titulo: 'Química' },      // quarta
    { id: 'r5', diaSemana: 5, inicio: '18:00', fim: '19:00', titulo: 'Física' },       // sexta: fora da janela de 2 dias
  ],
};
const hora = (ms) => { const d = new Date(ms); return `${d.getDate()}/${d.getMonth() + 1} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

test('instante é no fuso local, não em UTC', () => {
  const d = new Date(instante('2026-10-19', '08:00'));
  assert.equal(d.getDate(), 19);
  assert.equal(d.getHours(), 8);
  assert.equal(d.getMinutes(), 0);
});

test('resumo do dia: hoje em ordem de hora, provas e trabalhos de amanhã, atrasados', () => {
  const resumo = calcularAvisos(DADOS, SEG_7H).find((a) => a.id === 'resumo:2026-10-19');
  assert.equal(hora(resumo.quando), '19/10 08:00');
  assert.equal(resumo.titulo, 'Hoje no planner');
  assert.equal(resumo.corpo, [
    'Prova: Biologia às 14:00',
    'Meta: ler o capítulo 4',
    'Amanhã — Trabalho: História',
    '1 atrasado',
  ].join('\n'), 'o que já foi feito fica de fora; estudo de amanhã também');
});

test('compromisso com hora avisa antes; rotina avisa no começo do horário', () => {
  const avisos = calcularAvisos(DADOS, SEG_7H);
  const prova = avisos.find((a) => a.id.startsWith('item:p:'));
  assert.equal(hora(prova.quando), '19/10 13:30');
  assert.equal(prova.titulo, 'Daqui a 30 min');
  assert.equal(prova.corpo, 'Prova: Biologia (às 14:00)');
  assert.ok(!avisos.some((a) => a.id.startsWith('item:f:')), 'compromisso feito não avisa');

  const rotina = avisos.filter((a) => a.id.startsWith('rotina:')).map((a) => `${hora(a.quando)} ${a.corpo}`);
  assert.deepEqual(rotina, ['19/10 19:00 Matemática · 19:00–20:30', '21/10 18:00 Química · 18:00–19:00'], 'sexta fica fora da janela de 2 dias');
});

test('só o que ainda vai acontecer, em ordem, sem id repetido', () => {
  const tarde = new Date(2026, 9, 19, 15, 0);
  const avisos = calcularAvisos(DADOS, tarde);
  assert.ok(avisos.every((a) => a.quando > tarde.getTime()));
  assert.ok(!avisos.some((a) => a.id === 'resumo:2026-10-19'), 'o resumo das 8h de hoje já passou');
  assert.equal(avisos[0].id, 'rotina:r1:2026-10-19', 'o próximo é a rotina das 19h');
  for (let i = 1; i < avisos.length; i++) assert.ok(avisos[i].quando >= avisos[i - 1].quando);
  assert.equal(new Set(avisos.map((a) => a.id)).size, avisos.length);
  const amanha = avisos.find((a) => a.id === 'resumo:2026-10-20');
  assert.equal(amanha.titulo, 'Hoje no planner');
  assert.match(amanha.corpo, /Trabalho: História/);
});

test('dia sem nada não tem resumo', () => {
  const vazio = { itens: [], rotina: [] };
  assert.deepEqual(calcularAvisos(vazio, SEG_7H), []);
});

test('a configuração liga e desliga cada tipo', () => {
  assert.deepEqual(calcularAvisos(DADOS, SEG_7H, { ...CONFIG_PADRAO, ativo: false }), []);
  const semResumo = calcularAvisos(DADOS, SEG_7H, { ...CONFIG_PADRAO, resumo: '' });
  assert.ok(!semResumo.some((a) => a.id.startsWith('resumo:')));
  const semAntes = calcularAvisos(DADOS, SEG_7H, { ...CONFIG_PADRAO, antes: 0 });
  assert.ok(!semAntes.some((a) => a.id.startsWith('item:')));
  const semRotina = calcularAvisos(DADOS, SEG_7H, { ...CONFIG_PADRAO, rotina: false });
  assert.ok(!semRotina.some((a) => a.id.startsWith('rotina:')));
  const umaHora = calcularAvisos(DADOS, SEG_7H, { ...CONFIG_PADRAO, antes: 60 }).find((a) => a.id.startsWith('item:p:'));
  assert.equal(hora(umaHora.quando), '19/10 13:00');
  assert.equal(umaHora.titulo, 'Daqui a 1 hora');
  assert.notEqual(umaHora.id, calcularAvisos(DADOS, SEG_7H).find((a) => a.id.startsWith('item:p:')).id, 'mudar a antecedência gera aviso novo');
});

test('config salva sobrescreve só o que mudou', () => {
  assert.deepEqual(configDe({ avisos: { antes: 15 } }), { ...CONFIG_PADRAO, antes: 15 });
  assert.deepEqual(configDe(null), CONFIG_PADRAO);
});

test('textos de tempo', () => {
  assert.equal(textoDoTempo(15), '15 min');
  assert.equal(textoDoTempo(120), '2 horas');
  assert.equal(quandoLegivel(instante('2026-10-19', '19:00'), SEG_7H), 'hoje 19:00');
  assert.equal(quandoLegivel(instante('2026-10-20', '08:00'), SEG_7H), 'amanhã 08:00');
  assert.equal(quandoLegivel(instante('2026-10-21', '18:00'), SEG_7H), 'qua 18:00');
});
