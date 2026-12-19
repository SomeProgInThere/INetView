use crate::netlist::{Design, ModuleGraph};
use crate::symbols::{clean_cell_type_name, clean_instance_label, CellCategory, SymbolKind};
use crate::yosys::PortDirection;
use crate::{InetviewError, Result};
use regex::RegexBuilder;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HierarchyItem {
    pub name: String,
    pub display_name: String,
    pub path: String,
    pub module_id: u32,
    pub cell_id: u32,
    pub cell_type: String,
    pub display_type: String,
    pub submodule_id: Option<u32>,
    pub has_children: bool,
    pub child_cell_count: usize,
    pub symbol: SymbolKind,
    pub category: CellCategory,
    pub hide_name: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModulePortItem {
    pub id: u32,
    pub name: String,
    pub direction: PortDirection,
    pub width: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModuleNetItem {
    pub id: u32,
    pub name: String,
    pub width: usize,
    pub fanout: usize,
    pub is_global: bool,
    pub hide_name: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HierarchyChildrenResponse {
    pub module_id: u32,
    pub module_name: String,
    pub path: String,
    pub submodules: Vec<HierarchyItem>,
    pub leaf_cells: Vec<HierarchyItem>,
    pub total_leaf_cells: usize,
    pub ports: Vec<ModulePortItem>,
    pub nets: Vec<ModuleNetItem>,
    pub total_nets: usize,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SearchKind {
    All,
    Module,
    Cell,
    Net,
    Port,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SearchRequest {
    pub query: String,
    #[serde(default = "default_search_kind")]
    pub kind: SearchKind,
    pub module_id: Option<u32>,
    pub limit: Option<usize>,
    #[serde(default)]
    pub use_regex: bool,
}

fn default_search_kind() -> SearchKind {
    SearchKind::All
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchHit {
    pub kind: String, // "module" | "cell" | "net" | "port"
    pub name: String,
    pub detail: String,
    pub module_id: u32,
    pub module_name: String,
    pub cell_id: Option<u32>,
    pub net_id: Option<u32>,
    pub port_id: Option<u32>,
    pub submodule_id: Option<u32>,
    pub score: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SearchResponse {
    pub query: String,
    pub total_matches: usize,
    pub hits: Vec<SearchHit>,
}

impl Design {
    /// Lazily fetches children (submodules, paginated leaf cells, ports, nets) of a module or
    /// hierarchy path such as `top` or `top/u_cpu/u_alu`.
    pub fn get_hierarchy_children(
        &self,
        module_id: u32,
        path: &str,
        leaf_limit: usize,
        net_limit: usize,
    ) -> Result<HierarchyChildrenResponse> {
        let m = self.resolve_path_module(module_id, path)?;

        let mut submodules = Vec::new();
        let mut leaf_cells = Vec::new();
        let mut total_leaf_cells = 0usize;

        for cell in &m.cells {
            let child_path = if path.is_empty() {
                cell.name.clone()
            } else {
                format!("{path}/{}", cell.name)
            };

            let display_name = clean_instance_label(
                &cell.name,
                &cell.cell_type,
                cell.hide_name,
                cell.op_badge.as_deref(),
            );

            if let Some(sub_id) = cell.submodule {
                let sub_mod = self.module(sub_id)?;
                submodules.push(HierarchyItem {
                    name: cell.name.clone(),
                    display_name,
                    path: child_path,
                    module_id: m.id,
                    cell_id: cell.id,
                    cell_type: cell.cell_type.clone(),
                    display_type: cell.cell_type.clone(),
                    submodule_id: Some(sub_id),
                    has_children: !sub_mod.cells.is_empty(),
                    child_cell_count: sub_mod.cells.len(),
                    symbol: cell.symbol,
                    category: cell.category,
                    hide_name: cell.hide_name,
                });
            } else {
                total_leaf_cells += 1;
                if leaf_cells.len() < leaf_limit {
                    leaf_cells.push(HierarchyItem {
                        name: cell.name.clone(),
                        display_name,
                        path: child_path,
                        module_id: m.id,
                        cell_id: cell.id,
                        cell_type: cell.cell_type.clone(),
                        display_type: clean_cell_type_name(&cell.cell_type),
                        submodule_id: None,
                        has_children: false,
                        child_cell_count: 0,
                        symbol: cell.symbol,
                        category: cell.category,
                        hide_name: cell.hide_name,
                    });
                }
            }
        }

        submodules.sort_by(|a, b| a.display_name.cmp(&b.display_name));
        leaf_cells.sort_by(|a, b| a.display_name.cmp(&b.display_name));

        let ports = m
            .ports
            .iter()
            .map(|p| ModulePortItem {
                id: p.id,
                name: p.name.clone(),
                direction: p.direction,
                width: p.width,
            })
            .collect();

        // Show user-named nets first, sorted alphabetically, then hidden nets
        let mut net_indices: Vec<usize> = (0..m.net_names.len()).collect();
        net_indices.sort_by(|&a, &b| {
            let na = &m.net_names[a];
            let nb = &m.net_names[b];
            na.hide_name
                .cmp(&nb.hide_name)
                .then_with(|| na.name.cmp(&nb.name))
        });

        let total_nets = net_indices.len();
        let nets = net_indices
            .into_iter()
            .take(net_limit)
            .map(|idx| {
                let n = &m.net_names[idx];
                ModuleNetItem {
                    id: n.id,
                    name: n.name.clone(),
                    width: n.width,
                    fanout: n.fanout,
                    is_global: n.is_global,
                    hide_name: n.hide_name,
                }
            })
            .collect();

        Ok(HierarchyChildrenResponse {
            module_id: m.id,
            module_name: m.name.clone(),
            path: path.to_string(),
            submodules,
            leaf_cells,
            total_leaf_cells,
            ports,
            nets,
            total_nets,
        })
    }

    /// Recursively collects all nested submodule instance paths under `module_id` (cycle-safe,
    /// deterministic order, capped at `max_paths`).
    pub fn collect_submodule_paths(&self, module_id: u32, max_paths: usize) -> Result<Vec<String>> {
        let mut out = Vec::new();
        let mut active_stack = vec![module_id];
        self.collect_submodule_paths_inner(module_id, "", max_paths, &mut active_stack, &mut out)?;
        Ok(out)
    }

    fn collect_submodule_paths_inner(
        &self,
        module_id: u32,
        prefix: &str,
        max_paths: usize,
        active_stack: &mut Vec<u32>,
        out: &mut Vec<String>,
    ) -> Result<()> {
        if out.len() >= max_paths {
            return Ok(());
        }
        let m = self.module(module_id)?;
        let mut sub_cells: Vec<(&str, u32)> = m
            .cells
            .iter()
            .filter_map(|c| c.submodule.map(|sid| (c.name.as_str(), sid)))
            .collect();
        sub_cells.sort_by(|a, b| a.0.cmp(b.0));

        for (name, sub_id) in sub_cells {
            if out.len() >= max_paths {
                break;
            }
            if active_stack.contains(&sub_id) {
                continue;
            }
            let path = if prefix.is_empty() {
                name.to_string()
            } else {
                format!("{prefix}/{name}")
            };
            out.push(path.clone());
            active_stack.push(sub_id);
            self.collect_submodule_paths_inner(sub_id, &path, max_paths, active_stack, out)?;
            active_stack.pop();
        }
        Ok(())
    }

    fn resolve_path_module(&self, base_module_id: u32, path: &str) -> Result<&ModuleGraph> {
        let mut current = self.module(base_module_id)?;
        if path.is_empty() {
            return Ok(current);
        }
        for segment in path.split('/').filter(|s| !s.is_empty()) {
            let &cell_id = current
                .cell_by_name
                .get(segment)
                .ok_or_else(|| InetviewError::InvalidPath(path.to_string()))?;
            let sub_id = current.cells[cell_id as usize]
                .submodule
                .ok_or_else(|| InetviewError::InvalidPath(path.to_string()))?;
            current = self.module(sub_id)?;
        }
        Ok(current)
    }

    pub fn search(&self, req: &SearchRequest) -> Result<SearchResponse> {
        let limit = req.limit.unwrap_or(80).clamp(1, 500);
        let q = req.query.trim();
        let q_lower = q.to_ascii_lowercase();
        let regex = if req.use_regex && !q.is_empty() {
            RegexBuilder::new(q).case_insensitive(true).build().ok()
        } else {
            None
        };

        let modules_to_scan: Vec<&ModuleGraph> = match req.module_id {
            Some(mid) => vec![self.module(mid)?],
            None => self.modules.iter().collect(),
        };

        let mut hits: Vec<SearchHit> = Vec::new();
        let mut total_matches = 0usize;

        for m in modules_to_scan {
            // Modules
            if matches!(req.kind, SearchKind::All | SearchKind::Module) {
                if let Some(score) = match_score(&m.name, &q_lower, regex.as_ref()) {
                    total_matches += 1;
                    hits.push(SearchHit {
                        kind: "module".to_string(),
                        name: m.name.clone(),
                        detail: format!("{} cells, {} ports", m.cells.len(), m.ports.len()),
                        module_id: m.id,
                        module_name: m.name.clone(),
                        cell_id: None,
                        net_id: None,
                        port_id: None,
                        submodule_id: Some(m.id),
                        score: score + 15,
                    });
                }
            }

            // Ports
            if matches!(req.kind, SearchKind::All | SearchKind::Port) {
                for p in &m.ports {
                    if let Some(score) = match_score(&p.name, &q_lower, regex.as_ref()) {
                        total_matches += 1;
                        if hits.len() < limit * 8 {
                            hits.push(SearchHit {
                                kind: "port".to_string(),
                                name: p.name.clone(),
                                detail: if p.width > 1 {
                                    format!("{:?} [{}:0]", p.direction, p.width - 1)
                                } else {
                                    format!("{:?}", p.direction)
                                },
                                module_id: m.id,
                                module_name: m.name.clone(),
                                cell_id: None,
                                net_id: None,
                                port_id: Some(p.id),
                                submodule_id: None,
                                score: score + 10,
                            });
                        }
                    }
                }
            }

            // Cells (match on instance name OR cell type)
            if matches!(req.kind, SearchKind::All | SearchKind::Cell) {
                for c in &m.cells {
                    let s1 = match_score(&c.name, &q_lower, regex.as_ref());
                    let s2 = match_score(&c.cell_type, &q_lower, regex.as_ref()).map(|s| s - 5);
                    if let Some(best) = s1.into_iter().chain(s2).max() {
                        total_matches += 1;
                        if hits.len() < limit * 8 {
                            let bonus = if c.submodule.is_some() { 8 } else if !c.hide_name { 4 } else { 0 };
                            hits.push(SearchHit {
                                kind: "cell".to_string(),
                                name: c.name.clone(),
                                detail: c.cell_type.clone(),
                                module_id: m.id,
                                module_name: m.name.clone(),
                                cell_id: Some(c.id),
                                net_id: None,
                                port_id: None,
                                submodule_id: c.submodule,
                                score: best + bonus,
                            });
                        }
                    }
                }
            }

            // Nets
            if matches!(req.kind, SearchKind::All | SearchKind::Net) {
                for n in &m.net_names {
                    if let Some(score) = match_score(&n.name, &q_lower, regex.as_ref()) {
                        total_matches += 1;
                        if hits.len() < limit * 8 {
                            let bonus = if !n.hide_name { 5 } else { -3 };
                            hits.push(SearchHit {
                                kind: "net".to_string(),
                                name: n.name.clone(),
                                detail: format!("{}b, fanout {}", n.width, n.fanout),
                                module_id: m.id,
                                module_name: m.name.clone(),
                                cell_id: None,
                                net_id: Some(n.id),
                                port_id: None,
                                submodule_id: None,
                                score: score + bonus,
                            });
                        }
                    }
                }
            }
        }

        hits.sort_by(|a, b| b.score.cmp(&a.score).then_with(|| a.name.cmp(&b.name)));
        hits.truncate(limit);

        Ok(SearchResponse {
            query: req.query.clone(),
            total_matches,
            hits,
        })
    }
}

fn match_score(text: &str, q_lower: &str, regex: Option<&regex::Regex>) -> Option<i32> {
    if let Some(re) = regex {
        return re.find(text).map(|m| 80 - (m.start().min(60) as i32));
    }
    if q_lower.is_empty() {
        return Some(10);
    }
    let lower = text.to_ascii_lowercase();
    if lower == q_lower {
        return Some(120);
    }
    if lower.starts_with(q_lower) {
        return Some(100 - (lower.len().saturating_sub(q_lower.len()).min(30) as i32));
    }
    if let Some(pos) = lower.find(q_lower) {
        return Some(75 - (pos.min(40) as i32));
    }
    // Lightweight fuzzy subsequence fallback for multi-token identifiers like "ualu" -> "u_alu"
    let mut qi = q_lower.bytes();
    let mut cur = qi.next()?;
    let mut first_pos = None;
    for (idx, b) in lower.bytes().enumerate() {
        if b == cur {
            if first_pos.is_none() {
                first_pos = Some(idx);
            }
            match qi.next() {
                Some(next_b) => cur = next_b,
                None => {
                    let spread = idx - first_pos.unwrap_or(0);
                    return Some(40 - (spread.min(35) as i32));
                }
            }
        }
    }
    None
}
