// Publica uma versão do app no canal de atualização.
//
//   npm run versao 0.3.1
//   npm run publicar -- "O que mudou nesta versão"
//
// Compila assinado, monta o latest.json e cria a release pública no GitHub. A
// partir daí, todo app instalado encontra a versão nova na próxima abertura.
//
// Onde as coisas ficam:
//   código             IuryG/caderno-digital            (privado)
//   instaladores       IuryG/caderno-digital-releases   (público — o app precisa baixar sem login)
//   chave de assinatura %USERPROFILE%\.tauri\caderno-digital.key  (NUNCA no repositório)

import { readFileSync, writeFileSync, mkdirSync, copyFileSync, existsSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { homedir } from 'node:os';

const REPO_RELEASES = 'IuryG/caderno-digital-releases';
const CHAVE = join(homedir(), '.tauri', 'caderno-digital.key');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const tag = `v${version}`;
const notas = process.argv.slice(2).join(' ').trim();

function parar(msg) {
  console.error(`\n✘ ${msg}\n`);
  process.exit(1);
}

function rodar(cmd, args, opcoes = {}) {
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', shell: true, ...opcoes });
  if (r.status !== 0) parar(`falhou: ${cmd} ${args.join(' ')}`);
  return r;
}

// --- checagens antes de gastar 2 minutos compilando --------------------------

if (!notas) parar('Escreva o que mudou: npm run publicar -- "Corrige o salvamento do planner"');
if (!existsSync(CHAVE)) parar(`Chave de assinatura não encontrada em ${CHAVE}`);

// Uma versão publicada é imutável: quem já baixou recebeu aquele arquivo. Se
// algo saiu errado, a correção é a próxima versão, não reescrever esta.
const jaExiste = spawnSync('gh', ['release', 'view', tag, '--repo', REPO_RELEASES], { cwd: root, shell: true });
if (jaExiste.status === 0) parar(`A versão ${tag} já foi publicada. Suba a versão: npm run versao <nova>`);

// --- compila assinado --------------------------------------------------------

console.log(`\nCompilando ${tag} assinado...\n`);
rodar('npx', ['tauri', 'build'], {
  env: { ...process.env, TAURI_SIGNING_PRIVATE_KEY: CHAVE, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: '' },
});

// O build de dev pula o login e não usa a nuvem. Se ele escapar para os alunos,
// ninguém sincroniza nada e ninguém percebe. O build marca o próprio modo.
const html = readFileSync(join(root, 'dist', 'index.html'), 'utf8');
if (!html.includes('<meta name="caderno-modo" content="producao">')) {
  parar('O dist/ não é um build de produção. Nada foi publicado.');
}

const pastaNsis = join(root, 'src-tauri', 'target', 'release', 'bundle', 'nsis');
const instalador = readdirSync(pastaNsis).find((f) => f.endsWith(`_${version}_x64-setup.exe`));
if (!instalador) parar(`Instalador da versão ${version} não encontrado em ${pastaNsis}`);
const assinatura = `${instalador}.sig`;
if (!existsSync(join(pastaNsis, assinatura))) parar('Assinatura (.sig) não foi gerada — confira a chave.');

// --- monta a release ---------------------------------------------------------

// Sem espaços no nome: o GitHub troca espaço por ponto ao publicar, e a URL do
// latest.json precisa bater exatamente com o nome final do arquivo.
const nomeFinal = `CadernoDigital_${version}_x64-setup.exe`;
const saida = join(root, 'release', tag);
mkdirSync(saida, { recursive: true });
copyFileSync(join(pastaNsis, instalador), join(saida, nomeFinal));

const latest = {
  version,
  notes: notas,
  pub_date: new Date().toISOString(),
  platforms: {
    'windows-x86_64': {
      signature: readFileSync(join(pastaNsis, assinatura), 'utf8').trim(),
      url: `https://github.com/${REPO_RELEASES}/releases/download/${tag}/${nomeFinal}`,
    },
  },
};
writeFileSync(join(saida, 'latest.json'), JSON.stringify(latest, null, 2) + '\n');

console.log(`\nPublicando ${tag} em ${REPO_RELEASES}...\n`);
rodar('gh', [
  'release', 'create', tag,
  '--repo', REPO_RELEASES,
  '--title', `"Caderno Digital ${version}"`,
  '--notes', JSON.stringify(notas),
  '--latest',
  `"${join(saida, nomeFinal)}"`,
  `"${join(saida, 'latest.json')}"`,
]);

// --- confere o que os apps vão enxergar --------------------------------------

const url = `https://github.com/${REPO_RELEASES}/releases/latest/download/latest.json`;
const publicado = await (await fetch(url)).json().catch(() => null);
if (!publicado || publicado.version !== version) {
  parar(`Publicado, mas ${url} ainda não devolve ${version}. Confira a release no GitHub.`);
}
console.log(`\n✔ ${tag} publicada. Os apps instalados vão oferecer a atualização na próxima abertura.`);
console.log(`  ${url}`);
