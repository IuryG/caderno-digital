// Servidor estático pra dist/. Sem dependências.
//
// Por que não abrir o dist/index.html direto pelo file://: em file:// o
// localStorage é compartilhado entre todas as páginas locais e vários
// navegadores simplesmente o desabilitam. Quando isso acontece, a sessão do
// login não persiste e o app pede login a cada abertura. Servindo em
// http://localhost o app ganha uma origem de verdade e o problema some.

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, normalize } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, '..', 'dist');
const port = Number(process.env.PORT) || 5173;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',   // sem isto o import do pdf.js é recusado
  '.pdf': 'application/pdf',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
};

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  const rel = url.pathname === '/' ? '/index.html' : url.pathname;
  const file = normalize(join(dist, rel));

  if (!file.startsWith(dist)) {   // nada de subir de diretório
    res.writeHead(403).end('403');
    return;
  }
  try {
    const body = await readFile(file);
    const ext = file.slice(file.lastIndexOf('.'));
    res.writeHead(200, {
      'Content-Type': TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    }).end(body);
  } catch (err) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
       .end('404 — rode `npm run build` primeiro');
  }
}).listen(port, () => {
  console.log(`http://localhost:${port}`);
});
