//! The native application menu.
//!
//! The menu mostly reports clicks: an item emits a `menu_*` event and the
//! frontend does the work. The HTML title bar emits the same events, so both
//! menus end in one code path. Quit closes the main window for the same
//! reason: the frontend then saves or asks before the process ends.
//!
//! Windows and Linux show an HTML title bar by default; there the native menu
//! is installed only when the user picks native window chrome. macOS always
//! has it.
//!
//! The labels live in `labels_for` because the menu is built without the
//! webview. They have to equal `menu.*` in `i18n/locales/*.json`; a test
//! compares the two.

use serde::{Deserialize, Serialize};
use std::sync::{Mutex, MutexGuard, PoisonError};
use tauri::menu::{Menu, MenuItemBuilder, SubmenuBuilder};
use tauri::{Emitter, Manager};

/// One entry of File > Open Recent: `name` is the label shown, `path` the
/// project file sent with `menu_open_recent` when the entry is clicked.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentProject {
    pub path: String,
    pub name: String,
}

/// Global menu state: what the menu is built from. Kept here so
/// every command that changes a part of it can rebuild the whole menu
/// without the frontend having to re-send everything each time.
struct MenuState {
    lang: String,
    recents: Vec<RecentProject>,
    /// A project is open, so there is a project folder to show.
    project_open: bool,
    /// When false (styled/hidden chrome on Win/Linux), skip installing the native menu.
    native_menu_enabled: bool,
}

static MENU_STATE: Mutex<MenuState> = Mutex::new(MenuState {
    lang: String::new(),
    recents: Vec::new(),
    project_open: false,
    // Default matches tauri.conf decorations:false + custom HTML titlebar.
    native_menu_enabled: false,
});

/// The menu state, also after a panic elsewhere poisoned the lock: the state
/// is a few plain values that are valid after any partial update, and a menu
/// that stops responding would be worse than one built from them.
fn menu_state() -> MutexGuard<'static, MenuState> {
    MENU_STATE.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Installs or removes the app menu based on `MENU_STATE.native_menu_enabled`.
fn apply_menu_from_state(app: &tauri::AppHandle) -> Result<(), String> {
    let (lang, recents, project_open, enabled) = {
        let state = menu_state();
        (
            if state.lang.is_empty() {
                "en".to_string()
            } else {
                state.lang.clone()
            },
            state.recents.clone(),
            state.project_open,
            state.native_menu_enabled,
        )
    };

    #[cfg(target_os = "macos")]
    {
        let _ = enabled; // macOS always keeps the menu bar
        let menu = build_menu(app, &lang, &recents, project_open).map_err(|e| e.to_string())?;
        app.set_menu(menu).map_err(|e| e.to_string())?;
        let _ = app.show_menu();
        return Ok(());
    }

    #[cfg(not(target_os = "macos"))]
    {
        if enabled {
            let menu = build_menu(app, &lang, &recents, project_open).map_err(|e| e.to_string())?;
            app.set_menu(menu).map_err(|e| e.to_string())?;
            let _ = app.show_menu();
        } else {
            let _ = app.hide_menu();
            let _ = app.remove_menu();
        }
        // Tool windows never show the main File/Edit/Help bar.
        strip_secondary_window_menus(app);
        Ok(())
    }
}

struct MenuLabels {
    file: &'static str,
    new_project: &'static str,
    open_project: &'static str,
    open_recent: &'static str,
    no_recent: &'static str,
    select_project: &'static str,
    save: &'static str,
    save_as: &'static str,
    find_duplicates: &'static str,
    import_audio: &'static str,
    import_folders: &'static str,
    export_soundboard: &'static str,
    import_soundboard: &'static str,
    quit: &'static str,
    edit: &'static str,
    undo: &'static str,
    redo: &'static str,
    settings: &'static str,
    open_themes_folder: &'static str,
    open_project_folder: &'static str,
    help: &'static str,
    check_updates: &'static str,
    about: &'static str,
}

fn labels_for(lang: &str) -> MenuLabels {
    match lang {
        "de" => MenuLabels {
            file: "Datei",
            new_project: "Neues Projekt",
            open_project: "Projekt öffnen",
            open_recent: "Zuletzt geöffnet",
            no_recent: "Keine zuletzt geöffneten Projekte",
            select_project: "Projekt auswählen",
            save: "Speichern",
            save_as: "Speichern unter…",
            find_duplicates: "Doppelte Sounds suchen…",
            import_audio: "Audiodateien importieren",
            import_folders: "Ordner importieren",
            export_soundboard: "Soundboard exportieren",
            import_soundboard: "Soundboard importieren",
            quit: "Beenden",
            edit: "Bearbeiten",
            undo: "Rückgängig",
            redo: "Wiederholen",
            settings: "Einstellungen",
            open_themes_folder: "Themes-Ordner öffnen",
            open_project_folder: "Projektordner öffnen",
            help: "Hilfe",
            check_updates: "Nach Updates suchen",
            about: "Über Sound Ninja",
        },
        "es" => MenuLabels {
            file: "Archivo",
            new_project: "Nuevo proyecto",
            open_project: "Abrir proyecto",
            open_recent: "Abrir reciente",
            no_recent: "No hay proyectos recientes",
            select_project: "Seleccionar proyecto",
            save: "Guardar",
            save_as: "Guardar como…",
            find_duplicates: "Buscar sonidos duplicados…",
            import_audio: "Importar archivos de audio",
            import_folders: "Importar carpetas",
            export_soundboard: "Exportar soundboard",
            import_soundboard: "Importar soundboard",
            quit: "Salir",
            edit: "Editar",
            undo: "Deshacer",
            redo: "Rehacer",
            settings: "Ajustes",
            open_themes_folder: "Abrir carpeta de temas",
            open_project_folder: "Abrir carpeta del proyecto",
            help: "Ayuda",
            check_updates: "Buscar actualizaciones",
            about: "Acerca de Sound Ninja",
        },
        "fr" => MenuLabels {
            file: "Fichier",
            new_project: "Nouveau projet",
            open_project: "Ouvrir un projet",
            open_recent: "Ouvrir un projet récent",
            no_recent: "Aucun projet récent",
            select_project: "Sélectionner un projet",
            save: "Enregistrer",
            save_as: "Enregistrer sous…",
            find_duplicates: "Rechercher les sons en double…",
            import_audio: "Importer des fichiers audio",
            import_folders: "Importer des dossiers",
            export_soundboard: "Exporter le soundboard",
            import_soundboard: "Importer un soundboard",
            quit: "Quitter",
            edit: "Édition",
            undo: "Annuler",
            redo: "Rétablir",
            settings: "Paramètres",
            open_themes_folder: "Ouvrir le dossier des thèmes",
            open_project_folder: "Ouvrir le dossier du projet",
            help: "Aide",
            check_updates: "Rechercher des mises à jour",
            about: "À propos de Sound Ninja",
        },
        "ja" => MenuLabels {
            file: "ファイル",
            new_project: "新規プロジェクト",
            open_project: "プロジェクトを開く",
            open_recent: "最近開いたプロジェクト",
            no_recent: "最近のプロジェクトはありません",
            select_project: "プロジェクトを選択",
            save: "保存",
            save_as: "名前を付けて保存…",
            find_duplicates: "重複サウンドを検索…",
            import_audio: "音声ファイルを読み込む",
            import_folders: "フォルダーを読み込む",
            export_soundboard: "サウンドボードを書き出す",
            import_soundboard: "サウンドボードを読み込む",
            quit: "終了",
            edit: "編集",
            undo: "元に戻す",
            redo: "やり直し",
            settings: "設定",
            open_themes_folder: "テーマフォルダーを開く",
            open_project_folder: "プロジェクトフォルダーを開く",
            help: "ヘルプ",
            check_updates: "更新を確認",
            about: "Sound Ninja について",
        },
        "zh-Hans" | "zh" => MenuLabels {
            file: "文件",
            new_project: "新建项目",
            open_project: "打开项目",
            open_recent: "打开最近的项目",
            no_recent: "没有最近的项目",
            select_project: "选择项目",
            save: "保存",
            save_as: "另存为…",
            find_duplicates: "查找重复声音…",
            import_audio: "导入音频文件",
            import_folders: "导入文件夹",
            export_soundboard: "导出音效板",
            import_soundboard: "导入音效板",
            quit: "退出",
            edit: "编辑",
            undo: "撤销",
            redo: "重做",
            settings: "设置",
            open_themes_folder: "打开主题文件夹",
            open_project_folder: "打开项目文件夹",
            help: "帮助",
            check_updates: "检查更新",
            about: "关于 Sound Ninja",
        },
        _ => MenuLabels {
            file: "File",
            new_project: "New Project",
            open_project: "Open Project",
            open_recent: "Open Recent",
            no_recent: "No recent projects",
            select_project: "Select Project",
            save: "Save",
            save_as: "Save As…",
            find_duplicates: "Find Duplicate Sounds…",
            import_audio: "Import Audio Files",
            import_folders: "Import Folders",
            export_soundboard: "Export Soundboard",
            import_soundboard: "Import Soundboard",
            quit: "Quit",
            edit: "Edit",
            undo: "Undo",
            redo: "Redo",
            settings: "Settings",
            open_themes_folder: "Open Themes Folder",
            open_project_folder: "Open Project Folder",
            help: "Help",
            check_updates: "Check for Updates",
            about: "About Sound Ninja",
        },
    }
}

fn build_menu(
    app: &tauri::AppHandle,
    lang: &str,
    recents: &[RecentProject],
    project_open: bool,
) -> tauri::Result<Menu<tauri::Wry>> {
    let l = labels_for(lang);

    let mut recent_submenu = SubmenuBuilder::new(app, l.open_recent);
    if recents.is_empty() {
        let empty = MenuItemBuilder::with_id("recent_none", l.no_recent)
            .enabled(false)
            .build(app)?;
        recent_submenu = recent_submenu.item(&empty);
    } else {
        for (i, r) in recents.iter().enumerate() {
            let item = MenuItemBuilder::with_id(format!("recent_{i}"), &r.name).build(app)?;
            recent_submenu = recent_submenu.item(&item);
        }
    }
    let recent_menu = recent_submenu.build()?;

    let quit = MenuItemBuilder::with_id("quit", l.quit);
    // Cmd+Q is the quit shortcut every macOS app answers to. On Windows and
    // Linux the combination stays free for the user's own sound hotkeys.
    #[cfg(target_os = "macos")]
    let quit = quit.accelerator("Cmd+Q");

    let file_menu = SubmenuBuilder::new(app, l.file)
        .item(&MenuItemBuilder::with_id("new_project", l.new_project).build(app)?)
        .item(&MenuItemBuilder::with_id("open_project", l.open_project).build(app)?)
        .item(&recent_menu)
        .item(&MenuItemBuilder::with_id("select_project", l.select_project).build(app)?)
        .item(
            &MenuItemBuilder::with_id("save", l.save)
                .accelerator("CmdOrCtrl+S")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("save_as", l.save_as)
                .accelerator("CmdOrCtrl+Shift+S")
                .build(app)?,
        )
        .item(&MenuItemBuilder::with_id("find_duplicates", l.find_duplicates).build(app)?)
        .separator()
        .item(&MenuItemBuilder::with_id("import_audio", l.import_audio).build(app)?)
        .item(&MenuItemBuilder::with_id("import_folders", l.import_folders).build(app)?)
        .item(&MenuItemBuilder::with_id("export_soundboard", l.export_soundboard).build(app)?)
        .item(&MenuItemBuilder::with_id("import_soundboard", l.import_soundboard).build(app)?)
        .separator()
        .item(&quit.build(app)?)
        .build()?;

    let mut settings_menu = SubmenuBuilder::new(app, l.edit)
        .item(
            &MenuItemBuilder::with_id("undo", l.undo)
                .accelerator("CmdOrCtrl+Z")
                .build(app)?,
        )
        .item(
            &MenuItemBuilder::with_id("redo", l.redo)
                .accelerator("CmdOrCtrl+Shift+Z")
                .build(app)?,
        )
        .separator()
        .item(&MenuItemBuilder::with_id("open_settings", l.settings).build(app)?)
        .separator()
        .item(&MenuItemBuilder::with_id("open_themes_folder", l.open_themes_folder).build(app)?);
    if project_open {
        settings_menu = settings_menu.item(
            &MenuItemBuilder::with_id("open_project_folder", l.open_project_folder).build(app)?,
        );
    }
    let settings_menu = settings_menu.build()?;

    let help_menu = SubmenuBuilder::new(app, l.help)
        .item(&MenuItemBuilder::with_id("check_updates", l.check_updates).build(app)?)
        .item(&MenuItemBuilder::with_id("about", l.about).build(app)?)
        .build()?;

    Menu::with_items(app, &[&file_menu, &settings_menu, &help_menu])
}

/// Called once at startup. Installs the menu where it is shown from the start
/// (macOS), in English until `rebuild_menu` sets the language, and registers
/// the handler that turns a click into a `menu_*` event.
///
/// One item is handled here instead of in the frontend: Quit closes the main
/// window.
pub fn setup(app: &mut tauri::App) -> tauri::Result<()> {
    {
        let mut state = menu_state();
        state.lang = "en".to_string();
        // Styled custom titlebar is the default on Win/Linux; macOS keeps native menu.
        #[cfg(target_os = "macos")]
        {
            state.native_menu_enabled = true;
        }
        #[cfg(not(target_os = "macos"))]
        {
            state.native_menu_enabled = false;
        }
    }
    // Install native menu only when enabled (macOS always; Win/Linux after user opts in).
    let _ = apply_menu_from_state(app.handle());

    app.on_menu_event(|app, event| {
        let id = event.id.as_ref();
        if let Some(rest) = id.strip_prefix("recent_") {
            if let Ok(idx) = rest.parse::<usize>() {
                let path = {
                    let state = menu_state();
                    state.recents.get(idx).map(|r| r.path.clone())
                };
                if let Some(path) = path {
                    app.emit("menu_open_recent", path).unwrap_or_default();
                }
            }
            return;
        }
        match id {
            "quit" => {
                // Quit is "close the main window", so it runs the same path as
                // the window's close button: the frontend saves or asks first,
                // then the window is destroyed and the backend shuts down in
                // order. Exiting the process here used to cut off a save in
                // progress and skip the unsaved-changes prompt.
                let closed = app.get_webview_window("main").is_some_and(|window| {
                    // The unsaved-changes prompt appears in this window; it
                    // has to be visible for the user to answer it.
                    let _ = window.unminimize();
                    let _ = window.set_focus();
                    window.close().is_ok()
                });
                if !closed {
                    app.exit(0);
                }
            }
            "new_project" => {
                app.emit("menu_new_project", ()).unwrap_or_default();
            }
            "open_project" => {
                app.emit("menu_open_project", ()).unwrap_or_default();
            }
            "select_project" => {
                app.emit("menu_select_project", ()).unwrap_or_default();
            }
            "save" => {
                app.emit("menu_save", ()).unwrap_or_default();
            }
            "save_as" => {
                app.emit("menu_save_as", ()).unwrap_or_default();
            }
            "find_duplicates" => {
                app.emit("menu_find_duplicates", ()).unwrap_or_default();
            }
            "import_audio" => {
                app.emit("menu_import_audio", ()).unwrap_or_default();
            }
            "import_folders" => {
                app.emit("menu_import_folders", ()).unwrap_or_default();
            }
            "export_soundboard" => {
                app.emit("menu_export_soundboard", ()).unwrap_or_default();
            }
            "import_soundboard" => {
                app.emit("menu_import_soundboard", ()).unwrap_or_default();
            }
            "undo" => {
                app.emit("menu_undo", ()).unwrap_or_default();
            }
            "redo" => {
                app.emit("menu_redo", ()).unwrap_or_default();
            }
            "open_settings" => {
                app.emit("menu_open_settings", ()).unwrap_or_default();
            }
            // The frontend knows where the user keeps themes and projects;
            // the default location is not it once they were moved. It opens
            // the folder through `open_folder_abs`.
            "open_themes_folder" => {
                app.emit("menu_open_themes_folder", ()).unwrap_or_default();
            }
            "open_project_folder" => {
                app.emit("menu_open_project_folder", ()).unwrap_or_default();
            }
            "about" => {
                app.emit("menu_open_about", ()).unwrap_or_default();
            }
            "check_updates" => {
                app.emit("menu_check_updates", ()).unwrap_or_default();
            }
            _ => {}
        }
    });

    Ok(())
}

// Window/menu commands must be `async`: a sync command runs on the main thread,
// and dispatching a window message from there deadlocks WebView2 on Windows —
// which leaves freshly created tool windows dead (`FailedToReceiveMessage`).
/// Sets the menu language (a locale code such as `de` or `zh-Hans`; unknown
/// codes give English) and rebuilds the menu, keeping the recent-projects
/// list. While the native menu is switched off no menu is built; the language
/// is kept for when it is switched on. Fails when the menu cannot be built or
/// installed.
#[tauri::command]
pub async fn rebuild_menu(app: tauri::AppHandle, lang: String) -> Result<(), String> {
    {
        let mut state = menu_state();
        state.lang = lang;
    }
    apply_menu_from_state(&app)
}

/// Replaces the recent-projects list and rebuilds the menu, keeping the
/// currently active language.
#[tauri::command]
pub async fn set_recent_projects(
    app: tauri::AppHandle,
    recents: Vec<RecentProject>,
) -> Result<(), String> {
    {
        let mut state = menu_state();
        state.recents = recents;
        if state.lang.is_empty() {
            state.lang = "en".to_string();
        }
    }
    apply_menu_from_state(&app)
}

/// Tells the menu whether a project is open and rebuilds it when that changed:
/// "Open Project Folder" is only there while there is one.
#[tauri::command]
pub async fn set_menu_project_open(app: tauri::AppHandle, open: bool) -> Result<(), String> {
    {
        let mut state = menu_state();
        if state.project_open == open {
            return Ok(());
        }
        state.project_open = open;
    }
    apply_menu_from_state(&app)
}

/// Applies window chrome: native OS decorations + menu vs undecorated custom UI.
///
/// - `native_chrome`: use the OS title bar and native app menu
/// - `hidden`: hide title bar entirely (no decorations, no menu on Win/Linux)
///
/// Applied to every window (main + secondary). Secondary windows keep an empty
/// explicit menu so File/Edit/Help from the app menu do not appear there.
///
/// macOS always keeps its menu bar (platform convention).
#[tauri::command]
pub async fn set_window_chrome(
    app: tauri::AppHandle,
    native_chrome: bool,
    hidden: bool,
) -> Result<(), String> {
    let use_native = native_chrome && !hidden;

    // macOS keeps traffic-light decorations; elsewhere follow the setting.
    #[cfg(target_os = "macos")]
    {
        let _ = use_native;
        for (_label, win) in app.webview_windows() {
            let _ = win.set_decorations(true);
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        for (_label, win) in app.webview_windows() {
            win.set_decorations(use_native).map_err(|e| e.to_string())?;
        }
    }

    {
        let mut state = menu_state();
        #[cfg(target_os = "macos")]
        {
            state.native_menu_enabled = true;
            let _ = use_native;
        }
        #[cfg(not(target_os = "macos"))]
        {
            state.native_menu_enabled = use_native;
        }
    }

    apply_menu_from_state(&app)
}

const SECONDARY_WINDOW_LABELS: &[&str] = &["record-editor", "theme-creator", "playing-list"];

fn strip_secondary_window_menus(app: &tauri::AppHandle) {
    for label in SECONDARY_WINDOW_LABELS {
        if let Some(win) = app.get_webview_window(label) {
            let _ = strip_menu_on(app, &win);
        }
    }
}

/// Give this window an empty menu so File/Edit/Help from the app menu do not show.
#[tauri::command]
pub async fn strip_window_menu(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
) -> Result<(), String> {
    strip_menu_on(&app, &window)
}

/// Strip menu on a window by label (call before show to avoid layout jitter).
#[tauri::command]
pub async fn strip_window_menu_for(app: tauri::AppHandle, label: String) -> Result<(), String> {
    use tauri::Manager;
    let window = app
        .get_webview_window(&label)
        .ok_or_else(|| format!("Window '{label}' not found"))?;
    strip_menu_on(&app, &window)
}

fn strip_menu_on(app: &tauri::AppHandle, window: &tauri::WebviewWindow) -> Result<(), String> {
    #[cfg(not(target_os = "macos"))]
    {
        // Important: assign an *explicit* empty menu. `remove_menu` alone leaves the
        // window eligible for the app-wide File/Edit/Help menu on the next
        // `app.set_menu` / `show_menu`, which is why secondary windows kept
        // showing the main menu after open.
        let empty = Menu::new(app).map_err(|e| e.to_string())?;
        window.set_menu(empty).map_err(|e| e.to_string())?;
    }
    #[cfg(target_os = "macos")]
    {
        let _ = (app, window);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The native menu and the menu the window draws itself (`menu.*` in the
    /// locale files) show the same commands. One wording for both.
    #[test]
    fn native_labels_match_the_locale_files() {
        let locales = [
            ("en", include_str!("../../../i18n/locales/en.json")),
            ("de", include_str!("../../../i18n/locales/de.json")),
            ("es", include_str!("../../../i18n/locales/es.json")),
            ("fr", include_str!("../../../i18n/locales/fr.json")),
            ("ja", include_str!("../../../i18n/locales/ja.json")),
            (
                "zh-Hans",
                include_str!("../../../i18n/locales/zh-Hans.json"),
            ),
        ];
        for (lang, json) in locales {
            let tree: serde_json::Value = serde_json::from_str(json).expect("locale file parses");
            // Taken apart without `..`: a label added to the menu does not
            // compile until it is compared here as well.
            let MenuLabels {
                file,
                new_project,
                open_project,
                open_recent,
                no_recent,
                select_project,
                save,
                save_as,
                find_duplicates,
                import_audio,
                import_folders,
                export_soundboard,
                import_soundboard,
                quit,
                edit,
                undo,
                redo,
                settings,
                open_themes_folder,
                open_project_folder,
                help,
                check_updates,
                about,
            } = labels_for(lang);
            let pairs = [
                ("file", file),
                ("newProject", new_project),
                ("openProject", open_project),
                ("openRecent", open_recent),
                ("noRecent", no_recent),
                ("selectProject", select_project),
                ("save", save),
                ("saveAs", save_as),
                ("findDuplicates", find_duplicates),
                ("importAudio", import_audio),
                ("importFolders", import_folders),
                ("exportSoundboard", export_soundboard),
                ("importSoundboard", import_soundboard),
                ("quit", quit),
                ("edit", edit),
                ("undo", undo),
                ("redo", redo),
                ("settings", settings),
                ("openThemesFolder", open_themes_folder),
                ("openProjectFolder", open_project_folder),
                ("help", help),
                ("checkUpdates", check_updates),
                ("about", about),
            ];
            for (key, native) in pairs {
                assert_eq!(
                    tree["menu"][key].as_str(),
                    Some(native),
                    "{lang}: menu.{key} differs from the native menu"
                );
            }
        }
    }
}
