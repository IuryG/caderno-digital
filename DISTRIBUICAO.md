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

## Canal de atualização — pronto e testado (02/10/2026)

| O quê | Onde |
|---|---|
| Código | [IuryG/caderno-digital](https://github.com/IuryG/caderno-digital) — **privado** |
| Instaladores e `latest.json` | [IuryG/caderno-digital-releases](https://github.com/IuryG/caderno-digital-releases) — **público** |
| Chave de assinatura | `%USERPROFILE%\.tauri\caderno-digital.key` — **fora do repositório** |

São dois repositórios porque o app do aluno precisa baixar a atualização sem
login, e isso exige um lugar público — mas tornar o *código* público não se
desfaz. O público guarda só o que você distribuiria de qualquer jeito.

### Publicar uma versão

```bash
npm run versao 0.3.3
```

```bash
npm run publicar -- "O que mudou, em uma frase que o aluno entenda"
```

O `publicar` compila assinado, monta o `latest.json`, cria a release e no fim
**confere que o endereço público já devolve a versão nova**. Ele se recusa a:

- republicar uma versão que já existe (uma versão publicada é imutável: quem baixou
  recebeu aquele arquivo — corrigir é publicar a próxima);
- publicar um build de dev (o build marca o próprio modo no `<meta name="caderno-modo">`);
- seguir sem notas ou sem a chave.

O `versao` muda os três arquivos de uma vez e recusa voltar versão — o
atualizador só instala o que for maior que o instalado.

### Como foi testado

1. Publiquei a 0.3.0 e instalei **baixando do GitHub**, como um aluno faria.
2. Publiquei a 0.3.1. A 0.3.0 instalada encontrou, baixou e conferiu a assinatura.
3. O teste achou um bug: o aviso de atualização só aparecia **depois do login**. Se
   uma versão saísse com o login quebrado, a correção nunca seria oferecida.
   Corrigido e publicado como 0.3.2.
4. A 0.3.0 instalada se atualizou sozinha para a 0.3.2: instalou, reabriu, e o
   app reporta `0.3.2`. A pasta de dados do aluno saiu **idêntica** (287
   arquivos, 34,6 MB antes e depois).

Para depurar o app instalado sem fechar a janela de quem está usando: rode uma
segunda instância com `WEBVIEW2_USER_DATA_FOLDER` apontando para uma pasta
própria e `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222`.
Sem a pasta própria, o WebView2 recusa duas instâncias com opções diferentes.

### A chave de assinatura

**Faça backup dela agora** (pendrive, gerenciador de senhas). Se ela for perdida,
os apps já instalados nunca mais aceitam uma atualização — cada aluno teria que
desinstalar e baixar de novo. Se vazar, alguém pode publicar uma "atualização"
que os alunos instalam confiando em você.

Ela foi gerada **sem senha**, porque a geração foi automatizada e não havia como
digitar uma. Trocar por uma chave com senha custa nada **agora**, enquanto só a
sua máquina tem o app; depois do lançamento, trocar a chave significa os mesmos
problemas de perdê-la.

## Fechar não fecha (desde a 0.4.0)

Com os avisos do planner ligados (o padrão), o X esconde a janela e o caderno
continua ao lado do relógio — o Windows só mostra aviso de programa aberto. Três
consequências para a distribuição:

- **Uma instância só** (`tauri-plugin-single-instance`): abrir o caderno de novo
  traz de volta a janela escondida, em vez de abrir um segundo processo.
- A janela nasce **escondida** no `tauri.conf.json` e o `setup` a mostra — menos
  com `--minimizado`, que é como o **Abrir com o Windows**
  (`tauri-plugin-autostart`, chave `Run` do usuário) inicia o caderno.
- Os avisos saem com o nome do app porque o atalho do Menu Iniciar, criado pelo
  instalador, carrega a identidade `br.cadernodigital.caderno` (conferido no
  atalho instalado). Rodando de `target\release`, o plugin usa a identidade do
  PowerShell — é assim que os testes aparecem.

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
