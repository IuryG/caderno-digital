// Testes da camada de sincronização.
//
// Rodar:  node --test test/
//
// A ideia é provar as garantias que importam pro aluno:
//   1. escrever funciona offline e nada se perde;
//   2. o que ficou pendente sobe sozinho quando a rede volta;
//   3. abrir em outro dispositivo traz o que está na nuvem;
//   4. trabalho local não sincronizado nunca é sobrescrito pela nuvem.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, normalizeEnvelope } from './harness.mjs';

const USER = 'user-1';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// --- dublês -----------------------------------------------------------------

function fakeLocalStorage() {
  const mem = new Map();
  globalThis.window = {
    storage: {
      async get(key) {
        if (!mem.has(key)) throw new Error('not found');
        return { key, value: mem.get(key) };
      },
      async set(key, value) { mem.set(key, value); return { key, value }; },
      async delete(key) { mem.delete(key); return { key, deleted: true }; },
      async list(prefix) {
        return { keys: [...mem.keys()].filter((k) => k.startsWith(prefix)) };
      },
    },
  };
  return mem;
}

function fakeCloud() {
  const rows = new Map();   // docKey -> { data, version }
  const state = { online: true, puts: 0 };
  return {
    state,
    rows,
    async get(docKey) {
      if (!state.online) throw new Error('offline');
      return rows.get(docKey) || null;
    },
    async put(userId, docKey, data) {
      if (!state.online) throw new Error('offline');
      state.puts += 1;
      const prev = rows.get(docKey);
      const row = { data, version: prev ? prev.version + 1 : 1 };
      rows.set(docKey, row);
      return row;
    },
    async remove(docKey) {
      if (!state.online) throw new Error('offline');
      rows.delete(docKey);
    },
    async history() { return []; },
    async everything() { return [...rows.entries()].map(([doc_key, r]) => ({ doc_key, ...r })); },
  };
}

function build() {
  const mem = fakeLocalStorage();
  const cloud = fakeCloud();
  const seen = [];
  const store = createStore({ userId: USER, cloud, onStatus: (s) => seen.push(s) });
  return { mem, cloud, store, seen };
}

// --- testes -----------------------------------------------------------------

test('salvar grava localmente na hora, sem esperar a nuvem', async () => {
  const { mem, store } = build();
  await store.save('cadernos-index', { cadernos: [{ id: 'cad-1', name: 'Biologia' }] });

  const raw = mem.get(`${USER}:cadernos-index`);
  assert.ok(raw, 'devia ter gravado local imediatamente');
  const env = JSON.parse(raw);
  assert.equal(env.data.cadernos[0].name, 'Biologia');
  assert.equal(env.dirty, true, 'ainda não subiu, então está pendente');
});

test('o que foi salvo sobe pra nuvem sozinho', async () => {
  const { cloud, store } = build();
  await store.save('notebook:mat-1', { notes: [{ id: 1 }] });
  await wait(1500);   // PUSH_DELAY = 1200ms

  const row = cloud.rows.get('notebook:mat-1');
  assert.ok(row, 'devia ter subido');
  assert.equal(row.data.notes.length, 1);
});

test('offline: salva local, marca pendente e sobe quando a rede volta', async () => {
  const { mem, cloud, store, seen } = build();
  cloud.state.online = false;

  await store.save('notebook:mat-1', { notes: [{ id: 1, txt: 'aula de ontem' }] });
  await wait(1500);

  assert.equal(cloud.rows.size, 0, 'não devia ter subido nada offline');
  assert.equal(JSON.parse(mem.get(`${USER}:notebook:mat-1`)).dirty, true);
  assert.ok(seen.includes('offline'), 'devia ter avisado que está offline');

  cloud.state.online = true;
  await store.flushPending();

  const row = cloud.rows.get('notebook:mat-1');
  assert.ok(row, 'a varredura devia ter subido o pendente');
  assert.equal(row.data.notes[0].txt, 'aula de ontem');
  assert.equal(JSON.parse(mem.get(`${USER}:notebook:mat-1`)).dirty, false);
});

test('outro dispositivo: sem cópia local, carrega da nuvem', async () => {
  const { mem, cloud, store } = build();
  cloud.rows.set('cadernos-index', { data: { cadernos: [{ id: 'cad-9', name: 'Química' }] }, version: 7 });

  const data = await store.load('cadernos-index');
  assert.equal(data.cadernos[0].name, 'Química');

  const env = JSON.parse(mem.get(`${USER}:cadernos-index`));
  assert.equal(env.version, 7, 'guarda a versão do servidor');
  assert.equal(env.dirty, false);
});

test('trabalho local não sincronizado vence a nuvem', async () => {
  const { cloud, store } = build();
  cloud.state.online = false;
  await store.save('notebook:mat-1', { notes: [{ id: 1, txt: 'escrito no avião' }] });
  await wait(1500);

  // enquanto isso, a nuvem tem uma versão mais velha vinda de outro lugar
  cloud.state.online = true;
  cloud.rows.set('notebook:mat-1', { data: { notes: [] }, version: 3 });

  const data = await store.load('notebook:mat-1');
  assert.equal(data.notes[0].txt, 'escrito no avião', 'não pode perder o que foi escrito offline');

  await wait(1500);
  assert.equal(cloud.rows.get('notebook:mat-1').data.notes[0].txt, 'escrito no avião');
});

test('offline sem nada local: carrega null em vez de estourar', async () => {
  const { cloud, store, seen } = build();
  cloud.state.online = false;
  const data = await store.load('notebook:mat-novo');
  assert.equal(data, null);
  assert.ok(seen.includes('offline'));
});

test('dados do formato antigo (pré-nuvem) migram sozinhos', async () => {
  const { mem, cloud, store } = build();
  // como o app gravava antes: JSON cru, sem envelope
  mem.set(`${USER}:cadernos-index`, JSON.stringify({ cadernos: [{ id: 'cad-1', name: 'História' }] }));

  const data = await store.load('cadernos-index');
  assert.equal(data.cadernos[0].name, 'História', 'tem que ler o formato antigo');

  await wait(1500);
  assert.ok(cloud.rows.get('cadernos-index'), 'e migrar pra nuvem sem o aluno fazer nada');
});

test('rede caída vira "offline"; erro do servidor vira "error"', async () => {
  // Sem status = o fetch nem chegou lá. Com status = o Supabase respondeu e recusou.
  // A diferença importa: uma é calma e temporária, a outra pede atenção.
  const semRede = build();
  semRede.cloud.state.online = false;
  await semRede.store.save('notebook:mat-1', { notes: [] });
  await wait(1500);
  assert.ok(semRede.seen.includes('offline'));
  assert.ok(!semRede.seen.includes('error'), 'rede caída não é erro do app');

  const recusado = build();
  recusado.cloud.put = async () => {
    const err = new Error('supabase 401: JWT expired');
    err.status = 401;
    throw err;
  };
  await recusado.store.save('notebook:mat-1', { notes: [] });
  await wait(1500);
  assert.ok(recusado.seen.includes('error'), '401 tem que aparecer como erro de verdade');
});

test('normalizeEnvelope distingue formato novo de antigo', () => {
  const novo = { data: { a: 1 }, version: 2, dirty: false, stamp: '123-1' };
  assert.deepEqual(normalizeEnvelope(novo), novo);

  const antigo = normalizeEnvelope({ cadernos: [] });
  assert.deepEqual(antigo.data, { cadernos: [] });
  assert.equal(antigo.dirty, true, 'formato antigo entra como pendente pra migrar');
});

test('apagar remove local e nuvem', async () => {
  const { mem, cloud, store } = build();
  await store.save('notebook:mat-1', { notes: [] });
  await wait(1500);
  assert.ok(cloud.rows.get('notebook:mat-1'));

  await store.remove('notebook:mat-1');
  assert.equal(mem.has(`${USER}:notebook:mat-1`), false);
  assert.equal(cloud.rows.has('notebook:mat-1'), false);
});

test('edição durante o upload não é perdida', async () => {
  const { mem, cloud, store } = build();

  let liberar;
  const travado = new Promise((r) => { liberar = r; });
  const putOriginal = cloud.put.bind(cloud);
  cloud.put = async (...args) => { await travado; return putOriginal(...args); };

  await store.save('notebook:mat-1', { notes: [{ id: 1 }] });
  await wait(1400);                                  // push disparou e travou no put

  await store.save('notebook:mat-1', { notes: [{ id: 1 }, { id: 2 }] });  // aluno continua escrevendo
  liberar();
  await wait(1600);

  assert.equal(
    cloud.rows.get('notebook:mat-1').data.notes.length, 2,
    'a versão mais nova tem que acabar na nuvem'
  );
  assert.equal(JSON.parse(mem.get(`${USER}:notebook:mat-1`)).dirty, false);
});
