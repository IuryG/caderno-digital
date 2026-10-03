// Baixa as bibliotecas de terceiros para vendor/, uma vez.
//
// Por que não deixar no CDN: como aplicativo instalado, buscar o React na
// internet na hora de abrir significa tela branca pra quem está sem sinal —
// justamente quando o aluno mais precisa das anotações que já estão na máquina
// dele. Vendorizado, o app abre sempre.
//
// vendor/ fica versionado de propósito: o build tem que funcionar sem rede, e
// uma versão publicada não pode mudar porque um CDN mudou.

import { mkdirSync, existsSync, writeFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
export const VENDOR = join(here, '..', 'vendor');

export const REACT_VERSION = '18.3.1';
export const PDFJS_VERSION = '6.3.289';
export const PDFLIB_VERSION = '1.17.1';

const CDN = 'https://cdnjs.cloudflare.com/ajax/libs';

export const PACOTES = [
  { arquivo: 'react.production.min.js', url: `${CDN}/react/${REACT_VERSION}/umd/react.production.min.js`, minimo: 8000 },
  { arquivo: 'react-dom.production.min.js', url: `${CDN}/react-dom/${REACT_VERSION}/umd/react-dom.production.min.js`, minimo: 100000 },
  { arquivo: 'pdf.min.mjs', url: `${CDN}/pdf.js/${PDFJS_VERSION}/pdf.min.mjs`, minimo: 300000 },
  { arquivo: 'pdf.worker.min.mjs', url: `${CDN}/pdf.js/${PDFJS_VERSION}/pdf.worker.min.mjs`, minimo: 900000 },
  // escreve as anotações dentro do PDF salvo (o pdf.js só lê)
  { arquivo: 'pdf-lib.esm.min.js', url: `${CDN}/pdf-lib/${PDFLIB_VERSION}/pdf-lib.esm.min.js`, minimo: 400000 },
];

export function faltando() {
  return PACOTES.filter((p) => {
    const destino = join(VENDOR, p.arquivo);
    // Arquivo truncado (download interrompido) conta como faltando: melhor
    // baixar de novo do que empacotar um React pela metade.
    return !existsSync(destino) || statSync(destino).size < p.minimo;
  });
}

export async function baixarFaltantes() {
  mkdirSync(VENDOR, { recursive: true });
  const pendentes = faltando();
  if (pendentes.length === 0) return [];

  for (const p of pendentes) {
    const res = await fetch(p.url);
    if (!res.ok) throw new Error(`${p.arquivo}: HTTP ${res.status} em ${p.url}`);
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length < p.minimo) {
      throw new Error(`${p.arquivo}: veio com ${bytes.length} bytes, esperado ao menos ${p.minimo}`);
    }
    writeFileSync(join(VENDOR, p.arquivo), bytes);
    console.log(`  baixado  ${p.arquivo}  ${(bytes.length / 1024).toFixed(0)} KB`);
  }
  return pendentes;
}

// rodado direto: `node scripts/vendor.mjs`
if (process.argv[1] && process.argv[1].endsWith('vendor.mjs')) {
  const baixados = await baixarFaltantes();
  console.log(baixados.length ? `${baixados.length} arquivo(s) atualizados em vendor/` : 'vendor/ já está completo');
}
