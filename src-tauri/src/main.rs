// Casca do aplicativo. Todo o caderno é a página em ../dist; aqui só abrimos a
// janela e ligamos o atualizador.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o Caderno Digital");
}
