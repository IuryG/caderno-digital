// Casca do aplicativo. Todo o caderno é a página em ../dist; aqui ficam a
// janela, o atualizador, a ponte para a IA e o salvar arquivo no disco.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod arquivos;
mod ia;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![ia::gerar_flashcards, arquivos::salvar_pdf])
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o Caderno Digital");
}
