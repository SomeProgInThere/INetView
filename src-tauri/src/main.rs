#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;

use commands::AppState;
use std::path::PathBuf;

fn main() {
    let mut args = std::env::args().skip(1);
    let mut initial_file: Option<PathBuf> = None;
    let mut src_root: Option<PathBuf> = None;

    while let Some(arg) = args.next() {
        if arg == "--src-root" {
            if let Some(dir) = args.next() {
                src_root = Some(PathBuf::from(dir));
            }
        } else if !arg.starts_with('-') && initial_file.is_none() {
            let p = PathBuf::from(&arg);
            let abs = if p.is_absolute() {
                p
            } else {
                std::env::current_dir()
                    .map(|cwd| cwd.join(&p))
                    .unwrap_or(p)
            };
            initial_file = Some(abs);
        }
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::new(initial_file, src_root))
        .invoke_handler(tauri::generate_handler![
            commands::get_initial_file,
            commands::get_src_root,
            commands::set_src_root,
            commands::open_design_file,
            commands::get_design_summary,
            commands::get_design_report,
            commands::get_hierarchy_children,
            commands::get_all_submodule_paths,
            commands::build_hierarchy_view,
            commands::build_cone_view,
            commands::inspect_cell,
            commands::inspect_net,
            commands::search_design,
            commands::read_source_snippet,
            commands::save_exported_file,
        ])
        .run(tauri::generate_context!())
        .expect("error while running inetview tauri application");
}
