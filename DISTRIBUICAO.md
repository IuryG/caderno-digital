# Distribuir como aplicativo (.exe) com atualização automática

Escolhemos **Tauri**. Este documento é o estado do trabalho e o que falta.

## Feito

**O app abre sem internet.** Era o bloqueio principal: React, React-DOM e pdf.js
vinham de CDN em tempo de execução, então um aluno sem sinal veria tela branca —
justamente quando mais precisa das anotações que já estão na máquina dele.

Agora [`scripts/vendor.mjs`](scripts/vendor.mjs) baixa as quatro bibliotecas uma
vez para `vendor/`, e o build as embute. `vendor/` é versionado de propósito:
uma versão publicada não pode mudar porque um CDN mudou.

O que sobrou de externo é só o Supabase, que é a nuvem:

```bash
grep -o "https://[a-z0-9./-]*" dist/index.html | sort -u
```

O `dist/` passou a ter três arquivos: `index.html` (268 KB, tudo embutido) e os
dois do pdf.js (1,7 MB, carregados só quando o aluno abre um PDF).

**A versão aparece na tela** (canto inferior esquerdo) e vai junto de todo
reporte de bug. Sem saber a versão, um relato de problema quase nunca é
reproduzível.

**O build recusa versões divergentes.** A versão mora em `package.json`,
`src-tauri/tauri.conf.json` e `src-tauri/Cargo.toml`. Num app que se atualiza
sozinho, deixá-los divergir é sério: o instalador diz uma coisa, a tela outra, e
o atualizador compara contra a terceira. O build para e diz qual está fora.

**Esqueleto do Tauri criado** em `src-tauri/`: configuração da janela, CSP
liberando só o Supabase, bundle NSIS em português, ícone, e o plugin de
atualização já declarado.

**Atualizador ligado no app.** [`src/atualizacao.js`](src/atualizacao.js) mais o
aviso na tela: alguns segundos depois de abrir, o app pergunta se há versão
nova; havendo, aparece uma faixa discreta com "Atualizar e reiniciar" e
"Depois". Fora do Tauri tudo isso vira no-op, então o mesmo bundle serve ao
navegador — verificado, console limpo.

Duas regras embutidas: **falhar em silêncio** (sem rede ou com o servidor de
releases fora, o aluno não vê erro nenhum — ele quer abrir o caderno) e **nunca
reiniciar sem perguntar** (reiniciar no meio de uma frase é tirar o trabalho da
mão de quem está usando).

**O instalador existe e funciona** (02/10/2026). `npm run app:build` gera:

```
src-tauri/target/release/bundle/nsis/Caderno Digital_0.3.0_x64-setup.exe   2,8 MB
```

Testado por dentro da janela, com o depurador do WebView2 conectado
(`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222`): tela de
login, Supabase respondendo, pdf.js carregando com o worker, IndexedDB e
localStorage funcionando, **zero erros no console**.

Três correções saíram desse teste — nenhuma aparecia só compilando:

- **`serde`/`serde_json` faltavam no `Cargo.toml`.** O `generate_context!()` os
  usa para embutir a configuração dos plugins.
- **O CSP bloqueava o canal interno do Tauri** (`ipc.localhost`). O atualizador
  caía num caminho alternativo mais lento. Agora `connect-src` inclui
  `ipc: http://ipc.localhost`.
- **O identificador mudou para `br.cadernodigital.caderno`.** Ele define a pasta
  `%LOCALAPPDATA%\<identificador>`, onde ficam o IndexedDB (os PDFs) e o
  localStorage (o trabalho ainda não sincronizado). **Nunca mais mude este
  valor:** depois do lançamento, trocá-lo faria o caderno local de cada aluno
  sumir na atualização.

Pacotes npm do Tauri e crates Rust **têm que estar na mesma versão** (a CLI recusa
compilar se não estiverem). Ao atualizar um lado, atualize o outro.

## Falta

### 1. Aviso do Windows ao instalar (SmartScreen)

O instalador não tem certificado de assinatura de código, então o Windows mostra
"O Windows protegeu o computador". Para você, basta **Mais informações →
Executar assim mesmo**. Para alunos, isso assusta e faz desistir. Resolver exige
um certificado de assinatura de código, que é pago. Não é a mesma coisa que a
chave do atualizador do passo 2, que é gratuita.

### 2. Gerar a chave de assinatura do atualizador

O atualizador só aceita pacotes assinados por você. **Isso não é opcional:** um
programa que baixa e executa código de um endereço na internet é exatamente o
alvo de quem quer distribuir malware pelo seu canal.

```bash
npm run tauri signer generate -- -w %USERPROFILE%\.tauri\caderno-digital.key
```

O comando devolve uma chave **pública** e cria a **privada** no caminho indicado.

- A pública vai em `src-tauri/tauri.conf.json`, no lugar de
  `COLE-AQUI-A-CHAVE-PUBLICA-...`.
- A privada **nunca** entra no repositório. Se ela vazar, qualquer um consegue
  publicar uma "atualização" que os alunos vão instalar confiando em você. Se
  ela for perdida, ninguém mais consegue atualizar — nem você.

### 3. Apontar o endereço das atualizações

Em `tauri.conf.json`, trocar `SEU-USUARIO` pelo seu usuário do GitHub (o `gh`
desta máquina está logado como **IuryG**):

```
https://github.com/SEU-USUARIO/caderno-digital/releases/latest/download/latest.json
```

O projeto ainda não é um repositório git. Quando for, GitHub Releases hospeda os
instaladores de graça.

### 4. Testar uma atualização real

Publicar a `0.3.0`, instalar, publicar a `0.3.1`, e ver o app se atualizar
sozinho. Enquanto isso não acontecer de ponta a ponta, o canal não existe.

Para cada release, o GitHub precisa receber o instalador **e** um `latest.json`
com a versão, as notas e a assinatura. O `npm run app:build` gera o instalador e
o arquivo de assinatura; montar o `latest.json` a partir deles é o último
pedaço, e faço junto do primeiro lançamento de verdade.

## Duas regras para depois do primeiro lançamento

**Toda versão lê o que a anterior gravou.** O app já faz isso num caso
(`normalizeEnvelope` lê o formato pré-nuvem e migra sozinho). Quando uma
atualização mudar o formato do que está salvo, ela precisa aceitar o formato
velho. Sem essa regra, uma atualização pode apagar meses de estudo.

**Monte o canal antes de precisar dele.** Se uma versão sair com bug sério, a
correção só chega rápido se o atualizador já estiver funcionando na máquina dos
alunos. Por isso o passo 4 vem antes do lançamento, não depois.

## Sobre celular e tablet

A mesma base serve — o app é uma página. O que muda de verdade é o desenho da
tela: o canvas infinito, a barra de ferramentas do PDF e as telas de planner
foram feitos para mouse e janela larga. Isso é trabalho de interface, não de
empacotamento.
