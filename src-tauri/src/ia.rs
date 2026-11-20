// Ponte para a IA: roda o Claude Code instalado neste PC, logado na conta do
// Iury, para gerar flashcards. Uso pessoal — ver src/ia.js.
//
// Isolamento, porque o pedido foi explícito: a IA do app NÃO pode criar
// conversa, guardar histórico nem escrever na memória do Claude Code. Cada
// opção abaixo fecha uma dessas portas, e isso foi medido (nenhum arquivo novo
// em ~/.claude, nada novo no ~/.claude.json):
//
//   --no-session-persistence   a conversa não é gravada em disco
//   --tools ""                 sem ferramentas: não escreve arquivo nem memória,
//                              não roda comando — só lê o texto que mandamos
//                              (no modo internet: só WebSearch e WebFetch)
//   --strict-mcp-config + {}   nenhum conector (senão a IA veria o Supabase)
//   --setting-sources ""       sem hooks e sem configurações do usuário
//   --disable-slash-commands   sem skills
//   --system-prompt            prompt curto, no lugar do prompt do Claude Code
//                              (26 mil tokens → menos de mil por pedido)
//
// A página só escolhe entre os dois modos abaixo; quais ferramentas cada modo
// libera é decidido aqui, não lá.

use std::io::{Read, Write};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

const PROMPT_DE_SISTEMA: &str = "Você gera flashcards de estudo para um estudante brasileiro, em português do Brasil, \
com acentuação correta. Responda apenas no formato pedido.";
const PROMPT_DA_BUSCA: &str = "Você ajuda um estudante brasileiro a encontrar e entender o que ele mesmo anotou nos \
cadernos dele, em português do Brasil, com acentuação correta. Responda apenas no formato pedido.";
const PROMPT_DA_PROVA: &str = "Você elabora provas de múltipla escolha para um estudante brasileiro que se prepara \
para concurso, em português do Brasil, com acentuação correta. Cada questão tem uma só resposta certa, comprovada \
pelo material do aluno. Responda apenas no formato pedido.";

const PROMPT_DA_LEITURA: &str = "Você copia questões e gabaritos de provas de concurso a partir do texto extraído de \
PDFs, sem mudar nem responder nada. Responda apenas no formato pedido.";
const PROMPT_DA_EXPLICACAO: &str = "Você é professor de cursinho para concursos públicos no Brasil e explica \
questões de prova para um aluno, em português do Brasil, de forma clara e curta. Responda apenas no formato pedido.";

// ~120 mil caracteres de conteúdo (src/ia.js MAX_ANOTACOES) com acento ocupam
// mais bytes que caracteres; sobra folga para as instruções.
const LIMITE_PEDIDO: usize = 600_000;

// `claude auth login`, e não só `claude`: o `claude` abre uma conversa (que
// fica no histórico), e o Iury não quer conversas novas por causa do app.
const SEM_LOGIN: &str = "O Claude Code deste computador saiu da sua conta (o login venceu). Abra o Terminal, \
digite claude auth login, entre na conta e depois tente outra vez aqui.";

fn e_falta_de_login(texto: &str) -> bool {
    let t = texto.to_lowercase();
    ["login", "log in", "authenticat", "oauth", "api key", "unauthorized", "401"].iter().any(|p| t.contains(p))
}

const ESQUEMA_ANOTACOES: &str = r#"{"type":"object","properties":{"cartoes":{"type":"array","items":{"type":"object","properties":{"frente":{"type":"string"},"verso":{"type":"string"}},"required":["frente","verso"]}}},"required":["cartoes"]}"#;
const ESQUEMA_INTERNET: &str = r#"{"type":"object","properties":{"cartoes":{"type":"array","items":{"type":"object","properties":{"frente":{"type":"string"},"verso":{"type":"string"},"fonte":{"type":"string"}},"required":["frente","verso","fonte"]}}},"required":["cartoes"]}"#;
const ESQUEMA_BUSCA: &str = r#"{"type":"object","properties":{"resposta":{"type":"string"},"blocos":{"type":"array","items":{"type":"object","properties":{"id":{"type":"string"},"motivo":{"type":"string"}},"required":["id","motivo"]}}},"required":["resposta","blocos"]}"#;
const ESQUEMA_PROVA: &str = r#"{"type":"object","properties":{"questoes":{"type":"array","items":{"type":"object","properties":{"materia":{"type":"string"},"assunto":{"type":"string"},"dificuldade":{"type":"string","enum":["facil","media","dificil"]},"enunciado":{"type":"string"},"alternativas":{"type":"array","items":{"type":"string"},"minItems":5,"maxItems":5},"correta":{"type":"integer","minimum":0,"maximum":4},"trecho":{"type":"string"},"explicacao":{"type":"string"}},"required":["materia","assunto","dificuldade","enunciado","alternativas","correta","trecho","explicacao"]}}},"required":["questoes"]}"#;

const ESQUEMA_QUESTOES: &str = r#"{"type":"object","properties":{"capa":{"type":"object","properties":{"cargo":{"type":"string"},"tipo":{"type":"string"}},"required":["cargo","tipo"]},"textos":{"type":"array","items":{"type":"object","properties":{"de":{"type":"integer"},"ate":{"type":"integer"},"texto":{"type":"string"}},"required":["de","ate","texto"]}},"questoes":{"type":"array","items":{"type":"object","properties":{"numero":{"type":"integer"},"disciplina":{"type":"string"},"assunto":{"type":"string"},"enunciado":{"type":"string"},"alternativas":{"type":"array","items":{"type":"string"}},"figura":{"type":"boolean"}},"required":["numero","disciplina","assunto","enunciado","alternativas","figura"]}}},"required":["capa","textos","questoes"]}"#;
const ESQUEMA_GABARITO: &str = r#"{"type":"object","properties":{"tabelas":{"type":"array","items":{"type":"object","properties":{"cargo":{"type":"string"},"tipo":{"type":"string"},"respostas":{"type":"array","items":{"type":"object","properties":{"numero":{"type":"integer"},"resposta":{"type":"string"}},"required":["numero","resposta"]}}},"required":["cargo","tipo","respostas"]}},"sugerida":{"type":"integer"},"motivo":{"type":"string"}},"required":["tabelas","sugerida","motivo"]}"#;
const ESQUEMA_EXPLICACAO: &str = r#"{"type":"object","properties":{"explicacao":{"type":"string"},"concorda":{"type":"boolean"}},"required":["explicacao","concorda"]}"#;

// O que muda de um pedido para outro. Quais ferramentas cada um libera é
// decidido aqui, nunca pela página.
struct Tarefa {
    ferramentas: &'static str,
    esquema: &'static str,
    sistema: &'static str,
    prazo: Duration,
}

fn achar_claude() -> Option<PathBuf> {
    // onde o instalador oficial põe o executável
    if let Some(home) = std::env::var_os("USERPROFILE") {
        let p = PathBuf::from(home).join(".local").join("bin").join("claude.exe");
        if p.exists() {
            return Some(p);
        }
    }
    // senão, o que estiver no PATH
    let saida = Command::new("where").arg("claude").output().ok()?;
    String::from_utf8_lossy(&saida.stdout)
        .lines()
        .map(str::trim)
        .find(|l| l.to_lowercase().ends_with(".exe"))
        .map(PathBuf::from)
}

#[tauri::command]
pub async fn gerar_flashcards(pedido: String, modo: String) -> Result<String, String> {
    let tarefa = match modo.as_str() {
        "anotacoes" => Tarefa { ferramentas: "", esquema: ESQUEMA_ANOTACOES, sistema: PROMPT_DE_SISTEMA, prazo: Duration::from_secs(120) },
        "internet" => Tarefa { ferramentas: "WebSearch,WebFetch", esquema: ESQUEMA_INTERNET, sistema: PROMPT_DE_SISTEMA, prazo: Duration::from_secs(240) },
        _ => return Err("Modo desconhecido.".into()),
    };
    tauri::async_runtime::spawn_blocking(move || executar(pedido, tarefa))
        .await
        .map_err(|e| format!("Falha interna ao chamar a IA: {e}"))?
}

// "Onde foi que eu anotei sobre X?" — só lê o texto dos cadernos que a
// página mandou; sem ferramenta nenhuma, como os flashcards das anotações.
#[tauri::command]
pub async fn perguntar_caderno(pedido: String) -> Result<String, String> {
    let tarefa = Tarefa { ferramentas: "", esquema: ESQUEMA_BUSCA, sistema: PROMPT_DA_BUSCA, prazo: Duration::from_secs(120) };
    tauri::async_runtime::spawn_blocking(move || executar(pedido, tarefa))
        .await
        .map_err(|e| format!("Falha interna ao chamar a IA: {e}"))?
}

// Prova de múltipla escolha a partir do material que a página mandou. Sem
// ferramentas. Prazo maior: 20 questões com trecho e explicação levam tempo.
#[tauri::command]
pub async fn gerar_prova(pedido: String) -> Result<String, String> {
    let tarefa = Tarefa { ferramentas: "", esquema: ESQUEMA_PROVA, sistema: PROMPT_DA_PROVA, prazo: Duration::from_secs(360) };
    tauri::async_runtime::spawn_blocking(move || executar(pedido, tarefa))
        .await
        .map_err(|e| format!("Falha interna ao chamar a IA: {e}"))?
}

// Provas anteriores (src/provas-anteriores.js): separar as questões de um
// pedaço do PDF da prova, ler o PDF do gabarito, ou explicar uma questão já
// com o gabarito oficial. Sem ferramentas: só o texto que a página mandou.
#[tauri::command]
pub async fn ler_prova_anterior(pedido: String, tarefa: String) -> Result<String, String> {
    let tarefa = match tarefa.as_str() {
        "questoes" => Tarefa { ferramentas: "", esquema: ESQUEMA_QUESTOES, sistema: PROMPT_DA_LEITURA, prazo: Duration::from_secs(360) },
        "gabarito" => Tarefa { ferramentas: "", esquema: ESQUEMA_GABARITO, sistema: PROMPT_DA_LEITURA, prazo: Duration::from_secs(240) },
        "explicar" => Tarefa { ferramentas: "", esquema: ESQUEMA_EXPLICACAO, sistema: PROMPT_DA_EXPLICACAO, prazo: Duration::from_secs(120) },
        _ => return Err("Tarefa desconhecida.".into()),
    };
    tauri::async_runtime::spawn_blocking(move || executar(pedido, tarefa))
        .await
        .map_err(|e| format!("Falha interna ao chamar a IA: {e}"))?
}

fn executar(pedido: String, tarefa: Tarefa) -> Result<String, String> {
    if pedido.trim().is_empty() || pedido.len() > LIMITE_PEDIDO {
        return Err("Pedido vazio ou grande demais.".into());
    }
    let Tarefa { ferramentas, esquema, sistema, prazo } = tarefa;

    let claude = achar_claude().ok_or(
        "Não achei o Claude Code neste computador. A IA do caderno usa o Claude Code instalado e logado na sua conta.",
    )?;

    // Pasta vazia e só nossa: nenhum CLAUDE.md de projeto é carregado.
    let pasta = std::env::temp_dir().join("caderno-ia");
    std::fs::create_dir_all(&pasta).map_err(|e| format!("Não deu para preparar a pasta da IA: {e}"))?;

    let mut cmd = Command::new(claude);
    cmd.current_dir(&pasta)
        .args(["-p", "--output-format", "json", "--no-session-persistence"])
        .args(["--tools", ferramentas])
        .args(["--strict-mcp-config", "--mcp-config", r#"{"mcpServers":{}}"#])
        .args(["--setting-sources", "", "--disable-slash-commands"])
        .args(["--model", "sonnet"])
        .args(["--system-prompt", sistema])
        .args(["--json-schema", esquema]);
    if !ferramentas.is_empty() {
        cmd.args(["--allowedTools", ferramentas]);
    }
    cmd.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000; // sem piscar uma janela preta de terminal
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let mut filho = cmd.spawn().map_err(|e| format!("Não deu para iniciar o Claude Code: {e}"))?;

    // O pedido vai pela entrada padrão: a linha de comando do Windows tem
    // limite de tamanho, e um caderno inteiro passaria dele.
    {
        let mut entrada = filho.stdin.take().ok_or("Sem entrada para a IA.")?;
        entrada.write_all(pedido.as_bytes()).map_err(|e| format!("Falha ao enviar o pedido: {e}"))?;
    }

    let mut saida_padrao = filho.stdout.take().ok_or("Sem saída da IA.")?;
    let mut saida_erro = filho.stderr.take().ok_or("Sem saída de erro da IA.")?;
    let leitor = std::thread::spawn(move || {
        let mut s = String::new();
        let _ = saida_padrao.read_to_string(&mut s);
        s
    });
    let leitor_erro = std::thread::spawn(move || {
        let mut s = String::new();
        let _ = saida_erro.read_to_string(&mut s);
        s
    });

    let inicio = Instant::now();
    loop {
        match filho.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if inicio.elapsed() > prazo => {
                let _ = filho.kill();
                return Err("A IA demorou demais e o pedido foi cancelado. Tente de novo.".into());
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(200)),
            Err(e) => return Err(format!("Falha esperando a IA: {e}")),
        }
    }

    let texto = leitor.join().unwrap_or_default();
    let erro = leitor_erro.join().unwrap_or_default();

    let json: serde_json::Value = serde_json::from_str(texto.trim()).map_err(|_| {
        if e_falta_de_login(&format!("{erro}{texto}")) {
            SEM_LOGIN.to_string()
        } else {
            "A IA não respondeu como esperado. Tente de novo.".to_string()
        }
    })?;

    if json.get("is_error").and_then(|v| v.as_bool()).unwrap_or(false) {
        let msg = json.get("result").and_then(|v| v.as_str()).unwrap_or("erro desconhecido");
        // visto em 19/10/2026: "Failed to authenticate: OAuth session expired
        // and could not be refreshed" — sem tradução, ninguém sabe o que fazer
        if e_falta_de_login(msg) {
            return Err(SEM_LOGIN.into());
        }
        let baixo = msg.to_lowercase();
        if baixo.contains("limit") || baixo.contains("quota") || baixo.contains("usage") {
            return Err("O limite de uso do seu plano do Claude acabou por agora. Tente mais tarde.".into());
        }
        return Err(format!("A IA recusou o pedido: {msg}"));
    }

    json.get("result")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .map(str::to_string)
        .ok_or_else(|| "A IA não devolveu resposta.".into())
}
