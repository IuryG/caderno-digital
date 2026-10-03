// Salvar um arquivo do caderno no disco, com a janela "Salvar como" do Windows.
//
// Dentro do app, o "baixar" do navegador (<a download>) é ignorado: o clique
// não fazia nada. Aqui o arquivo chega como bytes crus (sem virar JSON no
// caminho, para PDFs grandes não pesarem) e o aluno escolhe onde guardar.

use tauri::ipc::{InvokeBody, Request};
use tauri_plugin_dialog::DialogExt;

// O nome vem codificado (encodeURIComponent) porque cabeçalho só aceita ASCII
// e nome de apostila costuma ter acento.
fn decodificar(texto: &str) -> String {
    let b = texto.as_bytes();
    let mut saida = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Ok(v) = u8::from_str_radix(&texto[i + 1..i + 3], 16) {
                saida.push(v);
                i += 3;
                continue;
            }
        }
        saida.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&saida).into_owned()
}

/// Devolve o caminho onde salvou, ou None se o aluno cancelou a janela.
#[tauri::command]
pub async fn salvar_pdf(app: tauri::AppHandle, request: Request<'_>) -> Result<Option<String>, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("O arquivo não chegou.".into());
    };
    let bytes = bytes.clone();
    let nome = request
        .headers()
        .get("x-nome")
        .and_then(|v| v.to_str().ok())
        .map(decodificar)
        .filter(|n| !n.trim().is_empty())
        .unwrap_or_else(|| "documento.pdf".into());

    tauri::async_runtime::spawn_blocking(move || {
        let Some(destino) = app
            .dialog()
            .file()
            .set_file_name(&nome)
            .add_filter("PDF", &["pdf"])
            .blocking_save_file()
        else {
            return Ok(None);
        };
        let caminho = destino.into_path().map_err(|e| format!("Caminho inválido: {e}"))?;
        std::fs::write(&caminho, &bytes).map_err(|e| format!("Não deu para salvar: {e}"))?;
        Ok(Some(caminho.display().to_string()))
    })
    .await
    .map_err(|e| format!("Falha interna ao salvar: {e}"))?
}
