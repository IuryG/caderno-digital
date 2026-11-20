// Casca do aplicativo. Todo o caderno é a página em ../dist; aqui ficam a
// janela, o atualizador, a ponte para a IA, o salvar arquivo no disco e os
// avisos do planner (com o ícone ao lado do relógio).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod arquivos;
mod avisos;
mod ia;

use tauri::Manager;

fn main() {
    tauri::Builder::default()
        // primeiro de todos: abrir o caderno de novo traz de volta o que já
        // está rodando (ao lado do relógio), em vez de abrir um segundo
        .plugin(tauri_plugin_single_instance::init(|app, _args, _pasta| avisos::mostrar_janela(app)))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--minimizado"]),
        ))
        .manage(avisos::Agenda::default())
        .setup(|app| {
            // A janela nasce escondida (tauri.conf.json) e aparece aqui — menos
            // quando o Windows abriu o caderno sozinho, ao ligar o computador:
            // aí ele começa só ao lado do relógio.
            if !std::env::args().any(|a| a == "--minimizado") {
                if let Some(janela) = app.get_webview_window("main") {
                    let _ = janela.show();
                }
            }
            avisos::criar_bandeja(app.handle())?;
            avisos::iniciar_relogio(app.handle().clone());
            Ok(())
        })
        .on_window_event(avisos::ao_fechar)
        .invoke_handler(tauri::generate_handler![
            ia::gerar_flashcards,
            ia::perguntar_caderno,
            ia::gerar_prova,
            ia::ler_prova_anterior,
            arquivos::salvar_pdf,
            avisos::agendar_avisos,
            avisos::configurar_bandeja,
            avisos::testar_aviso,
            avisos::inicio_automatico,
        ])
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o Caderno Digital");
}
