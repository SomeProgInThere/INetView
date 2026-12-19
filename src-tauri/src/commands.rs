use inetview_core::netlist::{
    CellDetail, Design, DesignSummary, NetDetail, DEFAULT_GLOBAL_FANOUT_THRESHOLD,
};
use inetview_core::report::DesignReport;
use inetview_core::search::{HierarchyChildrenResponse, SearchRequest, SearchResponse};
use inetview_core::view::{ConeViewRequest, HierarchyViewRequest, ViewGraph};
use serde::{Deserialize, Serialize};
use std::collections::{HashSet, VecDeque};
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, RwLock};
use tauri::State;

pub struct AppState {
    pub design: RwLock<Option<Arc<Design>>>,
    pub netlist_dir: RwLock<Option<PathBuf>>,
    pub src_root: RwLock<Option<PathBuf>>,
    pub initial_file: Option<PathBuf>,
}

impl AppState {
    pub fn new(initial_file: Option<PathBuf>, src_root: Option<PathBuf>) -> Self {
        Self {
            design: RwLock::new(None),
            netlist_dir: RwLock::new(None),
            src_root: RwLock::new(src_root),
            initial_file,
        }
    }

    fn current_design(&self) -> Result<Arc<Design>, String> {
        self.design
            .read()
            .map_err(|_| "Design lock poisoned".to_string())?
            .clone()
            .ok_or_else(|| "No netlist loaded".to_string())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SourceLine {
    pub number: usize,
    pub text: String,
    pub highlighted: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SourceSnippet {
    pub file: String,
    pub resolved_path: String,
    pub start_line: usize,
    pub end_line: usize,
    pub lines: Vec<SourceLine>,
}

#[tauri::command]
pub fn get_initial_file(state: State<'_, AppState>) -> Option<String> {
    state
        .initial_file
        .as_ref()
        .map(|p| p.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn open_design_file(
    path: String,
    global_fanout_threshold: Option<usize>,
    state: State<'_, AppState>,
) -> Result<DesignSummary, String> {
    let path_buf = PathBuf::from(&path);
    let threshold = global_fanout_threshold.unwrap_or(DEFAULT_GLOBAL_FANOUT_THRESHOLD);

    let parsed = tauri::async_runtime::spawn_blocking(move || {
        Design::from_file(&path_buf, threshold).map(Arc::new)
    })
    .await
    .map_err(|e| format!("Worker join error: {e}"))?
    .map_err(|e| e.to_string())?;

    let summary = parsed.summary();

    {
        let mut guard = state
            .design
            .write()
            .map_err(|_| "Design lock poisoned".to_string())?;
        *guard = Some(parsed);
    }
    if let Some(parent) = Path::new(&path).parent() {
        if let Ok(mut dir_guard) = state.netlist_dir.write() {
            *dir_guard = Some(parent.to_path_buf());
        }
    }

    Ok(summary)
}

#[tauri::command]
pub fn get_design_summary(state: State<'_, AppState>) -> Result<Option<DesignSummary>, String> {
    let guard = state
        .design
        .read()
        .map_err(|_| "Design lock poisoned".to_string())?;
    Ok(guard.as_ref().map(|d| d.summary()))
}

#[tauri::command]
pub async fn get_design_report(
    module_id: Option<u32>,
    state: State<'_, AppState>,
) -> Result<DesignReport, String> {
    let design = state.current_design()?;
    tauri::async_runtime::spawn_blocking(move || design.build_design_report(module_id))
        .await
        .map_err(|e| format!("Worker join error: {e}"))?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_hierarchy_children(
    module_id: u32,
    path: String,
    leaf_limit: Option<usize>,
    net_limit: Option<usize>,
    state: State<'_, AppState>,
) -> Result<HierarchyChildrenResponse, String> {
    let design = state.current_design()?;
    let leaf_limit = leaf_limit.unwrap_or(200);
    let net_limit = net_limit.unwrap_or(200);

    tauri::async_runtime::spawn_blocking(move || {
        design.get_hierarchy_children(module_id, &path, leaf_limit, net_limit)
    })
    .await
    .map_err(|e| format!("Worker join error: {e}"))?
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_all_submodule_paths(
    module_id: u32,
    state: State<'_, AppState>,
) -> Result<Vec<String>, String> {
    let design = state.current_design()?;
    tauri::async_runtime::spawn_blocking(move || design.collect_submodule_paths(module_id, 256))
        .await
        .map_err(|e| format!("Worker join error: {e}"))?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn build_hierarchy_view(
    req: HierarchyViewRequest,
    state: State<'_, AppState>,
) -> Result<ViewGraph, String> {
    let design = state.current_design()?;
    tauri::async_runtime::spawn_blocking(move || design.build_hierarchy_view(&req))
        .await
        .map_err(|e| format!("Worker join error: {e}"))?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn build_cone_view(
    req: ConeViewRequest,
    state: State<'_, AppState>,
) -> Result<ViewGraph, String> {
    let design = state.current_design()?;
    tauri::async_runtime::spawn_blocking(move || design.build_cone_view(&req))
        .await
        .map_err(|e| format!("Worker join error: {e}"))?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn inspect_cell(
    module_id: u32,
    cell_id: u32,
    state: State<'_, AppState>,
) -> Result<CellDetail, String> {
    let design = state.current_design()?;
    tauri::async_runtime::spawn_blocking(move || design.inspect_cell(module_id, cell_id))
        .await
        .map_err(|e| format!("Worker join error: {e}"))?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn inspect_net(
    module_id: u32,
    net_id: u32,
    state: State<'_, AppState>,
) -> Result<NetDetail, String> {
    let design = state.current_design()?;
    tauri::async_runtime::spawn_blocking(move || design.inspect_net(module_id, net_id))
        .await
        .map_err(|e| format!("Worker join error: {e}"))?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn search_design(
    req: SearchRequest,
    state: State<'_, AppState>,
) -> Result<SearchResponse, String> {
    let design = state.current_design()?;
    tauri::async_runtime::spawn_blocking(move || design.search(&req))
        .await
        .map_err(|e| format!("Worker join error: {e}"))?
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_src_root(state: State<'_, AppState>) -> Result<Option<String>, String> {
    let guard = state
        .src_root
        .read()
        .map_err(|_| "Source root lock poisoned".to_string())?;
    Ok(guard.as_ref().map(|p| p.to_string_lossy().to_string()))
}

#[tauri::command]
pub fn set_src_root(
    path: Option<String>,
    state: State<'_, AppState>,
) -> Result<Option<String>, String> {
    let mut guard = state
        .src_root
        .write()
        .map_err(|_| "Source root lock poisoned".to_string())?;
    match path {
        Some(p) => {
            let trimmed = p.trim();
            if trimmed.is_empty() {
                *guard = None;
                return Ok(None);
            }
            let dir = Path::new(trimmed);
            if !dir.is_dir() {
                return Err(format!("Not a valid directory: {trimmed}"));
            }
            let resolved = dir.canonicalize().unwrap_or_else(|_| PathBuf::from(trimmed));
            let resolved_str = resolved.to_string_lossy().to_string();
            *guard = Some(resolved);
            Ok(Some(resolved_str))
        }
        None => {
            *guard = None;
            Ok(None)
        }
    }
}

/// Parses a Yosys `src` attribute string like `"alu.v:12.5-15.10"` or `"top.v:8.1-8.20|sub.v:3.1"`
/// and reads surrounding source lines safely relative to the netlist directory or `--src-root`.
#[tauri::command]
pub async fn read_source_snippet(
    src: String,
    context: Option<usize>,
    state: State<'_, AppState>,
) -> Result<SourceSnippet, String> {
    let first_entry = src.split('|').next().unwrap_or(&src).trim().to_string();
    let (file_part, start_line, end_line) = parse_yosys_src(&first_entry)
        .ok_or_else(|| format!("Could not parse Yosys src location: {src}"))?;

    let roots: Vec<PathBuf> = {
        let mut r = Vec::new();
        if let Ok(g) = state.src_root.read() {
            if let Some(p) = g.clone() {
                r.push(p);
            }
        }
        if let Ok(g) = state.netlist_dir.read() {
            if let Some(p) = g.clone() {
                r.push(p);
            }
        }
        r
    };

    let ctx = context.unwrap_or(18).min(200);
    tauri::async_runtime::spawn_blocking(move || {
        let resolved = resolve_safe_source_path(&file_part, &roots).ok_or_else(|| {
            format!("Source file not found: {file_part}. Use File → Set Source Folder… to select your RTL directory.")
        })?;

        let content =
            fs::read_to_string(&resolved).map_err(|e| format!("Failed reading source: {e}"))?;
        let all_lines: Vec<&str> = content.lines().collect();
        let total = all_lines.len();
        let s = start_line.clamp(1, total.max(1));
        let e = end_line.clamp(s, total.max(1));
        let win_start = s.saturating_sub(ctx).max(1);
        let win_end = (e + ctx).min(total);

        let mut lines = Vec::with_capacity(win_end.saturating_sub(win_start) + 1);
        for line_no in win_start..=win_end {
            if let Some(txt) = all_lines.get(line_no - 1) {
                lines.push(SourceLine {
                    number: line_no,
                    text: (*txt).to_string(),
                    highlighted: line_no >= s && line_no <= e,
                });
            }
        }

        Ok(SourceSnippet {
            file: file_part,
            resolved_path: resolved.to_string_lossy().to_string(),
            start_line: s,
            end_line: e,
            lines,
        })
    })
    .await
    .map_err(|e| format!("Worker join error: {e}"))?
}

#[tauri::command]
pub async fn save_exported_file(path: String, bytes: Vec<u8>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || fs::write(&path, &bytes))
        .await
        .map_err(|e| format!("Worker join error: {e}"))?
        .map_err(|e| format!("Failed writing export file: {e}"))
}

fn parse_yosys_src(entry: &str) -> Option<(String, usize, usize)> {
    // Split on the last ':' (handles Windows/Unix paths cleanly)
    let colon = entry.rfind(':')?;
    let file = entry[..colon].trim().to_string();
    let loc = entry[colon + 1..].trim();
    if file.is_empty() || loc.is_empty() {
        return None;
    }
    let mut parts = loc.split('-');
    let start_str = parts.next()?.split('.').next()?;
    let start: usize = start_str.parse().ok()?;
    let end: usize = parts
        .next()
        .and_then(|s| s.split('.').next())
        .and_then(|s| s.parse().ok())
        .unwrap_or(start);
    Some((file, start, end))
}

const IGNORED_SEARCH_DIRS: &[&str] = &[
    ".git",
    "node_modules",
    "target",
    ".hg",
    ".svn",
    "__pycache__",
    ".venv",
    "venv",
];
const MAX_SEARCH_DEPTH: usize = 24;
const MAX_SEARCH_ENTRIES: usize = 50_000;

fn extract_normal_components(normalized_path: &str) -> Vec<String> {
    Path::new(normalized_path)
        .components()
        .filter_map(|c| match c {
            Component::Normal(s) => Some(s.to_string_lossy().to_string()),
            _ => None,
        })
        .collect()
}

fn suffix_match_score(candidate: &Path, target_parts: &[String]) -> usize {
    let cand_parts: Vec<String> = candidate
        .components()
        .filter_map(|c| match c {
            Component::Normal(s) => Some(s.to_string_lossy().to_string()),
            _ => None,
        })
        .collect();
    let mut score = 0usize;
    let mut ci = cand_parts.len();
    let mut ti = target_parts.len();
    while ci > 0 && ti > 0 {
        ci -= 1;
        ti -= 1;
        if cand_parts[ci] == target_parts[ti] {
            score += 1;
        } else {
            break;
        }
    }
    score
}

fn resolve_safe_source_path(file_part: &str, roots: &[PathBuf]) -> Option<PathBuf> {
    let normalized = file_part.replace('\\', "/");
    let candidate = Path::new(&normalized);

    let canon_roots: Vec<PathBuf> = roots
        .iter()
        .filter_map(|r| r.canonicalize().ok())
        .collect();
    if canon_roots.is_empty() {
        return None;
    }

    // 1. Fast path: direct match inside any canonicalized root
    if candidate.is_absolute() {
        if let Ok(canon) = candidate.canonicalize() {
            if canon.is_file() && canon_roots.iter().any(|cr| canon.starts_with(cr)) {
                return Some(canon);
            }
        }
    } else {
        for canon_root in &canon_roots {
            let joined = canon_root.join(candidate);
            if let Ok(canon) = joined.canonicalize() {
                if canon.starts_with(canon_root) && canon.is_file() {
                    return Some(canon);
                }
            }
        }
    }

    // 2. Recursive fallback: bounded BFS within each root (priority order preserved)
    let target_parts = extract_normal_components(&normalized);
    let target_name = target_parts.last()?;

    for canon_root in &canon_roots {
        let mut queue: VecDeque<(PathBuf, usize)> = VecDeque::new();
        let mut visited_dirs: HashSet<PathBuf> = HashSet::new();
        visited_dirs.insert(canon_root.clone());
        queue.push_back((canon_root.clone(), 0));

        let mut visited_entries = 0usize;
        let mut best: Option<(usize, usize, PathBuf)> = None; // (suffix_score, depth, path)

        while let Some((dir, depth)) = queue.pop_front() {
            let Ok(read_dir) = fs::read_dir(&dir) else {
                continue;
            };
            for entry in read_dir.flatten() {
                visited_entries += 1;
                if visited_entries > MAX_SEARCH_ENTRIES {
                    break;
                }
                let path = entry.path();
                let Ok(file_type) = entry.file_type() else {
                    continue;
                };
                if file_type.is_dir() {
                    if depth >= MAX_SEARCH_DEPTH {
                        continue;
                    }
                    let name = entry.file_name();
                    let name_str = name.to_string_lossy();
                    if IGNORED_SEARCH_DIRS.contains(&name_str.as_ref()) {
                        continue;
                    }
                    if let Ok(canon_dir) = path.canonicalize() {
                        if canon_dir.starts_with(canon_root) && visited_dirs.insert(canon_dir.clone())
                        {
                            queue.push_back((canon_dir, depth + 1));
                        }
                    }
                } else if file_type.is_file() || file_type.is_symlink() {
                    let name = entry.file_name();
                    if name.to_string_lossy() != *target_name {
                        continue;
                    }
                    let Ok(canon) = path.canonicalize() else {
                        continue;
                    };
                    if !canon.starts_with(canon_root) || !canon.is_file() {
                        continue;
                    }
                    let score = suffix_match_score(&canon, &target_parts);
                    let replace = match &best {
                        None => true,
                        Some((best_score, best_depth, best_path)) => {
                            score > *best_score
                                || (score == *best_score && depth < *best_depth)
                                || (score == *best_score
                                    && depth == *best_depth
                                    && canon < *best_path)
                        }
                    };
                    if replace {
                        best = Some((score, depth, canon));
                    }
                }
            }
            if visited_entries > MAX_SEARCH_ENTRIES {
                break;
            }
        }

        if let Some((_, _, path)) = best {
            return Some(path);
        }
    }

    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    struct TempDirGuard(PathBuf);

    impl TempDirGuard {
        fn new(label: &str) -> Self {
            let nanos = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            let dir = std::env::temp_dir().join(format!(
                "inetview_src_test_{label}_{}_{nanos}",
                std::process::id()
            ));
            fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }
    }

    impl Drop for TempDirGuard {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn write_file(path: &Path, content: &str) {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).unwrap();
        }
        fs::write(path, content).unwrap();
    }

    #[test]
    fn resolves_direct_relative_path_inside_root() {
        let tmp = TempDirGuard::new("direct");
        let file = tmp.0.join("rtl/top.v");
        write_file(&file, "module top; endmodule\n");

        let resolved = resolve_safe_source_path("rtl/top.v", &[tmp.0.clone()]);
        assert_eq!(resolved, Some(file.canonicalize().unwrap()));
    }

    #[test]
    fn resolves_recursively_in_nested_subdirectory() {
        let tmp = TempDirGuard::new("recursive");
        let file = tmp.0.join("hw/rtl/core/alu.v");
        write_file(&file, "module alu; endmodule\n");

        let resolved = resolve_safe_source_path("alu.v", &[tmp.0.clone()]);
        assert_eq!(resolved, Some(file.canonicalize().unwrap()));
    }

    #[test]
    fn disambiguates_multiple_files_using_trailing_components() {
        let tmp = TempDirGuard::new("disambig");
        let tb_alu = tmp.0.join("tb/alu.v");
        let hw_alu = tmp.0.join("hw/cpu/alu.v");
        write_file(&tb_alu, "module tb_alu; endmodule\n");
        write_file(&hw_alu, "module cpu_alu; endmodule\n");

        let expected = Some(hw_alu.canonicalize().unwrap());
        assert_eq!(
            resolve_safe_source_path("cpu/alu.v", &[tmp.0.clone()]),
            expected
        );
        assert_eq!(
            resolve_safe_source_path("/buildbox/proj/cpu/alu.v", &[tmp.0.clone()]),
            expected
        );
    }

    #[test]
    fn rejects_paths_outside_root() {
        let tmp = TempDirGuard::new("contain");
        let root = tmp.0.join("root");
        fs::create_dir_all(&root).unwrap();
        let outside = tmp.0.join("outside.v");
        write_file(&outside, "module secret; endmodule\n");

        assert_eq!(
            resolve_safe_source_path("../outside.v", &[root.clone()]),
            None
        );
        assert_eq!(
            resolve_safe_source_path(&outside.to_string_lossy(), &[root]),
            None
        );
    }
}
