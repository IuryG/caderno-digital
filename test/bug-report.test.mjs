// Validação dos anexos do reporte de bug.
//
// Isto roda antes do upload, então é o que decide se o aluno vê uma mensagem
// clara ou um erro do servidor depois de esperar o upload de um vídeo de 80 MB.

import test from 'node:test';
import assert from 'node:assert/strict';
import { recusarAnexo, formatBytes } from './harness.mjs';

const arquivo = (name, type, size) => ({ name, type, size });
const MB = 1024 * 1024;

test('aceita imagem e vídeo dentro do limite', () => {
  assert.equal(recusarAnexo(arquivo('print.png', 'image/png', 400 * 1024)), null);
  assert.equal(recusarAnexo(arquivo('tela.jpg', 'image/jpeg', 2 * MB)), null);
  assert.equal(recusarAnexo(arquivo('bug.mp4', 'video/mp4', 20 * MB)), null);
  assert.equal(recusarAnexo(arquivo('bug.mov', 'video/quicktime', 5 * MB)), null);
});

test('recusa tipo que não é imagem nem vídeo', () => {
  const recusa = recusarAnexo(arquivo('anotacoes.pdf', 'application/pdf', 1024));
  assert.ok(recusa, 'PDF não é print nem vídeo');
  assert.match(recusa, /anotacoes\.pdf/, 'a mensagem tem que dizer qual arquivo');
});

test('recusa arquivo grande demais e diz o tamanho', () => {
  const recusa = recusarAnexo(arquivo('gravacao.mp4', 'video/mp4', 80 * MB));
  assert.ok(recusa);
  assert.match(recusa, /80\.0 MB/, 'o aluno precisa saber o quanto passou');
  assert.match(recusa, /25\.0 MB/, 'e qual é o limite');
});

test('o limite é o mesmo do bucket no Supabase', () => {
  // 25 MB = 26214400 bytes, o valor em supabase/bug_reports.sql.
  // Se um dos dois mudar sem o outro, o upload falha só no servidor.
  assert.equal(recusarAnexo(arquivo('no.limite.mp4', 'video/mp4', 26214400)), null);
  assert.ok(recusarAnexo(arquivo('passou.mp4', 'video/mp4', 26214401)));
});

test('formatBytes é legível em cada faixa', () => {
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2 KB');
  assert.equal(formatBytes(1536 * 1024), '1.5 MB');
});
