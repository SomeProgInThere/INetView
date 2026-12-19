use crate::layout::compute_fast_layout;
use crate::netlist::{Design, ModuleGraph, PinEndpoint};
use crate::symbols::{
    clean_cell_type_name, clean_instance_label, is_power_pin_name, CellCategory, SymbolKind,
};
use crate::yosys::{BitVal, PortDirection};
use crate::Result;
use ahash::{AHashMap, AHashSet};
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;

pub const DEFAULT_AUTO_LAYOUT_LIMIT: usize = 1500;
pub const DEFAULT_CONE_MAX_NODES: usize = 400;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ViewMode {
    Hierarchy,
    Cone,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ViewNodeKind {
    Port,
    Cell,
    Submodule,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PortSide {
    West,
    East,
    South,
    North,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ViewPort {
    pub id: String,
    pub name: String,
    pub direction: PortDirection,
    pub side: PortSide,
    pub width: usize,
    pub constant_value: Option<String>,
    pub stub_label: Option<String>,
    pub logical_net_id: Option<String>,
    pub net_id: Option<u32>,
    pub is_global: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PrecomputedRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PrecomputedPoint {
    pub x: f64,
    pub y: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ViewNode {
    pub id: String,
    pub label: String,
    pub instance_path: String,
    pub module_id: u32,
    pub cell_id: Option<u32>,
    pub port_id: Option<u32>,
    pub submodule_id: Option<u32>,
    pub cell_type: String,
    pub display_type: String,
    pub kind: ViewNodeKind,
    pub symbol: SymbolKind,
    pub category: CellCategory,
    pub op_badge: Option<String>,
    pub is_expanded: bool,
    pub hide_name: bool,
    pub src: Option<String>,
    pub ports: Vec<ViewPort>,
    pub children: Vec<ViewNode>,
    pub precomputed: Option<PrecomputedRect>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ViewEdge {
    pub id: String,
    pub source_node: String,
    pub source_port: String,
    pub target_node: String,
    pub target_port: String,
    pub width: usize,
    pub label: String,
    pub net_name: String,
    pub module_id: u32,
    pub net_id: Option<u32>,
    pub logical_net_id: String,
    pub is_global: bool,
    pub sections: Option<Vec<PrecomputedPoint>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ViewGraph {
    pub mode: ViewMode,
    pub root_module_id: u32,
    pub root_module_name: String,
    pub nodes: Vec<ViewNode>,
    pub edges: Vec<ViewEdge>,
    pub visible_cell_count: usize,
    pub visible_edge_count: usize,
    pub total_module_cells: usize,
    pub exceeds_auto_layout_limit: bool,
    pub truncated: bool,
    pub precomputed_layout: bool,
    pub visible_cell_ids: Vec<u32>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct HierarchyViewRequest {
    pub module_id: u32,
    #[serde(default)]
    pub expanded_paths: Vec<String>,
    #[serde(default)]
    pub hidden_paths: Vec<String>,
    #[serde(default)]
    pub show_global_nets: bool,
    #[serde(default)]
    pub force_full_layout: bool,
    #[serde(default)]
    pub use_fast_layout: bool,
    pub auto_layout_limit: Option<usize>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ConeDirection {
    None,
    FanIn,
    FanOut,
    Both,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ConeViewRequest {
    pub module_id: u32,
    #[serde(default)]
    pub existing_cell_ids: Vec<u32>,
    #[serde(default)]
    pub seed_cell_ids: Vec<u32>,
    #[serde(default)]
    pub seed_port_ids: Vec<u32>,
    #[serde(default)]
    pub seed_net_ids: Vec<u32>,
    pub direction: ConeDirection,
    #[serde(default = "default_cone_depth")]
    pub depth: usize,
    #[serde(default)]
    pub stop_at_sequential: bool,
    #[serde(default)]
    pub bit_filter: Option<Vec<u32>>,
    #[serde(default)]
    pub shortest_path: Option<(u32, u32)>,
    #[serde(default)]
    pub hidden_cell_ids: Vec<u32>,
    #[serde(default)]
    pub show_global_nets: bool,
    pub max_nodes: Option<usize>,
}

fn default_cone_depth() -> usize {
    1
}

impl Design {
    pub fn build_hierarchy_view(&self, req: &HierarchyViewRequest) -> Result<ViewGraph> {
        let root_mod = self.module(req.module_id)?;
        let limit = req.auto_layout_limit.unwrap_or(DEFAULT_AUTO_LAYOUT_LIMIT);
        let expanded: AHashSet<&str> = req.expanded_paths.iter().map(String::as_str).collect();
        let hidden: AHashSet<&str> = req.hidden_paths.iter().map(String::as_str).collect();

        // Fast pre-count of how many leaf nodes would be produced so huge flat modules never freeze ELK
        let estimated = self.estimate_visible_cells(root_mod, "", &expanded, &hidden);
        if estimated > limit && !req.force_full_layout && !req.use_fast_layout {
            return Ok(ViewGraph {
                mode: ViewMode::Hierarchy,
                root_module_id: root_mod.id,
                root_module_name: root_mod.name.clone(),
                nodes: Vec::new(),
                edges: Vec::new(),
                visible_cell_count: 0,
                visible_edge_count: 0,
                total_module_cells: root_mod.cells.len(),
                exceeds_auto_layout_limit: true,
                truncated: false,
                precomputed_layout: false,
                visible_cell_ids: Vec::new(),
            });
        }

        let mut edges = Vec::new();
        let mut edge_counter = 0usize;
        let mut visible_cell_count = 0usize;
        let mut visible_cell_ids = Vec::new();

        // Root module ports become standalone port nodes on the perimeter
        let mut nodes = Vec::with_capacity(root_mod.ports.len() + root_mod.cells.len());
        let mut root_port_nodes: AHashMap<u32, (String, String)> = AHashMap::new();
        let mut bit_logical_net: AHashMap<u32, String> = AHashMap::new();

        for port in &root_mod.ports {
            let node_id = format!("port:{}", port.id);
            let pin_id = format!("{node_id}:p");
            let side = match port.direction {
                PortDirection::Input => PortSide::East,
                PortDirection::Output => PortSide::West,
                PortDirection::Inout => PortSide::West,
            };
            let slice_info = root_mod.summarize_bit_slice(&port.bits);
            let logical_id = slice_info
                .as_ref()
                .map(|s| format!("m{}:n{}", root_mod.id, s.net_id))
                .unwrap_or_else(|| format!("m{}:port:{}", root_mod.id, port.id));

            for b in &port.bits {
                if let BitVal::Net(bit_id) = *b {
                    bit_logical_net
                        .entry(bit_id)
                        .or_insert_with(|| logical_id.clone());
                }
            }

            let is_global = slice_info.as_ref().is_some_and(|s| s.is_global);
            let stub_label = if is_global && !req.show_global_nets {
                Some(port.name.clone())
            } else {
                None
            };

            root_port_nodes.insert(port.id, (node_id.clone(), pin_id.clone()));
            nodes.push(ViewNode {
                id: node_id,
                label: if port.width > 1 {
                    format!("{} [{}:{}]", port.name, port.offset + port.width as i64 - 1, port.offset)
                } else {
                    port.name.clone()
                },
                instance_path: port.name.clone(),
                module_id: root_mod.id,
                cell_id: None,
                port_id: Some(port.id),
                submodule_id: None,
                cell_type: match port.direction {
                    PortDirection::Input => "input".to_string(),
                    PortDirection::Output => "output".to_string(),
                    PortDirection::Inout => "inout".to_string(),
                },
                display_type: match port.direction {
                    PortDirection::Input => "input".to_string(),
                    PortDirection::Output => "output".to_string(),
                    PortDirection::Inout => "inout".to_string(),
                },
                kind: ViewNodeKind::Port,
                symbol: SymbolKind::GenericBox,
                category: CellCategory::Generic,
                op_badge: None,
                is_expanded: false,
                hide_name: false,
                src: None,
                ports: vec![ViewPort {
                    id: pin_id,
                    name: port.name.clone(),
                    direction: port.direction,
                    side,
                    width: port.width,
                    constant_value: None,
                    stub_label,
                    logical_net_id: Some(logical_id),
                    net_id: slice_info.as_ref().map(|s| s.net_id),
                    is_global,
                }],
                children: Vec::new(),
                precomputed: None,
            });
        }

        // Build cells & recursively expanded submodules inside root_mod
        let mut child_nodes = self.build_scope_contents(
            root_mod,
            "",
            &root_port_nodes,
            &bit_logical_net,
            &expanded,
            &hidden,
            req.show_global_nets,
            &mut edges,
            &mut edge_counter,
            &mut visible_cell_count,
            Some(&mut visible_cell_ids),
        )?;
        nodes.append(&mut child_nodes);

        let visible_edge_count = edges.len();
        let mut graph = ViewGraph {
            mode: ViewMode::Hierarchy,
            root_module_id: root_mod.id,
            root_module_name: root_mod.name.clone(),
            nodes,
            edges,
            visible_cell_count,
            visible_edge_count,
            total_module_cells: root_mod.cells.len(),
            exceeds_auto_layout_limit: false,
            truncated: false,
            precomputed_layout: false,
            visible_cell_ids,
        };

        if req.use_fast_layout || (req.force_full_layout && visible_cell_count > limit) {
            compute_fast_layout(&mut graph);
            graph.precomputed_layout = true;
        }

        Ok(graph)
    }

    #[allow(clippy::too_many_arguments)]
    fn build_scope_contents(
        &self,
        m: &ModuleGraph,
        path_prefix: &str,
        boundary_ports: &AHashMap<u32, (String, String)>,
        inherited_logical_nets: &AHashMap<u32, String>,
        expanded: &AHashSet<&str>,
        hidden: &AHashSet<&str>,
        show_global_nets: bool,
        edges: &mut Vec<ViewEdge>,
        edge_counter: &mut usize,
        visible_cell_count: &mut usize,
        mut root_visible_cell_ids: Option<&mut Vec<u32>>,
    ) -> Result<Vec<ViewNode>> {
        let mut nodes = Vec::with_capacity(m.cells.len());
        let mut included_cells: AHashSet<u32> = AHashSet::new();
        // Maps (cell_id, pin_idx) -> (node_id, port_id_str)
        let mut cell_pin_ids: AHashMap<(u32, u16), (String, String)> = AHashMap::new();
        // Maps (cell_id, pin_idx) -> mutable index into `nodes` and `ports` for setting stub labels later
        let mut pin_node_index: AHashMap<(u32, u16), (usize, usize)> = AHashMap::new();

        for cell in &m.cells {
            let inst_path = if path_prefix.is_empty() {
                cell.name.clone()
            } else {
                format!("{path_prefix}/{}", cell.name)
            };

            if hidden.contains(inst_path.as_str()) {
                continue;
            }

            included_cells.insert(cell.id);
            if let Some(ref mut ids) = root_visible_cell_ids {
                ids.push(cell.id);
            }

            let node_id = format!("n:{inst_path}");
            let is_sub = cell.submodule.is_some();
            let is_expanded = is_sub && expanded.contains(inst_path.as_str());

            let mut view_ports = Vec::with_capacity(cell.pins.len());
            let mut child_boundary_ports: AHashMap<u32, (String, String)> = AHashMap::new();
            let mut child_logical_nets: AHashMap<u32, String> = AHashMap::new();

            for (p_idx, pin) in cell.pins.iter().enumerate() {
                // Hide standard-cell power/ground supply pins (VPWR/VGND/VPB/VNB) on schematic symbols
                // unless Global Nets routing is explicitly enabled (all pins remain in Property Inspector)
                if !show_global_nets && !is_sub && is_power_pin_name(&pin.name) {
                    continue;
                }
                let port_uid = format!("{node_id}:p:{p_idx}");
                let side = match pin.direction {
                    PortDirection::Input => PortSide::West,
                    PortDirection::Output => PortSide::East,
                    PortDirection::Inout => PortSide::South,
                };
                let slice_info = m.summarize_bit_slice(&pin.bits);
                let logical_net = resolve_pin_logical_net(
                    m,
                    &pin.bits,
                    inherited_logical_nets,
                    slice_info.as_ref().map(|s| s.net_id),
                );
                let is_global = slice_info.as_ref().is_some_and(|s| s.is_global);
                let stub_label = if pin.constant_value.is_none() && is_global && !show_global_nets {
                    slice_info.as_ref().map(|s| s.net_name.clone())
                } else {
                    None
                };

                cell_pin_ids.insert((cell.id, p_idx as u16), (node_id.clone(), port_uid.clone()));
                pin_node_index.insert((cell.id, p_idx as u16), (nodes.len(), view_ports.len()));

                // If expanding this submodule, map its matching port to this compound node's perimeter port
                if is_expanded {
                    if let Some(sub_id) = cell.submodule {
                        let sub_mod = self.module(sub_id)?;
                        if let Some(&sub_port_id) = sub_mod.port_by_name.get(&pin.name) {
                            child_boundary_ports
                                .insert(sub_port_id, (node_id.clone(), port_uid.clone()));
                            let sub_port = &sub_mod.ports[sub_port_id as usize];
                            // Propagate logical net identity bit-for-bit across hierarchy boundary
                            for (sub_b, parent_b) in sub_port.bits.iter().zip(pin.bits.iter()) {
                                if let (BitVal::Net(sb), BitVal::Net(pb)) = (*sub_b, *parent_b) {
                                    let log_id = inherited_logical_nets
                                        .get(&pb)
                                        .cloned()
                                        .or_else(|| {
                                            m.bit_to_net
                                                .get(&pb)
                                                .map(|bn| format!("m{}:n{}", m.id, bn.net_id))
                                        })
                                        .unwrap_or_else(|| format!("m{}:b{pb}", m.id));
                                    child_logical_nets.insert(sb, log_id);
                                }
                            }
                        }
                    }
                }

                view_ports.push(ViewPort {
                    id: port_uid,
                    name: pin.name.clone(),
                    direction: pin.direction,
                    side,
                    width: pin.width,
                    constant_value: pin.constant_value.clone(),
                    stub_label,
                    logical_net_id: logical_net,
                    net_id: slice_info.as_ref().map(|s| s.net_id),
                    is_global,
                });
            }

            let children = if is_expanded {
                let sub_id = cell.submodule.unwrap();
                let sub_mod = self.module(sub_id)?;
                self.build_scope_contents(
                    sub_mod,
                    &inst_path,
                    &child_boundary_ports,
                    &child_logical_nets,
                    expanded,
                    hidden,
                    show_global_nets,
                    edges,
                    edge_counter,
                    visible_cell_count,
                    None,
                )?
            } else {
                *visible_cell_count += 1;
                Vec::new()
            };

            let display_label = clean_instance_label(
                &cell.name,
                &cell.cell_type,
                cell.hide_name,
                cell.op_badge.as_deref(),
            );
            let display_type = if is_sub {
                cell.cell_type.clone()
            } else {
                clean_cell_type_name(&cell.cell_type)
            };

            nodes.push(ViewNode {
                id: node_id,
                label: display_label,
                instance_path: inst_path,
                module_id: m.id,
                cell_id: Some(cell.id),
                port_id: None,
                submodule_id: cell.submodule,
                cell_type: cell.cell_type.clone(),
                display_type,
                kind: if is_sub {
                    ViewNodeKind::Submodule
                } else {
                    ViewNodeKind::Cell
                },
                symbol: cell.symbol,
                category: cell.category,
                op_badge: cell.op_badge.clone(),
                is_expanded,
                hide_name: cell.hide_name,
                src: cell.src.clone(),
                ports: view_ports,
                children,
                precomputed: None,
            });
        }

        // Bundle edges between visible endpoints in this module scope
        emit_bundled_edges(
            m,
            boundary_ports,
            &included_cells,
            &cell_pin_ids,
            inherited_logical_nets,
            show_global_nets,
            edges,
            edge_counter,
        );

        let _ = pin_node_index;
        Ok(nodes)
    }

    fn estimate_visible_cells(
        &self,
        m: &ModuleGraph,
        path_prefix: &str,
        expanded: &AHashSet<&str>,
        hidden: &AHashSet<&str>,
    ) -> usize {
        let mut count = 0usize;
        for cell in &m.cells {
            let inst_path = if path_prefix.is_empty() {
                cell.name.clone()
            } else {
                format!("{path_prefix}/{}", cell.name)
            };
            if hidden.contains(inst_path.as_str()) {
                continue;
            }
            if let Some(sub_id) = cell.submodule {
                if expanded.contains(inst_path.as_str()) {
                    if let Ok(sub_mod) = self.module(sub_id) {
                        count += self.estimate_visible_cells(sub_mod, &inst_path, expanded, hidden);
                        continue;
                    }
                }
            }
            count += 1;
        }
        count
    }

    /// Builds an incremental Vivado-style cone-of-logic schematic view inside a module.
    pub fn build_cone_view(&self, req: &ConeViewRequest) -> Result<ViewGraph> {
        let m = self.module(req.module_id)?;
        let max_nodes = req.max_nodes.unwrap_or(DEFAULT_CONE_MAX_NODES);
        let hidden: AHashSet<u32> = req.hidden_cell_ids.iter().copied().collect();
        let bit_filter: Option<AHashSet<u32>> = req
            .bit_filter
            .as_ref()
            .map(|bits| bits.iter().copied().collect());

        let mut selected_cells: AHashSet<u32> = req
            .existing_cell_ids
            .iter()
            .copied()
            .filter(|id| (*id as usize) < m.cells.len() && !hidden.contains(id))
            .collect();
        let mut selected_ports: AHashSet<u32> = AHashSet::new();
        let mut queue: VecDeque<(u32, usize)> = VecDeque::new();
        let mut visited_cells: AHashSet<u32> = AHashSet::new();
        let mut truncated = false;

        // Shortest path mode between two cells
        if let Some((src_cell, dst_cell)) = req.shortest_path {
            if let Some(path) = find_shortest_path(m, src_cell, dst_cell, req.show_global_nets) {
                for cid in path {
                    if !hidden.contains(&cid) {
                        selected_cells.insert(cid);
                    }
                }
            }
        }

        // Seed cells
        for &cid in &req.seed_cell_ids {
            if (cid as usize) < m.cells.len() && !hidden.contains(&cid) {
                selected_cells.insert(cid);
                if visited_cells.insert(cid) {
                    queue.push_back((cid, 0));
                }
            }
        }

        // Seed from module ports
        for &pid in &req.seed_port_ids {
            if let Some(port) = m.ports.get(pid as usize) {
                selected_ports.insert(pid);
                for b in &port.bits {
                    if let BitVal::Net(bit_id) = *b {
                        if !req.show_global_nets && m.global_bits.contains(&bit_id) {
                            continue;
                        }
                        if matches!(req.direction, ConeDirection::FanOut | ConeDirection::Both | ConeDirection::None) {
                            if let Some(loads) = m.bit_loads.get(&bit_id) {
                                for ep in loads {
                                    if let PinEndpoint::CellPin { cell_id, .. } = *ep {
                                        if !hidden.contains(&cell_id) && selected_cells.len() < max_nodes {
                                            selected_cells.insert(cell_id);
                                            if req.depth > 1 && visited_cells.insert(cell_id) {
                                                queue.push_back((cell_id, 1));
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        if matches!(req.direction, ConeDirection::FanIn | ConeDirection::Both | ConeDirection::None) {
                            if let Some(drivers) = m.bit_drivers.get(&bit_id) {
                                for ep in drivers {
                                    if let PinEndpoint::CellPin { cell_id, .. } = *ep {
                                        if !hidden.contains(&cell_id) && selected_cells.len() < max_nodes {
                                            selected_cells.insert(cell_id);
                                            if req.depth > 1 && visited_cells.insert(cell_id) {
                                                queue.push_back((cell_id, 1));
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        // Seed from nets
        for &nid in &req.seed_net_ids {
            if let Some(net) = m.net_names.get(nid as usize) {
                for b in &net.bits {
                    if let BitVal::Net(bit_id) = *b {
                        if let Some(drivers) = m.bit_drivers.get(&bit_id) {
                            for ep in drivers {
                                match *ep {
                                    PinEndpoint::ModulePort(pid) => {
                                        selected_ports.insert(pid);
                                    }
                                    PinEndpoint::CellPin { cell_id, .. } => {
                                        if !hidden.contains(&cell_id) && selected_cells.len() < max_nodes {
                                            selected_cells.insert(cell_id);
                                            if visited_cells.insert(cell_id) {
                                                queue.push_back((cell_id, 0));
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        if let Some(loads) = m.bit_loads.get(&bit_id) {
                            for ep in loads {
                                match *ep {
                                    PinEndpoint::ModulePort(pid) => {
                                        selected_ports.insert(pid);
                                    }
                                    PinEndpoint::CellPin { cell_id, .. } => {
                                        if !hidden.contains(&cell_id) && selected_cells.len() < max_nodes {
                                            selected_cells.insert(cell_id);
                                            if visited_cells.insert(cell_id) {
                                                queue.push_back((cell_id, 0));
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        // BFS cone expansion
        if req.direction != ConeDirection::None && req.depth > 0 {
            let max_depth = if req.stop_at_sequential {
                req.depth.max(64)
            } else {
                req.depth
            };

            while let Some((cell_id, d)) = queue.pop_front() {
                if d >= max_depth {
                    continue;
                }
                let cell = &m.cells[cell_id as usize];
                // If we reached a sequential element after step 0, stop expanding past it when stop_at_sequential is set
                if d > 0 && req.stop_at_sequential && cell.symbol.is_sequential() {
                    continue;
                }

                // Fan-In: walk input pins -> bit_drivers
                if matches!(req.direction, ConeDirection::FanIn | ConeDirection::Both) {
                    for pin in &cell.pins {
                        if !matches!(pin.direction, PortDirection::Input | PortDirection::Inout) {
                            continue;
                        }
                        for b in &pin.bits {
                            let BitVal::Net(bit_id) = *b else { continue };
                            if !req.show_global_nets && m.global_bits.contains(&bit_id) {
                                continue;
                            }
                            if d == 0 {
                                if let Some(ref filter) = bit_filter {
                                    if !filter.contains(&bit_id) {
                                        continue;
                                    }
                                }
                            }
                            if let Some(drivers) = m.bit_drivers.get(&bit_id) {
                                for ep in drivers {
                                    match *ep {
                                        PinEndpoint::ModulePort(pid) => {
                                            selected_ports.insert(pid);
                                        }
                                        PinEndpoint::CellPin { cell_id: next_cid, .. } => {
                                            if next_cid == cell_id || hidden.contains(&next_cid) {
                                                continue;
                                            }
                                            if !selected_cells.contains(&next_cid) {
                                                if selected_cells.len() >= max_nodes {
                                                    truncated = true;
                                                    break;
                                                }
                                                selected_cells.insert(next_cid);
                                            }
                                            if visited_cells.insert(next_cid) {
                                                queue.push_back((next_cid, d + 1));
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                // Fan-Out: walk output pins -> bit_loads
                if matches!(req.direction, ConeDirection::FanOut | ConeDirection::Both) {
                    for pin in &cell.pins {
                        if !matches!(pin.direction, PortDirection::Output | PortDirection::Inout) {
                            continue;
                        }
                        for b in &pin.bits {
                            let BitVal::Net(bit_id) = *b else { continue };
                            if !req.show_global_nets && m.global_bits.contains(&bit_id) {
                                continue;
                            }
                            if d == 0 {
                                if let Some(ref filter) = bit_filter {
                                    if !filter.contains(&bit_id) {
                                        continue;
                                    }
                                }
                            }
                            if let Some(loads) = m.bit_loads.get(&bit_id) {
                                for ep in loads {
                                    match *ep {
                                        PinEndpoint::ModulePort(pid) => {
                                            selected_ports.insert(pid);
                                        }
                                        PinEndpoint::CellPin { cell_id: next_cid, .. } => {
                                            if next_cid == cell_id || hidden.contains(&next_cid) {
                                                continue;
                                            }
                                            if !selected_cells.contains(&next_cid) {
                                                if selected_cells.len() >= max_nodes {
                                                    truncated = true;
                                                    break;
                                                }
                                                selected_cells.insert(next_cid);
                                            }
                                            if visited_cells.insert(next_cid) {
                                                queue.push_back((next_cid, d + 1));
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        // Also include any module ports directly connected to selected cells (non-global unless enabled)
        for &cid in &selected_cells {
            let cell = &m.cells[cid as usize];
            for pin in &cell.pins {
                for b in &pin.bits {
                    let BitVal::Net(bit_id) = *b else { continue };
                    if !req.show_global_nets && m.global_bits.contains(&bit_id) {
                        continue;
                    }
                    if let Some(drivers) = m.bit_drivers.get(&bit_id) {
                        for ep in drivers {
                            if let PinEndpoint::ModulePort(pid) = *ep {
                                selected_ports.insert(pid);
                            }
                        }
                    }
                    if let Some(loads) = m.bit_loads.get(&bit_id) {
                        for ep in loads {
                            if let PinEndpoint::ModulePort(pid) = *ep {
                                selected_ports.insert(pid);
                            }
                        }
                    }
                }
            }
        }

        // Emit ViewNodes for selected ports and cells
        let mut nodes = Vec::with_capacity(selected_ports.len() + selected_cells.len());
        let mut boundary_ports: AHashMap<u32, (String, String)> = AHashMap::new();
        let mut cell_pin_ids: AHashMap<(u32, u16), (String, String)> = AHashMap::new();
        let empty_inherited: AHashMap<u32, String> = AHashMap::new();

        let mut sorted_ports: Vec<u32> = selected_ports.into_iter().collect();
        sorted_ports.sort_unstable();
        for pid in sorted_ports {
            let port = &m.ports[pid as usize];
            let node_id = format!("port:{}", port.id);
            let pin_id = format!("{node_id}:p");
            let side = match port.direction {
                PortDirection::Input => PortSide::East,
                PortDirection::Output | PortDirection::Inout => PortSide::West,
            };
            let slice_info = m.summarize_bit_slice(&port.bits);
            let logical_id = slice_info
                .as_ref()
                .map(|s| format!("m{}:n{}", m.id, s.net_id))
                .unwrap_or_else(|| format!("m{}:port:{}", m.id, port.id));
            let is_global = slice_info.as_ref().is_some_and(|s| s.is_global);
            boundary_ports.insert(port.id, (node_id.clone(), pin_id.clone()));

            nodes.push(ViewNode {
                id: node_id,
                label: if port.width > 1 {
                    format!(
                        "{} [{}:{}]",
                        port.name,
                        port.offset + port.width as i64 - 1,
                        port.offset
                    )
                } else {
                    port.name.clone()
                },
                instance_path: port.name.clone(),
                module_id: m.id,
                cell_id: None,
                port_id: Some(port.id),
                submodule_id: None,
                cell_type: match port.direction {
                    PortDirection::Input => "input".to_string(),
                    PortDirection::Output => "output".to_string(),
                    PortDirection::Inout => "inout".to_string(),
                },
                display_type: match port.direction {
                    PortDirection::Input => "input".to_string(),
                    PortDirection::Output => "output".to_string(),
                    PortDirection::Inout => "inout".to_string(),
                },
                kind: ViewNodeKind::Port,
                symbol: SymbolKind::GenericBox,
                category: CellCategory::Generic,
                op_badge: None,
                is_expanded: false,
                hide_name: false,
                src: None,
                ports: vec![ViewPort {
                    id: pin_id,
                    name: port.name.clone(),
                    direction: port.direction,
                    side,
                    width: port.width,
                    constant_value: None,
                    stub_label: None,
                    logical_net_id: Some(logical_id),
                    net_id: slice_info.as_ref().map(|s| s.net_id),
                    is_global,
                }],
                children: Vec::new(),
                precomputed: None,
            });
        }

        let mut sorted_cells: Vec<u32> = selected_cells.iter().copied().collect();
        sorted_cells.sort_unstable();
        for &cid in &sorted_cells {
            let cell = &m.cells[cid as usize];
            let node_id = format!("n:{}", cell.name);
            let is_sub = cell.submodule.is_some();
            let mut view_ports = Vec::with_capacity(cell.pins.len());

            for (p_idx, pin) in cell.pins.iter().enumerate() {
                if !req.show_global_nets && !is_sub && is_power_pin_name(&pin.name) {
                    continue;
                }
                let port_uid = format!("{node_id}:p:{p_idx}");
                let side = match pin.direction {
                    PortDirection::Input => PortSide::West,
                    PortDirection::Output => PortSide::East,
                    PortDirection::Inout => PortSide::South,
                };
                let slice_info = m.summarize_bit_slice(&pin.bits);
                let logical_net = resolve_pin_logical_net(
                    m,
                    &pin.bits,
                    &empty_inherited,
                    slice_info.as_ref().map(|s| s.net_id),
                );
                let is_global = slice_info.as_ref().is_some_and(|s| s.is_global);
                let stub_label = if pin.constant_value.is_none() && is_global && !req.show_global_nets {
                    slice_info.as_ref().map(|s| s.net_name.clone())
                } else {
                    None
                };

                cell_pin_ids.insert((cell.id, p_idx as u16), (node_id.clone(), port_uid.clone()));
                view_ports.push(ViewPort {
                    id: port_uid,
                    name: pin.name.clone(),
                    direction: pin.direction,
                    side,
                    width: pin.width,
                    constant_value: pin.constant_value.clone(),
                    stub_label,
                    logical_net_id: logical_net,
                    net_id: slice_info.as_ref().map(|s| s.net_id),
                    is_global,
                });
            }

            let display_label = clean_instance_label(
                &cell.name,
                &cell.cell_type,
                cell.hide_name,
                cell.op_badge.as_deref(),
            );
            let display_type = if is_sub {
                cell.cell_type.clone()
            } else {
                clean_cell_type_name(&cell.cell_type)
            };

            nodes.push(ViewNode {
                id: node_id,
                label: display_label,
                instance_path: cell.name.clone(),
                module_id: m.id,
                cell_id: Some(cell.id),
                port_id: None,
                submodule_id: cell.submodule,
                cell_type: cell.cell_type.clone(),
                display_type,
                kind: if is_sub {
                    ViewNodeKind::Submodule
                } else {
                    ViewNodeKind::Cell
                },
                symbol: cell.symbol,
                category: cell.category,
                op_badge: cell.op_badge.clone(),
                is_expanded: false,
                hide_name: cell.hide_name,
                src: cell.src.clone(),
                ports: view_ports,
                children: Vec::new(),
                precomputed: None,
            });
        }

        let mut edges = Vec::new();
        let mut edge_counter = 0usize;
        emit_bundled_edges(
            m,
            &boundary_ports,
            &selected_cells,
            &cell_pin_ids,
            &empty_inherited,
            req.show_global_nets,
            &mut edges,
            &mut edge_counter,
        );

        let visible_edge_count = edges.len();
        Ok(ViewGraph {
            mode: ViewMode::Cone,
            root_module_id: m.id,
            root_module_name: m.name.clone(),
            nodes,
            edges,
            visible_cell_count: sorted_cells.len(),
            visible_edge_count,
            total_module_cells: m.cells.len(),
            exceeds_auto_layout_limit: false,
            truncated,
            precomputed_layout: false,
            visible_cell_ids: sorted_cells,
        })
    }
}

#[allow(clippy::too_many_arguments)]
fn emit_bundled_edges(
    m: &ModuleGraph,
    boundary_ports: &AHashMap<u32, (String, String)>,
    included_cells: &AHashSet<u32>,
    cell_pin_ids: &AHashMap<(u32, u16), (String, String)>,
    inherited_logical_nets: &AHashMap<u32, String>,
    show_global_nets: bool,
    edges: &mut Vec<ViewEdge>,
    edge_counter: &mut usize,
) {
    // Group all bit connections by (driver_endpoint, load_endpoint) -> Vec<bit_id>
    let mut bundles: AHashMap<(PinEndpoint, PinEndpoint), Vec<u32>> = AHashMap::new();

    // Collect relevant bits from included cells and boundary ports
    let mut relevant_bits: AHashSet<u32> = AHashSet::new();
    for &pid in boundary_ports.keys() {
        for b in &m.ports[pid as usize].bits {
            if let BitVal::Net(bit_id) = *b {
                relevant_bits.insert(bit_id);
            }
        }
    }
    for &cid in included_cells {
        for pin in &m.cells[cid as usize].pins {
            for b in &pin.bits {
                if let BitVal::Net(bit_id) = *b {
                    relevant_bits.insert(bit_id);
                }
            }
        }
    }

    let endpoint_visible = |ep: PinEndpoint| -> bool {
        match ep {
            PinEndpoint::ModulePort(pid) => boundary_ports.contains_key(&pid),
            PinEndpoint::CellPin { cell_id, .. } => included_cells.contains(&cell_id),
        }
    };

    for bit_id in relevant_bits {
        if !show_global_nets && m.global_bits.contains(&bit_id) {
            continue;
        }
        let Some(drivers) = m.bit_drivers.get(&bit_id) else {
            continue;
        };
        let Some(loads) = m.bit_loads.get(&bit_id) else {
            continue;
        };

        for &drv in drivers {
            if !endpoint_visible(drv) {
                continue;
            }
            for &ld in loads {
                if drv == ld || !endpoint_visible(ld) {
                    continue;
                }
                // Avoid duplicate opposite-direction inout edges
                if let (
                    PinEndpoint::CellPin { cell_id: c1, .. },
                    PinEndpoint::CellPin { cell_id: c2, .. },
                ) = (drv, ld)
                {
                    if c1 == c2 {
                        continue;
                    }
                }
                bundles.entry((drv, ld)).or_default().push(bit_id);
            }
        }
    }

    // Sort deterministically by (drv, ld) so layout stays stable across refreshes
    let mut sorted_bundles: Vec<((PinEndpoint, PinEndpoint), Vec<u32>)> =
        bundles.into_iter().collect();
    sorted_bundles.sort_by_key(|((d, l), _)| (endpoint_sort_key(*d), endpoint_sort_key(*l)));

    for ((drv, ld), mut bits) in sorted_bundles {
        bits.sort_unstable();
        bits.dedup();
        let Some((src_node, src_port)) = resolve_endpoint_uid(drv, boundary_ports, cell_pin_ids)
        else {
            continue;
        };
        let Some((dst_node, dst_port)) = resolve_endpoint_uid(ld, boundary_ports, cell_pin_ids)
        else {
            continue;
        };

        let bit_vals: Vec<BitVal> = bits.iter().copied().map(BitVal::Net).collect();
        let slice_info = m.summarize_bit_slice(&bit_vals);
        let width = bits.len();
        let is_global = bits.iter().all(|b| m.global_bits.contains(b));

        let net_name = slice_info
            .as_ref()
            .map(|s| s.net_name.clone())
            .unwrap_or_else(|| format!("net_{}", bits[0]));
        let label = match slice_info.as_ref().and_then(|s| s.range_label.as_ref()) {
            Some(range) => format!("{net_name}{range}"),
            None if width > 1 => format!("{net_name}[{}:0]", width - 1),
            None => net_name.clone(),
        };

        let logical_net_id = bits
            .iter()
            .find_map(|b| inherited_logical_nets.get(b).cloned())
            .or_else(|| {
                slice_info
                    .as_ref()
                    .map(|s| format!("m{}:n{}", m.id, s.net_id))
            })
            .unwrap_or_else(|| format!("m{}:b{}", m.id, bits[0]));

        *edge_counter += 1;
        edges.push(ViewEdge {
            id: format!("e:{}", *edge_counter),
            source_node: src_node,
            source_port: src_port,
            target_node: dst_node,
            target_port: dst_port,
            width,
            label,
            net_name,
            module_id: m.id,
            net_id: slice_info.as_ref().map(|s| s.net_id),
            logical_net_id,
            is_global,
            sections: None,
        });
    }
}

fn resolve_pin_logical_net(
    m: &ModuleGraph,
    bits: &[BitVal],
    inherited: &AHashMap<u32, String>,
    primary_net_id: Option<u32>,
) -> Option<String> {
    for b in bits {
        if let BitVal::Net(bit_id) = *b {
            if let Some(id) = inherited.get(&bit_id) {
                return Some(id.clone());
            }
        }
    }
    primary_net_id.map(|nid| format!("m{}:n{nid}", m.id))
}

fn resolve_endpoint_uid(
    ep: PinEndpoint,
    boundary_ports: &AHashMap<u32, (String, String)>,
    cell_pin_ids: &AHashMap<(u32, u16), (String, String)>,
) -> Option<(String, String)> {
    match ep {
        PinEndpoint::ModulePort(pid) => boundary_ports.get(&pid).cloned(),
        PinEndpoint::CellPin { cell_id, pin_idx } => cell_pin_ids.get(&(cell_id, pin_idx)).cloned(),
    }
}

fn endpoint_sort_key(ep: PinEndpoint) -> (u8, u32, u16) {
    match ep {
        PinEndpoint::ModulePort(pid) => (0, pid, 0),
        PinEndpoint::CellPin { cell_id, pin_idx } => (1, cell_id, pin_idx),
    }
}

fn find_shortest_path(
    m: &ModuleGraph,
    src_cell: u32,
    dst_cell: u32,
    include_global: bool,
) -> Option<Vec<u32>> {
    if src_cell == dst_cell {
        return Some(vec![src_cell]);
    }
    let mut queue = VecDeque::new();
    let mut prev: AHashMap<u32, u32> = AHashMap::new();
    queue.push_back(src_cell);
    prev.insert(src_cell, src_cell);

    while let Some(curr) = queue.pop_front() {
        let cell = m.cells.get(curr as usize)?;
        for pin in &cell.pins {
            if !matches!(pin.direction, PortDirection::Output | PortDirection::Inout) {
                continue;
            }
            for b in &pin.bits {
                let BitVal::Net(bit_id) = *b else { continue };
                if !include_global && m.global_bits.contains(&bit_id) {
                    continue;
                }
                if let Some(loads) = m.bit_loads.get(&bit_id) {
                    for ep in loads {
                        if let PinEndpoint::CellPin { cell_id: next, .. } = *ep {
                            if !prev.contains_key(&next) {
                                prev.insert(next, curr);
                                if next == dst_cell {
                                    let mut path = vec![dst_cell];
                                    let mut cur = dst_cell;
                                    while cur != src_cell {
                                        cur = prev[&cur];
                                        path.push(cur);
                                    }
                                    path.reverse();
                                    return Some(path);
                                }
                                queue.push_back(next);
                            }
                        }
                    }
                }
            }
        }
    }
    None
}
