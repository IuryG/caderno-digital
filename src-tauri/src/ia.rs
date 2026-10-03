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

// ~120 mil caracteres de conteúdo (src/ia.js MAX_ANOTACOES) com acento ocupam
// mais bytes que caracteres; sobra folga para as instruções.
const LIMITE_PEDIDO: usize = 600_000;

const ESQUEMA_ANOTACOES: &str = r#"{"type":"object","properties":{"cartoes":{"type":"array","items":{"type":"object","properties":{"frente":{"type":"string"},"verso":{"type":"string"}},"required":["frente","verso"]}}},"required":["cartoes"]}"#;
const ESQUEMA_INTERNET: &str = r#"{"type":"object","properties":{"cartoes":{"type":"array","items":{"type":"object","properties":{"frente":{"type":"string"},"verso":{"type":"string"},"fonte":{"type":"string"}},"required":["frente","verso","fonte"]}}},"required":["cartoes"]}"#;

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
    tauri::async_runtime::spawn_blocking(move || executar(pedido, modo))
        .await
        .map_err(|e| format!("Falha interna ao chamar a IA: {e}"))?
}

fn executar(pedido: String, modo: String) -> Result<String, String> {
    if pedido.trim().is_empty() || pedido.len() > LIMITE_PEDIDO {
        return Err("Pedido vazio ou grande demais.".into());
    }
    let (ferramentas, esquema, prazo) = match modo.as_str() {
        "anotacoes" => ("", ESQUEMA_ANOTACOES, Duration::from_secs(120)),
        "internet" => ("WebSearch,WebFetch", ESQUEMA_INTERNET, Duration::from_secs(240)),
        _ => return Err("Modo desconhecido.".into()),
    };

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
        .args(["--system-prompt", PROMPT_DE_SISTEMA])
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
                return Err("A IA demorou demais e o pedido foi cancelado. Tente de novo, talvez com menos cartões.".into());
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(200)),
            Err(e) => return Err(format!("Falha esperando a IA: {e}")),
        }
    }

    let texto = leitor.join().unwrap_or_default();
    let erro = leitor_erro.join().unwrap_or_default();

    let json: serde_json::Value = serde_json::from_str(texto.trim()).map_err(|_| {
        let detalhe = format!("{erro}{texto}").to_lowercase();
        if detalhe.contains("login") || detalhe.contains("auth") || detalhe.contains("api key") {
            "O Claude Code não está logado neste computador. Abra o Claude Code uma vez e entre na sua conta.".to_string()
        } else {
            "A IA não respondeu como esperado. Tente de novo.".to_string()
        }
    })?;

    if json.get("is_error").and_then(|v| v.as_bool()).unwrap_or(false) {
        let msg = json.get("result").and_then(|v| v.as_str()).unwrap_or("erro desconhecido");
        let baixo = msg.to_lowercase();
        if baixo.contains("limit") || baixo.contains("quota") || baixo.contains("usage") {
            return Err("O limite de uso do seu plano do Claude acabou por agora. Tente mais tarde.".into());
        }
        return Err(format!("A IA recusou o pedido: {msg}"));
    }

    json.get("result")
        .and_then(|v| v.as_str())
        .map(str::to_string)
        .ok_or_else(|| "A IA não devolveu cartões.".into())
}
