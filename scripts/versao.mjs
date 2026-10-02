// Muda a versão do app nos três lugares onde ela mora, de uma vez só.
//
//   npm run versao 0.3.1
//
// Recusa voltar versão: o atualizador só instala o que for MAIOR que a versão
// instalada, então publicar 0.3.0 depois de 0.3.1 deixaria todo mundo parado.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const nova = process.argv[2];

if (!/^\d+\.\d+\.\d+$/.test(nova || '')) {
  console.error('uso: npm run versao <maior.menor.correcao>   ex.: npm run versao 0.3.1');
  process.exit(1);
}

const pkgPath = join(root, 'package.json');
const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
const atual = pkg.version;

const numeros = (v) => v.split('.').map(Number);
const maior = (a, b) => {
  const [x, y] = [numeros(a), numeros(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
};
if (!maior(nova, atual)) {
  console.error(`A versão nova (${nova}) precisa ser maior que a atual (${atual}).`);
  process.exit(1);
}

pkg.version = nova;
writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');

const confPath = join(root, 'src-tauri', 'tauri.conf.json');
const conf = JSON.parse(readFileSync(confPath, 'utf8'));
conf.version = nova;
writeFileSync(confPath, JSON.stringify(conf, null, 2) + '\n');

const cargoPath = join(root, 'src-tauri', 'Cargo.toml');
const cargo = readFileSync(cargoPath, 'utf8');
const cargoNovo = cargo.replace(/^version\s*=\s*"[^"]+"/m, `version = "${nova}"`);
if (cargoNovo === cargo) {
  console.error('Não achei a linha de versão no Cargo.toml.');
  process.exit(1);
}
writeFileSync(cargoPath, cargoNovo);

console.log(`${atual} → ${nova}  (package.json, tauri.conf.json, Cargo.toml)`);
