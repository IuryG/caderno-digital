# Caderno digital

Cadernos → matérias → canvas infinito. Notas, sticky notes, tabelas, linhas do
tempo, flashcards com repetição espaçada, formas e grifo. Busca em todos os
cadernos (com pergunta à IA) e avisos do planner pelo Windows.

App de estudo para Windows, feito em **React** e empacotado com **Tauri**, com login e sincronização na nuvem pelo **Supabase** (cada aluno só acessa os próprios dados, por RLS), funcionamento offline e atualização automática assinada.

**Baixar para Windows:** https://github.com/IuryG/caderno-digital-releases/releases/latest

![Caderno digital](docs/captura.jpg)
![Caderno digital](docs/captura-2.jpg)

## Rodar

```bash
npm install
npm start          # build + servidor em http://localhost:5173
```

Como aplicativo de janela:

```bash
npm run app:dev
```

Publicar uma versão para os alunos (detalhes em [DISTRIBUICAO.md](DISTRIBUICAO.md)):

```bash
npm run versao 0.3.3
```

```bash
npm run publicar -- "O que mudou"
```

Para trabalhar no app sem ter que logar a cada rebuild:

```bash
npm run start:dev  # mesma coisa, mas sem tela de login
```

O modo dev mostra uma faixa âmbar no topo e **não usa a nuvem** — sem sessão não
há JWT, então tudo fica no `localStorage` deste navegador. O `npm start` normal
sempre sai com a autenticação ligada; o bypass só existe se for pedido.

```bash
npm test           # sincronização, anexos, datas, métricas, PDF, IA, linha do tempo, busca, avisos
```

### Sem internet

O app abre offline. React e pdf.js ficam em `vendor/`, versionados, e o build os
embute — nada de CDN em tempo de execução. Só a sincronização precisa de rede, e
ela já espera não ter.

### Abra por http://localhost, não por file://

O `dist/index.html` é um arquivo só e até abre com duplo clique, mas em `file://`
o `localStorage` é compartilhado entre todas as páginas locais e vários
navegadores o desabilitam. Quando isso acontece a sessão do login não persiste e
o app pede login toda vez. Pelo `npm start` isso não acontece.

## Antes do primeiro uso: criar as tabelas

Abra o **SQL Editor** do projeto `oefinyflomvlaeqxmqzt` e rode, nesta ordem:

1. [`supabase/schema.sql`](supabase/schema.sql) — sincronização e histórico.
   Sem isso o app funciona, mas fica preso no modo offline (tudo salvo só no
   navegador, como era antes).
2. [`supabase/bug_reports.sql`](supabase/bug_reports.sql) — reporte de bugs.
   Sem isso o botão aparece, mas o envio falha.

Para conferir se já rodou:

```bash
curl -s -o /dev/null -w "%{http_code}\n" "https://oefinyflomvlaeqxmqzt.supabase.co/rest/v1/documents?select=doc_key&limit=1" -H "apikey: SUA_ANON_KEY"
```

`200` com `[]` = a tabela existe (o RLS esconde as linhas de quem não está
logado, então a lista vem vazia). `404` = ainda falta rodar o SQL.

### Se o projeto for pausado

No plano grátis o Supabase pausa o projeto após 7 dias sem uso — aconteceu em
30/09/2026. Religar não perde nada (contas e dados voltam), mas **espere o status
ficar `ACTIVE_HEALTHY` antes de rodar qualquer SQL**. Durante o `COMING_UP` o
banco já aceita comandos, só que a restauração termina depois e substitui o banco
pelo backup: uma migração aplicada nesse meio-tempo some sem aviso. Aconteceu na
religação de 02/10.

## Como a sincronização funciona

A regra: **o aluno nunca espera a rede para continuar escrevendo.**

1. Toda edição vai primeiro para o `localStorage`, na hora, e fica marcada como
   pendente (`dirty`).
2. Passado 1,2 s sem novas edições, o que está pendente sobe para o Supabase.
3. Se a rede falhar, continua pendente. Uma varredura a cada 20 s — e o evento
   `online` do navegador — tentam de novo até conseguir.

Ao abrir uma matéria:

| Situação | O que vence |
|---|---|
| Há trabalho local pendente | **o local** (e vai para a fila de upload) |
| Nada pendente e existe versão na nuvem | **a nuvem** (é o caso de outro dispositivo) |
| Só existe local | o local, marcado para migrar para a nuvem |
| Sem rede | o local, e o app avisa "Offline — salvo aqui" |

Trabalho não sincronizado nunca é sobrescrito pela nuvem. Esse caso está coberto
por teste (`trabalho local não sincronizado vence a nuvem`).

### Histórico e recuperação

Um trigger no banco arquiva a versão **anterior** a cada gravação, guardando os
40 snapshots mais recentes por matéria. O botão de histórico na barra de
ferramentas do canvas lista esses pontos e permite restaurar qualquer um.
Restaurar não destrói nada: o estado atual também vira um snapshot.

### Estado da sincronização

A pílula no canto inferior direito mostra: `Salvo na nuvem`, `Salvando...`,
`Offline — salvo aqui` (âmbar, clicável para tentar de novo) ou
`Falha ao sincronizar` (vermelho).

A diferença entre os dois últimos é deliberada: erro **com** status HTTP é o
servidor recusando (ex.: token expirado) e pede atenção; erro **sem** status é a
rede não tendo chegado lá, o que é temporário e não deve assustar ninguém.
`navigator.onLine` não serve para isso — ele dá `true` em wi-fi sem internet.

## Planner de estudos

Botão **Planner** na tela inicial. Duas abas:

- **Calendário** — provas, trabalhos, metas e sessões de estudo com data marcada.
  Cada tipo tem cor própria; o calendário mostra pontinhos nos dias com algo
  marcado. Ao lado ficam os lembretes: **Atrasado** (vencido e não concluído, em
  vermelho e separado do resto) e **Próximos 14 dias**.
- **Rotina semanal** — os horários fixos que se repetem toda semana.

Tudo mora num documento só (`planner`), então a sincronização, o histórico e a
recuperação já existentes valem aqui sem nenhuma camada nova.

### Datas: a armadilha do fuso

Datas são strings `'YYYY-MM-DD'` e representam um **dia do calendário**, não um
instante. `new Date('2026-09-07')` é interpretado como UTC e, no Brasil inteiro
(a oeste de Greenwich), vira dia 6 às 21h — é assim que "prova amanhã" aparece
como "prova hoje". Por isso [`planner-datas.js`](src/planner-datas.js) tem a
função `deISO`, que constrói no fuso local, e **nada no planner chama
`new Date(string)` diretamente.** Os testes cobrem isso, mais horário de verão
(dias de 23 e 25 horas) e ano bissexto.

### Avisos pelo Windows

Botão **Avisos** no planner. Três tipos, cada um liga e desliga:

- **Resumo do dia**, num horário escolhido (8h por padrão): o que tem hoje,
  provas e trabalhos de amanhã e quantos estão atrasados. Dia sem nada disso não
  tem aviso.
- **Antes de compromissos com hora** (30 min por padrão; 10 min a 2 horas).
- **No começo de cada horário da rotina semanal.**

O painel mostra os próximos avisos e tem **Testar aviso**.

Como funciona: a página calcula os avisos dos próximos dois dias
([`src/avisos.js`](src/avisos.js), testado) e manda a lista ao app; um relógio
no Rust ([`avisos.rs`](src-tauri/src/avisos.rs)) dispara cada um na hora. Fica
no Rust porque a página para de contar o tempo direito com a janela escondida.
A lista é refeita a cada mudança no planner e a cada 15 min (virada do dia).
Aviso com mais de 10 min de atraso (computador dormindo) é descartado — "daqui a
30 min" chegando depois da prova só confunde.

O Windows só mostra aviso de programa aberto, então, com os avisos ligados,
**fechar a janela só a esconde**: o caderno fica ao lado do relógio (clique abre;
botão direito → Sair fecha de vez). Na primeira vez, um aviso explica isso. Dá
para desligar ("Avisar com a janela fechada") e para ligar **Abrir com o
Windows**, que inicia o caderno já escondido (`--minimizado`). Abrir o caderno de
novo traz de volta o que está rodando, em vez de abrir um segundo.

Conferido no app de verdade, lendo o histórico de notificações do Windows: o
"Testar aviso" e o "Daqui a 30 min" chegaram; o X escondeu sem fechar; a segunda
abertura não criou outro processo; o início minimizado carrega a página sem
mostrar a janela. Os avisos saem com o nome do app porque o atalho que o
instalador cria carrega a identidade `br.cadernodigital.caderno`.

## Linha do tempo

Botão **Linha do tempo** na barra do canvas.

- **Passe o mouse na linha**: aparece um "+" no ponto. **Clique** e uma anotação
  nasce presa ali (título/data + texto, que aceita grifo). Anotações que se
  esbarrariam empilham em níveis, sem sobrepor, e cada nova nasce do lado oposto
  ao da vizinha.
- A **bolinha** de cada anotação arrasta ao longo da linha. A barrinha que aparece
  ao passar o mouse na anotação troca a cor dela, passa para o outro lado da
  linha ou apaga.
- Com a linha selecionada: **cor da linha inteira**, ou **Pintar trecho** —
  arrastar sobre a linha pinta só aquele pedaço; a **borracha** tira a pintura.
  Cada trecho pintado ganha um nome (o período, ex. "Brasil Colônia") logo abaixo
  da linha, e as anotações dentro dele assumem a cor dele.
- Título, começo e fim (ex. 1500 e 1889) editáveis; a alça na ponta direita
  estica ou encolhe a linha.

Tudo ao longo da linha é guardado em **fração do comprimento** (como as
anotações do PDF): esticar não desloca nada. Pintar por cima corta o que havia
embaixo — trechos nunca se sobrepõem — e repintar um período inteiro mantém o
nome dele ([`linha-do-tempo.js`](src/linha-do-tempo.js), testado).

Duas decisões que vieram de testar com o mouse: o `y` da nota é a altura da
**linha**, não do topo do bloco — senão a primeira anotação acima empurrava a
linha para baixo, para longe do mouse de quem estava anotando; e, com o pincel
ligado, as bolinhas deixam o arrasto passar — começar a pintar em cima de uma
delas movia a anotação em vez de pintar.

As linhas do tempo entram na busca e são uma fonte própria nos flashcards de IA
("Linhas do tempo"), com os marcos em ordem e o período de cada um.

## Buscar em todos os cadernos

Botão **Buscar** na tela inicial, **Ctrl+K** em qualquer tela, ou "Buscar em
todos os cadernos" na lupa do canvas (leva junto o que já foi digitado).

- **Por palavra, na hora e sem IA**: o bloco precisa ter todas as palavras, sem
  ligar para acento e maiúscula. Palavras de ligação e de pergunta ("onde",
  "anotei", "sobre"...) são ignoradas, então "onde anotei sobre mitocôndria?" já
  acha.
- **Perguntar à IA** (Enter): a pergunta vai com o texto de todos os blocos, cada
  um com um código; a IA responde só com o que está nos cadernos e devolve os
  códigos de onde tirou. O app confere cada código antes de mostrar — código
  inventado não vira link.
- Clicar num resultado abre a matéria e leva o canvas até o bloco, destacado.

Entram textos, anotações, tabelas, flashcards, linhas do tempo e o nome e os
comentários dos PDFs (o texto de dentro dos PDFs não: extrair todos a cada busca
levaria minutos). Mesmo isolamento da IA dos flashcards: comando
`perguntar_caderno` em [`ia.rs`](src-tauri/src/ia.rs), sem ferramentas.

Se o login do Claude Code vencer, o app diz isso em português e como resolver
(no Terminal, `claude auth login`) — em vez da mensagem crua em inglês "OAuth
session expired", que foi o que apareceu no teste de 19/10/2026. É `claude auth
login` e não só `claude` porque este último abre uma conversa, que fica no
histórico (e, em 19/10, ainda puxou a configuração do "auto mode").

## PDF no caderno

Arraste um PDF para dentro do canvas de uma matéria, ou use o botão **PDF** da
barra: ele vira um cartão. Clicar em **Abrir** dá o leitor em tela cheia, com
páginas, zoom, busca, as ferramentas de anotação — destacar, sublinhar, comentar
e desenhar — e **Salvar**, que abre o "Salvar como" do Windows. Se o PDF tem
anotações, o Salvar pergunta antes: **Com minhas anotações** ou **Original**.

No app instalado, o arrastar só funciona porque `dragDropEnabled` está desligado
em `tauri.conf.json`: ligado (o padrão), o Tauri captura o arquivo solto antes de
ele chegar à página, e soltar um PDF não fazia nada. E o "Salvar" passa pelo
comando `salvar_pdf` (`src-tauri/src/arquivos.rs`), porque o `<a download>` do
navegador é ignorado dentro do app.

### Onde cada coisa fica

| O quê | Onde | Sincroniza? |
|---|---|---|
| Bytes do PDF | IndexedDB, neste dispositivo | **Não** |
| Anotações, posição, nome | Na nota do canvas | **Sim** |

O `localStorage` não serve pros bytes: só aceita string e estoura em poucos MB.

**Os PDFs ficam só neste PC, por decisão** (outubro/2026): enquanto o app for de
uso pessoal, não há sincronização de PDF pela nuvem. Para quando for lançar, o
plano levantado foi: área privada no Supabase Storage com pasta por aluno, envio
em segundo plano com fila (mesma regra da sincronização), download sob demanda
no outro dispositivo e lixeira de 30 dias (para o histórico continuar podendo
restaurar cartões de PDF). Limites do plano grátis, conferidos na documentação:
**50 MB por arquivo** e 1 GB no total.

Tirar o cartão do caderno apaga os bytes junto, senão o IndexedDB acumula
arquivos que nada mais referencia.

### Anotações: fração da página, nunca pixels

Uma anotação é guardada em **fração da página (0 a 1)**. O aluno grifa com zoom
1.4 num monitor grande e reabre com 0.4 num notebook — em pixels, o grifo
apareceria no lugar errado, e grifo fora de lugar é pior que grifo nenhum. Só a
tela converte para pixels; o disco só vê frações. Coberto por teste, incluindo
ida e volta entre zooms diferentes.

Duas decisões que vieram de olhar a tela funcionando:

- **A barra de ferramentas tem altura fixa.** A paleta de cores e a faixa de
  dica ficam sempre lá (esmaecidas no modo Ler). Quando apareciam só ao escolher
  a ferramenta, a barra crescia, a página descia junto, e o primeiro arraste
  caía acima do trecho que o aluno mirou — aconteceu comigo no primeiro teste.
- **O zoom inicial cabe na largura.** Abrir um PDF já com barra de rolagem
  horizontal é o primeiro atrito que faz alguém fechar o leitor.

### Salvar com as anotações

"Com minhas anotações" grava uma cópia — `nome (anotado).pdf` — com tudo dentro
do arquivo, via `pdf-lib` ([`src/pdf-salvar.js`](src/pdf-salvar.js)):

- **destaque, sublinhado e desenho** viram desenho na própria página, então
  aparecem em qualquer leitor de PDF, no celular e impressos. O destaque usa
  mistura *multiply*: o texto embaixo continua preto, como num marca-texto.
- **comentário** vira nota de comentário do PDF (o ícone que abre o texto ao
  clicar), em vez de texto impresso por cima da página.

As frações da página viram coordenadas do PDF pelo próprio pdf.js
(`viewport.convertToPdfPoint`), que já sabe lidar com página girada e com margem
de corte. Conferido no app: o arquivo salvo, reaberto, tem o destaque na mesma
cor e no mesmo lugar da tela, e o comentário com o texto certo.

PDF protegido contra edição não aceita a gravação: o app avisa e o "Original"
continua funcionando. A `pdf-lib` (~510 KB) fica em `vendor/` e só é carregada
na hora de salvar.

### Limites atuais

- **Grifo é por retângulo arrastado**, não por seleção de texto. Funciona também
  em PDF escaneado (que não tem camada de texto), que é metade do material de
  estudo — mas não acompanha a linha do texto automaticamente.
- **No arquivo salvo, grifo e desenho fazem parte da página.** Em outro leitor dá
  para ver e imprimir, mas não para apagar um por um (o comentário, sim). Para
  editar, edite no caderno e salve de novo.
- A busca ignora acento e caixa: quem procura "fotossintese" acha "Fotossíntese".

## Desempenho: instrumentação e dashboard

Botão **Desempenho** na tela inicial. Quatro números no topo (estudado hoje,
questões hoje, acertos nos últimos 7 dias, sequência de dias) e três gráficos:
tempo por dia, taxa de acertos por dia e tempo por matéria.

### O que é medido, e como

**Tempo de estudo** — um cronômetro conta 15 s de cada vez enquanto uma matéria
está aberta, e só conta se **a aba está visível E houve alguma interação nos
últimos 3 minutos**. Aba esquecida aberta durante o almoço não vira tempo de
estudo. Contar tempo a mais é pior que contar a menos: um número inflado faz o
aluno confiar num progresso que não existe. O preço da escolha é que uma parada
curta pode entrar como até 3 minutos de estudo.

**Questões e acertos** — cada carta avaliada no modo de revisão. `Errei` é erro;
`Difícil`, `Bom` e `Fácil` são acerto. Contar "difícil" como erro puniria
justamente o que o aluno está aprendendo agora.

**Sequência** — dias consecutivos com tempo *ou* revisão. Se hoje ainda não teve
atividade a sequência **não** quebra: o dia mal começou, e zerar aí destruiria a
sequência de todo mundo toda madrugada. A contagem passa a valer de ontem.

### Detalhes que evitam mentira na tela

- Sem nenhuma revisão, os acertos mostram `—`, nunca `0%`. Zero por cento diz
  que o aluno errou tudo; a verdade é que ele não respondeu nada.
- A linha de acertos **quebra** nos dias sem revisão em vez de ligar os pontos
  por cima do buraco, o que inventaria um desempenho não medido.
- As métricas têm um dono só, no topo da árvore. Se cada matéria aberta
  gravasse o documento por conta própria, uma sobrescreveria a outra.
- O histórico é podado em 400 dias na leitura, então documentos antigos se
  limpam sozinhos.

### Cores dos gráficos

Um tom só — âmbar nas barras, verde na linha. No gráfico por matéria a
identidade já vem do rótulo ao lado da barra, então cor categórica seria
redundante; e a paleta de acentos do app **reprova** nos testes de separação
para daltonismo quando usada como categórica (o validador do skill `dataviz`
acusa ΔE 4.1 entre o âmbar e o verde sob deuteranopia). O contraste de ambos
sobre o painel passa de 3:1.

### Dados de exemplo

Botão **Ver com dados de exemplo** (aparece no estado vazio e no rodapé). Gera
30 dias plausíveis para ver a cara da tela antes de existir uso real. **Nunca é
salvo** — entra só na hora de desenhar e sai ao desligar. Se virasse dado
guardado, o aluno veria uma sequência de estudo que não fez. É determinístico,
então a tela não dança a cada render.

## IA: gerar flashcards

Botão **IA** na barra do canvas de uma matéria. Dois modos:

- **Do meu caderno** — usa só o conteúdo da matéria. O aluno escolhe as fontes:
  **Textos** (blocos de texto e texto solto), **Anotações** (post-its),
  **Tabelas** e **PDFs**. Cada fonte mostra quantos blocos tem e fica apagada se
  estiver vazia. O pedido proíbe acrescentar fatos de fora, e o material vai
  cercado como dado, não como instrução.
- **Da internet** — a IA pesquisa e cada cartão vem com o link da página de onde
  a informação saiu.

### Flashcards a partir de PDF

Com **PDFs** ligado, cada PDF da matéria aparece com uma caixa (usar ou não) e
um intervalo de páginas — gerar de um capítulo, não da apostila inteira. O texto
é extraído na hora pelo pdf.js (`extrairTextoPdf` em [`src/pdf.jsx`](src/pdf.jsx)),
página a página, com o progresso no botão, e entra no pedido rotulado
(`[PDF: apostila.pdf, páginas 2 a 5]`).

- **PDF escaneado** (só imagem) não tem texto: fica de fora com um aviso dizendo
  isso, em vez de a IA receber nada e inventar.
- O pedido tem teto de ~120 mil caracteres (~35 mil tokens do plano). Passou
  disso, vai o começo e o painel avisa para escolher menos páginas.

Conferido no app: com só as páginas 2 a 5 de uma apostila, os 5 cartões saíram
dessas páginas; e, interceptando o pedido antes da IA, cada combinação de fontes
mandou exatamente os blocos escolhidos.

Os cartões aparecem primeiro numa revisão: o aluno desmarca os ruins e só então
eles entram no caderno, marcados como **IA** (com o link da fonte, quando
houver). Depois disso são flashcards normais e entram no modo Revisar.

### Quem é a IA, por enquanto

**O Claude Code instalado no PC, logado na conta do dono do app.** Sem chave de
API e sem custo extra — consome o limite do plano do Claude. Só serve enquanto o
app for de uso pessoal: para abrir ao público, troca-se o fornecedor, e só
`gerarFlashcards` em [`src/ia.js`](src/ia.js) e o comando em
[`src-tauri/src/ia.rs`](src-tauri/src/ia.rs) mudam.

### Isolamento — exigência explícita

A IA do app **não cria conversa, não guarda histórico e não escreve na memória**
do Claude Code. Cada opção em `ia.rs` fecha uma porta (`--no-session-persistence`,
`--tools ""`, nenhum conector MCP, nenhuma configuração/hook do usuário, sem
skills, prompt de sistema próprio). Medido antes e depois de rodar os dois modos:
nenhum arquivo novo em `~/.claude` além do backup em rodízio que o próprio Claude
Code faz da sua configuração (sem nada do conteúdo gerado), e nada novo no
`~/.claude.json`. O prompt próprio também derrubou o consumo de ~26 mil para
menos de mil tokens por pedido.

## Prova com IA

Botão **Prova** na tela inicial. Uma prova de múltipla escolha (5 alternativas,
A a E) montada pela IA **só com o material do aluno**, com cronômetro e nota.

**Montar:** uma ou várias matérias (de qualquer caderno); as fontes — textos,
anotações, tabelas, linhas do tempo, PDFs, e em cada PDF as páginas, como no
painel de flashcards; 5, 10, 15 ou 20 questões; dificuldade; tempo por questão
(1 a 3 min).

| Dificuldade | O que a questão cobra |
|---|---|
| Fácil | lembrar o que está escrito |
| Média | entender: comparar, diferenciar, reconhecer com outras palavras |
| Difícil | aplicar a um caso concreto, como em concurso |
| Mista | um terço de cada |

**Fazer:** uma questão por tela, A–E (ou 1–5) no teclado, ← → para navegar,
"marcar para revisar", mapa das questões. O cronômetro conta pelo relógio, não
por tique: sair da tela ou fechar o app não pausa, e cada resposta é salva na
hora. Voltando depois do fim do tempo, a prova é entregue como estava. Questão em
branco conta como erro, e o app avisa antes de entregar.

**Resultado:** nota, tempo, acerto por matéria, "onde estudar mais" (os assuntos
errados), a correção de cada questão com explicação e o trecho do material que
prova a resposta, e **Virar flashcard** nas erradas — o cartão vai para a matéria
da questão (aberta ou não) e entra no Revisar. A nota de cada prova vai para o
**Desempenho** (gráfico das notas e acerto por matéria; sem prova, "—", nunca 0%).

### A IA como fonte não confiável

Questão com gabarito errado é pior que nenhuma: o aluno decora o erro. Por isso
([`src/prova.js`](src/prova.js), testado):

- cada questão traz o **trecho do material** que prova a resposta, e o app confere
  que o trecho existe mesmo lá (aceita diferença de pontuação e acento) — sem
  isso, é descartada;
- descarta também: menos ou mais de 5 alternativas, alternativas repetidas,
  "todas/nenhuma das anteriores", gabarito fora de A–E, matéria desconhecida,
  questão repetida (inclusive de provas anteriores, que vão no pedido);
- a **ordem das alternativas é sorteada no app**, não pela IA, que tende a pôr a
  certa nas mesmas posições;
- o pedido proíbe a certa ser a mais longa ou a única com ressalvas — na primeira
  prova real ela era, e isso entregava a resposta.

Pede-se um pouco mais do que o aluno quer (descarte), e o material de várias
matérias é dividido em fatias iguais do limite do pedido, para a primeira não
engolir as outras. Comando `gerar_prova` em [`ia.rs`](src-tauri/src/ia.rs), sem
ferramentas, mesmo isolamento.

Conferido no app com IA de verdade: 5 questões em ~30 s, gabarito certo nas 5,
correção, retomar depois de fechar o app, fim de tempo com o app fechado,
flashcards nas duas matérias e o Desempenho.

**Histórico:** num documento só (`provas`, sincronizado). As 30 provas mais
recentes ficam completas; as mais antigas guardam só a nota e o resumo por
matéria (cada prova completa tem ~25 KB).

### Provas anteriores (questões reais)

Na tela Prova, "De provas anteriores". O aluno importa **o PDF da prova e o PDF
do gabarito dela** (o Gran entrega os dois separados) — a ligação entre os dois é
feita por ele, na importação, e fica para sempre. A IA separa as questões e lê o
gabarito; o app confere e mostra uma **amostra com a resposta marcada** para o
aluno comparar com o PDF antes de salvar
([`src/provas-anteriores.js`](src/provas-anteriores.js), testado;
tela em [`provas-anteriores.jsx`](src/provas-anteriores.jsx)).

- **A IA só copia.** Enunciado, alternativas e texto de apoio têm de existir no
  texto do PDF (aceita pontuação, acento e linhas fora de ordem, comum em PDF de
  duas colunas); o que não bate cai. A resposta certa nunca vem de quem leu a
  prova: vem de outra chamada, que lê o gabarito.
- **Gabarito com várias tabelas** (por cargo e por tipo/cor de prova): a IA
  devolve todas e sugere a que bate com a capa; o aluno troca se precisar.
- **Fica de fora, com o motivo na tela:** anulada (use o gabarito definitivo),
  questão que depende de figura, questão fora do gabarito, letra que a questão
  não tem, e questão do gabarito que não saiu do PDF.
- **Ordem original** das alternativas (alternativas como "I e II, apenas" e o
  próprio gabarito dependem dela). Questões de texto de apoio mostram o texto.
- A prova é dividida em partes de 3 páginas (cada uma leva a página seguinte só
  para completar a questão que continua), 3 partes ao mesmo tempo, junto com o
  gabarito. PDF escaneado (sem texto) é recusado com aviso.

**Montar:** escolher as provas do banco, filtrar por disciplina, 5/10/20/30 ou
todas, tempo por questão. Sem IA: as **nunca feitas vêm primeiro**, depois as
feitas há mais tempo; na prova ficam na ordem original. No resultado,
**Explicar com IA** (sob pedido; fica guardado na questão do banco, e avisa se a
IA achar que o gabarito oficial está errado) e **Virar flashcard** para a
matéria que o aluno escolhe (o cartão leva o texto de apoio e a origem).

**Armazenamento:** índice leve `banco-questoes` (nome, cargo, tipo, total,
disciplinas) e um documento por prova importada (`banco-questoes:<id>`, ~7 KB
para 20 questões), carregado só quando é usado. O PDF não é guardado.

Conferido no app com IA de verdade, numa prova de teste de 20 questões em duas
colunas (4 páginas, questões quebrando de página) com gabarito de 3 tabelas:
leitura em ~20 s, as 3 tabelas achadas, a do Soldado Tipo 1 sugerida pela capa,
18 questões com a resposta certa em todas, a anulada e a do gráfico fora.
Comando `ler_prova_anterior` em [`ia.rs`](src-tauri/src/ia.rs) (tarefas
`questoes`, `gabarito`, `explicar`), sem ferramentas, mesmo isolamento.

**Falta:** distribuição pelo edital e o formato Certo/Errado — quando o edital
da PM-RR sair; ler PDF escaneado (OCR).

## Reporte de bugs

Botão no canto inferior esquerdo da tela inicial. O aluno descreve o problema e
pode anexar até **3 arquivos de 25 MB** cada — imagem (PNG, JPG, WEBP, GIF) ou
vídeo (MP4, WEBM, MOV). O limite de 25 MB é validado no cliente *e* no bucket;
os dois valores estão amarrados por teste, porque se um mudar sem o outro o
aluno espera o upload inteiro pra só então tomar erro do servidor.

Junto com o texto vai o navegador, o idioma e o tamanho da tela — sem isso todo
reporte vira "não funciona aqui" e não dá pra reproduzir. As anotações do aluno
**não** são enviadas, e o modal diz isso na tela.

Para ler os reportes: tabela `bug_reports` e bucket `bug-reports` no painel do
Supabase. O RLS deixa cada aluno ver só os próprios; o painel usa service role e
enxerga todos.

No modo dev o envio é **simulado** — valida tudo, mostra os mesmos passos, joga
os detalhes no console e avisa na tela que nada saiu dali.

## Estrutura

```
src/App.jsx         app (auth, sync, reporte de bug, telas, canvas)
src/planner.jsx     planner de estudos (calendário e rotina)
src/planner-datas.js contas de data do planner (puras, testadas)
src/pdf.jsx         cartão e leitor de PDF (pdf.js sob demanda), texto do PDF para a IA
src/pdf-anotacoes.js geometria das anotações (pura, testada)
src/pdf-salvar.js   grava as anotações dentro do PDF salvo (pdf-lib)
src/ia.js           pedido e validação dos flashcards de IA (puras, testadas)
src/painel-ia.jsx   painel "Gerar flashcards com IA" (fontes, páginas, revisão)
src/linha-do-tempo.js(x) linha do tempo: lógica (testada) e componente
src/busca.js        busca em todos os cadernos e pergunta à IA (testada)
src/painel-busca.jsx painel "Buscar" (Ctrl+K)
src/avisos.js       quando o planner avisa e com que texto (testado)
src/painel-avisos.jsx configuração dos avisos; avisos-app.js é a ponte com o Rust
src/editavel.jsx    bloco editável que devolve à tela o que foi salvo
src/prova.js        prova com IA: pedido, conferência, correção, histórico (testada)
src/prova-tela.jsx  tela "Prova" (montar, fazer com cronômetro, resultado)
src/provas-anteriores.js(x) importar prova + gabarito em PDF e montar prova com questões reais (testada)
src/prova-estilo.jsx cores e peças de tela da Prova
src-tauri/src/      main.rs, ia.rs (IA), arquivos.rs (salvar PDF), avisos.rs (avisos e ícone do relógio)
src/arquivos.js     bytes dos PDFs no IndexedDB
src/dashboard.jsx   dashboard de desempenho (gráficos em SVG inline)
src/metricas.js     agregações do dashboard (puras, testadas)
src/icons.js        ícones inline (substituem lucide-react)
supabase/           schema.sql (sync) e bug_reports.sql
scripts/            build.mjs, vendor.mjs (baixa as libs), serve.mjs
vendor/             React, pdf.js e pdf-lib versionados — o app abre offline
src-tauri/          esqueleto do aplicativo de janela (Tauri)
test/               sincronização, anexos, datas, métricas, PDF, IA, linha do tempo, busca, avisos, prova, provas anteriores
```

## Distribuição

O alvo é um **.exe** que o aluno instala, com atualização automática, empacotado
com **Tauri**. Estado do trabalho e os passos que faltam:
[DISTRIBUICAO.md](DISTRIBUICAO.md).

A versão aparece no canto inferior esquerdo da tela inicial e vai junto de todo
reporte de bug. Ela mora em três arquivos (`package.json`,
`src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`) e **o build recusa
compilar se divergirem** — num app que se atualiza sozinho, versão errada é
problema sério.

Este app **não roda como Artifact do Claude**: a CSP bloqueia `fetch` para hosts
fora da allowlist, e login e sincronização falam com `supabase.co`.

## Próximos passos

1. **Prova, quando o edital da PM-RR sair** — distribuição das questões pelo edital e o formato Certo/Errado, se a banca usar.
2. **IA para o público** — trocar o Claude Code local por um fornecedor que sirva a todos (ver pesquisa na memória: Groq). Vale para os flashcards, a pergunta da busca e a prova.
3. Certificado de assinatura de código, para o Windows parar de avisar na instalação.
4. Sincronizar PDFs pela nuvem — só ao abrir ao público (plano em "PDF no caderno").
5. Possíveis: ler PDF escaneado (OCR) para a IA; grifar selecionando o texto no PDF; linha do tempo na vertical.

### Dois limites do plano grátis a resolver antes de ter alunos

- **O projeto Supabase pausa após 7 dias sem atividade.** Os dados não somem,
   mas a sincronização para até alguém religar no painel.
- **1 GB de storage no total**, somando todos os alunos. Isso aperta assim que
   os PDFs entrarem.
