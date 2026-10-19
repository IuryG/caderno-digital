// Avisos do planner como notificações do Windows.
//
// A página calcula os próximos avisos (src/avisos.js) e manda a lista para cá;
// um relógio aqui dispara cada um na hora. Fica no app, e não na página, por
// dois motivos: a página para de contar o tempo direito com a janela escondida,
// e a notificação do Windows sai daqui.
//
// O Windows só mostra aviso de programa aberto. Por isso, com os avisos
// ligados, fechar a janela só a esconde: o caderno fica ao lado do relógio
// (botão direito no ícone → Sair fecha de vez).

use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Deserialize;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, Runtime};
use tauri_plugin_autostart::ManagerExt as _;
use tauri_plugin_notification::NotificationExt as _;

#[derive(Deserialize, Clone)]
pub struct Aviso {
    pub id: String,
    pub quando: i64, // ms desde 1970, como o Date.getTime() da página
    pub titulo: String,
    pub corpo: String,
}

#[derive(Default)]
pub struct Agenda {
    avisos: Mutex<Vec<Aviso>>,
    disparados: Mutex<HashSet<String>>,
}

// fechar a janela = esconder (ligado pela página conforme a configuração)
static NA_BANDEJA: AtomicBool = AtomicBool::new(false);

// Computador dormindo na hora: aviso com mais de 10 min de atraso já não serve
// ("daqui a 30 min" chegando depois da prova).
const TOLERANCIA_MS: i64 = 10 * 60 * 1000;
const MAX_AVISOS: usize = 500;

fn agora_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

fn cortar(s: &str, max: usize) -> String {
    s.chars().take(max).collect()
}

#[tauri::command]
pub fn agendar_avisos(agenda: tauri::State<'_, Agenda>, avisos: Vec<Aviso>) -> usize {
    let mut lista: Vec<Aviso> = avisos
        .into_iter()
        .take(MAX_AVISOS)
        .map(|a| Aviso { titulo: cortar(&a.titulo, 120), corpo: cortar(&a.corpo, 400), ..a })
        .collect();
    lista.sort_by_key(|a| a.quando);
    let n = lista.len();
    *agenda.avisos.lock().unwrap() = lista;
    n
}

#[tauri::command]
pub fn configurar_bandeja(ligada: bool) {
    NA_BANDEJA.store(ligada, Ordering::Relaxed);
}

#[tauri::command]
pub fn testar_aviso(app: AppHandle) -> Result<(), String> {
    mostrar_aviso(
        &app,
        "Os avisos do caderno funcionam",
        "É assim que o planner vai lembrar você das provas e dos horários de estudo.",
    )
}

// Abrir junto com o Windows, já escondido ao lado do relógio. `ligar` vazio
// só consulta.
#[tauri::command]
pub fn inicio_automatico(app: AppHandle, ligar: Option<bool>) -> Result<bool, String> {
    let auto = app.autolaunch();
    if let Some(l) = ligar {
        let r = if l { auto.enable() } else { auto.disable() };
        r.map_err(|e| format!("Não deu para mudar o início com o Windows: {e}"))?;
    }
    auto.is_enabled().map_err(|e| e.to_string())
}

pub fn mostrar_aviso<R: Runtime>(app: &AppHandle<R>, titulo: &str, corpo: &str) -> Result<(), String> {
    app.notification()
        .builder()
        .title(titulo)
        .body(corpo)
        .show()
        .map_err(|e| format!("O Windows recusou o aviso: {e}"))
}

pub fn iniciar_relogio<R: Runtime>(app: AppHandle<R>) {
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_secs(10));
        let agora = agora_ms();
        let devidos: Vec<Aviso> = {
            let agenda = app.state::<Agenda>();
            let lista = agenda.avisos.lock().unwrap();
            let mut feitos = agenda.disparados.lock().unwrap();
            let mut saida = Vec::new();
            for a in lista.iter() {
                if a.quando <= agora && agora - a.quando <= TOLERANCIA_MS && !feitos.contains(&a.id) {
                    feitos.insert(a.id.clone());
                    saida.push(a.clone());
                }
            }
            saida
        };
        for a in devidos {
            let _ = mostrar_aviso(&app, &a.titulo, &a.corpo);
        }
    });
}

pub fn mostrar_janela<R: Runtime>(app: &AppHandle<R>) {
    if let Some(janela) = app.get_webview_window("main") {
        let _ = janela.unminimize();
        let _ = janela.show();
        let _ = janela.set_focus();
    }
}

pub fn criar_bandeja<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    let abrir = MenuItem::with_id(app, "abrir", "Abrir o caderno", true, None::<&str>)?;
    let sair = MenuItem::with_id(app, "sair", "Sair", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&abrir, &sair])?;
    let mut bandeja = TrayIconBuilder::with_id("principal")
        .tooltip("Caderno Digital")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, evento| match evento.id().as_ref() {
            "abrir" => mostrar_janela(app),
            "sair" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|icone, evento| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = evento {
                mostrar_janela(icone.app_handle());
            }
        });
    if let Some(imagem) = app.default_window_icon() {
        bandeja = bandeja.icon(imagem.clone());
    }
    bandeja.build(app)?;
    Ok(())
}

// Com os avisos ligados, o X esconde em vez de fechar. Na primeira vez, um
// aviso explica onde o caderno foi parar — sumir sem dizer nada parece defeito.
pub fn ao_fechar<R: Runtime>(janela: &tauri::Window<R>, evento: &tauri::WindowEvent) {
    if let tauri::WindowEvent::CloseRequested { api, .. } = evento {
        if janela.label() == "main" && NA_BANDEJA.load(Ordering::Relaxed) {
            api.prevent_close();
            let _ = janela.hide();
            avisar_primeira_vez(janela.app_handle());
        }
    }
}

fn avisar_primeira_vez<R: Runtime>(app: &AppHandle<R>) {
    let Ok(pasta) = app.path().app_data_dir() else { return };
    let marca = pasta.join("bandeja-avisada");
    if marca.exists() {
        return;
    }
    let _ = std::fs::create_dir_all(&pasta);
    let _ = std::fs::write(&marca, b"1");
    let _ = mostrar_aviso(
        app,
        "O caderno continua aberto",
        "Ele fica ao lado do relógio para avisar do planner. Para fechar de vez: botão direito no ícone, Sair.",
    );
}
