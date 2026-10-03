// Empacota o app em dist/: um index.html com tudo embutido, mais os dois
// arquivos do pdf.js ao lado.
//
// Nada vem de CDN em tempo de execução. Como aplicativo instalado, o caderno
// tem que abrir sem internet — ver scripts/vendor.mjs.

import { writeFileSync, mkdirSync, readFileSync, rmSync, copyFileSync, existsSync } from 'node:fs';
import { baixarFaltantes, VENDOR } from './vendor.mjs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import * as esbuild from 'esbuild';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const dist = join(root, 'dist');
const tmp = join(dist, '.app.js');
mkdirSync(dist, { recursive: true });

// Versão do app. Vai pra tela e junto de todo reporte de bug — sem isso não dá
// pra saber o que o aluno está rodando quando ele diz que algo quebrou.
const { version: VERSAO } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

// A versão mora em três arquivos. Num app que se atualiza sozinho, deixá-los
// divergir é sério: o instalador diz uma coisa, a tela diz outra, e o
// atualizador compara contra a terceira — aí ninguém sabe o que o aluno roda.
// Melhor falhar aqui do que publicar assim.
for (const [arquivo, achar] of [
  ['src-tauri/tauri.conf.json', (t) => JSON.parse(t).version],
  ['src-tauri/Cargo.toml', (t) => (t.match(/^version\s*=\s*"([^"]+)"/m) || [])[1]],
]) {
  const caminho = join(root, arquivo);
  if (!existsSync(caminho)) continue;
  const achada = achar(readFileSync(caminho, 'utf8'));
  if (achada !== VERSAO) {
    console.error(`\nVersões divergentes:\n  package.json      ${VERSAO}\n  ${arquivo}  ${achada}\n`);
    process.exit(1);
  }
}

// Nada de CDN: o app precisa abrir sem internet. Ver scripts/vendor.mjs.
await baixarFaltantes();

// `npm run dev` pula a tela de login. Precisa ser pedido explicitamente: o
// build normal sempre sai com a autenticação ligada.
const devNoAuth = process.argv.includes('--dev');

// Ponto de entrada: pendura o Root no #app.
const entry = join(dist, '.entry.jsx');
writeFileSync(entry, `
import React from 'react';
import ReactDOM from 'react-dom/client';
import Root from '../src/App.jsx';
ReactDOM.createRoot(document.getElementById('app')).render(React.createElement(Root));
`);

// React entra como global (window.React) pelas tags <script> abaixo,
// não como módulo — o shim faz a ponte para o import do bundle.
const globalShim = join(dist, '.react-global.js');
writeFileSync(globalShim, `
const R = window.React;
export const { useState, useRef, useCallback, useEffect, useLayoutEffect, useContext, useMemo, createContext, createElement } = R;
export default R;
`);
const domShim = join(dist, '.reactdom-global.js');
writeFileSync(domShim, `export const { createRoot } = window.ReactDOM;\nexport default window.ReactDOM;\n`);

await esbuild.build({
  entryPoints: [entry],
  outfile: tmp,
  bundle: true,
  format: 'iife',
  minify: true,
  target: ['es2019'],
  logLevel: 'warning',
  alias: { react: globalShim, 'react-dom/client': domShim },
  // o pdf.js é importado em tempo de execução, de dist/, não empacotado aqui
  external: ['https://*'],
  define: { __DEV_NO_AUTH__: String(devNoAuth), __VERSAO__: JSON.stringify(VERSAO) },
});

const app = readFileSync(tmp, 'utf8');

const html = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Caderno digital</title>
<meta name="caderno-modo" content="${devNoAuth ? 'dev' : 'producao'}">
<style>
  html, body { margin: 0; padding: 0; background: #101218; }
  #app { min-height: 100vh; }
</style>
</head>
<body>
<div id="app"></div>
<script>${readFileSync(join(VENDOR, 'react.production.min.js'), 'utf8')}</script>
<script>${readFileSync(join(VENDOR, 'react-dom.production.min.js'), 'utf8')}</script>
<script>
// Armazenamento local do aluno. É a primeira parada de todo salvamento;
// a nuvem (Supabase) é a segunda. Ver createStore em src/App.jsx.
window.storage = {
  async get(key) {
    const raw = localStorage.getItem('cdn_' + key);
    if (raw === null) throw new Error('not found');
    return { key, value: raw };
  },
  async set(key, value) { localStorage.setItem('cdn_' + key, value); return { key, value }; },
  async delete(key) { localStorage.removeItem('cdn_' + key); return { key, deleted: true }; },
  async list(prefix) {
    const p = 'cdn_' + (prefix || '');
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.indexOf(p) === 0) keys.push(k.slice(4));
    }
    return { keys, prefix };
  }
};
</script>
<script>${app}</script>
</body>
</html>
`;

writeFileSync(join(dist, 'index.html'), html);

// O pdf.js fica ao lado do index.html em vez de embutido: são 1,7 MB que só
// interessam a quem abre um PDF, e como módulo ES ele precisa de um arquivo
// próprio pra ser importado sob demanda.
for (const nome of ['pdf.min.mjs', 'pdf.worker.min.mjs', 'pdf-lib.esm.min.js']) {
  copyFileSync(join(VENDOR, nome), join(dist, nome));
}

for (const f of [tmp, entry, globalShim, domShim]) rmSync(f, { force: true });

const kb = (html.length / 1024).toFixed(1);
console.log(`dist/index.html  ${kb} kb  (v${VERSAO})${devNoAuth ? '  [modo dev: sem login, sem nuvem]' : ''}`);
console.log('dist/pdf.js + pdf-lib  2,2 mb  (carregados só ao abrir ou salvar um PDF)');
