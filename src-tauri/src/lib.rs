mod repository;

use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use repository::DatasetSnapshot;
use serde::Serialize;
use std::{
    path::{Path, PathBuf},
    sync::Mutex,
};
use tauri::{AppHandle, Emitter, State};

#[derive(Default)]
struct AppState {
    root: Mutex<Option<PathBuf>>,
    watcher: Mutex<Option<RecommendedWatcher>>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct DatasetChangedEvent {
    changed_path_count: usize,
}

#[derive(Clone, Serialize)]
struct WatchErrorEvent {
    message: String,
}

#[tauri::command]
fn open_dataset(
    path: String,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<DatasetSnapshot, String> {
    let snapshot = repository::load_dataset(Path::new(&path))?;
    let canonical_root = PathBuf::from(&snapshot.root_path);
    let watcher = create_watcher(&canonical_root, app)?;

    *state
        .watcher
        .lock()
        .map_err(|_| "无法更新目录监听器状态".to_string())? = Some(watcher);
    *state
        .root
        .lock()
        .map_err(|_| "无法更新当前数据目录状态".to_string())? = Some(canonical_root);

    Ok(snapshot)
}

#[tauri::command]
fn reload_dataset(state: State<'_, AppState>) -> Result<DatasetSnapshot, String> {
    let root = state
        .root
        .lock()
        .map_err(|_| "无法读取当前数据目录状态".to_string())?
        .clone()
        .ok_or_else(|| "尚未选择 Bee Notes 数据目录".to_string())?;

    repository::load_dataset(&root)
}

fn create_watcher(root: &Path, app: AppHandle) -> Result<RecommendedWatcher, String> {
    let mut watcher = notify::recommended_watcher(move |result: notify::Result<notify::Event>| {
        match result {
            Ok(event) => {
                let _ = app.emit(
                    "dataset://changed",
                    DatasetChangedEvent {
                        changed_path_count: event.paths.len(),
                    },
                );
            }
            Err(error) => {
                let _ = app.emit(
                    "dataset://watch-error",
                    WatchErrorEvent {
                        message: error.to_string(),
                    },
                );
            }
        }
    })
    .map_err(|error| format!("无法创建目录监听器: {error}"))?;

    watcher
        .watch(root, RecursiveMode::Recursive)
        .map_err(|error| format!("无法监听数据目录 {}: {error}", root.display()))?;
    Ok(watcher)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_clipboard_manager::init())
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![open_dataset, reload_dataset])
        .run(tauri::generate_context!())
        .expect("error while running Bee Notes Desktop");
}
