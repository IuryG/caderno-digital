// Casca do aplicativo. Todo o caderno é a página em ../dist; aqui ficam a
// janela, o atualizador e a ponte para a IA.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod ia;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![ia::gerar_flashcards])
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o Caderno Digital");
}
