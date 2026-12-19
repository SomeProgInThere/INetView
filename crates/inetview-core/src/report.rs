use crate::netlist::{Design, ModuleGraph, PinEndpoint};
use crate::symbols::{clean_cell_type_name, CellCategory};
use crate::yosys::{BitVal, PortDirection};
use crate::Result;
use ahash::{AHashMap, AHashSet};
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;

const MAX_HIGH_FANOUT_NETS: usize = 15;
const MAX_DIAGNOSTIC_ITEMS: usize = 30;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FamilyCount {
    pub category: CellCategory,
    pub label: String,
    pub count: usize,
    pub percent: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CellTypeStat {
    pub cell_type: String,
    pub display_type: String,
    pub category: CellCategory,
    pub count: usize,
    pub percent: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReportPortItem {
    pub id: u32,
    pub name: String,
    pub direction: PortDirection,
    pub width: usize,
    pub signed: bool,
    pub fanout: usize,
    pub is_global: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TopIoSummary {
    pub input_ports: usize,
    pub output_ports: usize,
    pub inout_ports: usize,
    pub input_bits: usize,
    pub output_bits: usize,
    pub inout_bits: usize,
    pub ports: Vec<ReportPortItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModuleReportRow {
    pub id: u32,
    pub name: String,
    pub is_top: bool,
    pub instance_count: usize,
    pub port_count: usize,
    pub submodule_count: usize,
    pub local_leaf_cells: usize,
    pub elaborated_leaf_cells: usize,
    pub net_count: usize,
    pub src: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HighFanoutNetItem {
    pub module_id: u32,
    pub net_id: u32,
    pub name: String,
    pub width: usize,
    pub fanout: usize,
    pub is_global: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiagnosticNetItem {
    pub module_id: u32,
    pub net_id: u32,
    pub name: String,
    pub width: usize,
    pub drivers: usize,
    pub loads: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DesignDiagnostics {
    pub undriven_total: usize,
    pub floating_total: usize,
    pub multi_driver_total: usize,
    pub undriven_nets: Vec<DiagnosticNetItem>,
    pub floating_nets: Vec<DiagnosticNetItem>,
    pub multi_driver_nets: Vec<DiagnosticNetItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DesignReport {
    pub file_name: Option<String>,
    pub creator: String,
    pub parse_time_ms: f64,
    pub top_module_id: u32,
    pub top_module_name: String,
    pub top_module_src: Option<String>,
    pub unique_module_count: usize,
    pub max_hierarchy_depth: usize,
    pub elaborated_leaf_cells: usize,
    pub elaborated_submodule_instances: usize,
    pub sequential_cells: usize,
    pub combinational_cells: usize,
    pub total_definition_cells: usize,
    pub total_definition_nets: usize,
    pub top_comb_depth: usize,
    pub family_breakdown: Vec<FamilyCount>,
    pub cell_utilization: Vec<CellTypeStat>,
    pub top_io: TopIoSummary,
    pub modules: Vec<ModuleReportRow>,
    pub high_fanout_nets: Vec<HighFanoutNetItem>,
    pub diagnostics: DesignDiagnostics,
}

#[derive(Debug, Clone)]
struct ModuleElabCache {
    elaborated_leaf_cells: usize,
    elaborated_submodules: usize,
    max_depth: usize,
}

impl Design {
    /// Builds a comprehensive, O(V + E) netlist utilization, hierarchy, I/O, logic-depth,
    /// high-fanout, and structural lint report rooted at `module_id` (or the default top module).
    pub fn build_design_report(&self, module_id: Option<u32>) -> Result<DesignReport> {
        let top_id = module_id.unwrap_or_else(|| self.default_top_module());
        let top_mod = self.module(top_id)?;

        // 1. Memoized cycle-safe recursive hierarchy elaboration
        let mut elab_cache: AHashMap<u32, ModuleElabCache> = AHashMap::new();
        let mut visiting: AHashSet<u32> = AHashSet::new();
        let top_elab = self.compute_module_elab(top_id, &mut elab_cache, &mut visiting);

        // Compute instance count per module starting from top_id (top has count 1)
        let mut instance_counts: Vec<usize> = vec![0; self.modules.len()];
        let mut active_stack: Vec<u32> = vec![top_id];
        instance_counts[top_id as usize] = 1;
        self.accumulate_instance_counts(top_id, 1, &mut instance_counts, &mut active_stack);

        // Aggregate elaborated cell types & logic families weighted by module instantiation count
        let mut family_counts: AHashMap<CellCategory, usize> = AHashMap::new();
        let mut cell_type_counts: AHashMap<(String, CellCategory), usize> = AHashMap::new();
        let mut sequential_cells = 0usize;
        let mut combinational_cells = 0usize;
        let mut total_definition_cells = 0usize;
        let mut total_definition_nets = 0usize;

        for m in &self.modules {
            total_definition_cells += m.cells.len();
            total_definition_nets += m.net_names.len();
            let mult = instance_counts[m.id as usize];
            if mult == 0 {
                continue;
            }
            for cell in &m.cells {
                if cell.submodule.is_some() {
                    continue;
                }
                *family_counts.entry(cell.category).or_insert(0) += mult;
                *cell_type_counts
                    .entry((cell.cell_type.clone(), cell.category))
                    .or_insert(0) += mult;
                if cell.symbol.is_sequential() {
                    sequential_cells += mult;
                } else {
                    combinational_cells += mult;
                }
            }
        }

        let leaf_total = top_elab.elaborated_leaf_cells;
        let pct = |c: usize| -> f64 {
            if leaf_total == 0 {
                0.0
            } else {
                (c as f64 * 100.0) / (leaf_total as f64)
            }
        };

        let mut family_breakdown: Vec<FamilyCount> = family_counts
            .into_iter()
            .map(|(category, count)| FamilyCount {
                category,
                label: family_label(category).to_string(),
                count,
                percent: pct(count),
            })
            .collect();
        family_breakdown.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.label.cmp(&b.label)));

        let mut cell_utilization: Vec<CellTypeStat> = cell_type_counts
            .into_iter()
            .map(|((cell_type, category), count)| CellTypeStat {
                display_type: clean_cell_type_name(&cell_type),
                cell_type,
                category,
                count,
                percent: pct(count),
            })
            .collect();
        cell_utilization.sort_by(|a, b| {
            b.count
                .cmp(&a.count)
                .then_with(|| a.cell_type.cmp(&b.cell_type))
        });

        // 2. Module hierarchy rows
        let mut modules: Vec<ModuleReportRow> = self
            .modules
            .iter()
            .map(|m| {
                let mut local_visiting = AHashSet::new();
                let elab = self.compute_module_elab(m.id, &mut elab_cache, &mut local_visiting);
                let submodule_count = m.cells.iter().filter(|c| c.submodule.is_some()).count();
                let local_leaf_cells = m.cells.len() - submodule_count;
                ModuleReportRow {
                    id: m.id,
                    name: m.name.clone(),
                    is_top: m.id == top_id,
                    instance_count: instance_counts[m.id as usize],
                    port_count: m.ports.len(),
                    submodule_count,
                    local_leaf_cells,
                    elaborated_leaf_cells: elab.elaborated_leaf_cells,
                    net_count: m.net_names.len(),
                    src: m.src.clone(),
                }
            })
            .collect();
        modules.sort_by(|a, b| {
            b.is_top
                .cmp(&a.is_top)
                .then_with(|| b.elaborated_leaf_cells.cmp(&a.elaborated_leaf_cells))
                .then_with(|| a.name.cmp(&b.name))
        });

        // 3. Top module I/O summary
        let top_io = build_top_io_summary(top_mod);

        // 4. Estimated combinational logic depth in top module (DAG longest path between seq/IO)
        let top_comb_depth = estimate_comb_depth(top_mod);

        // 5. High-fanout nets in top module
        let mut high_fanout_nets: Vec<HighFanoutNetItem> = top_mod
            .net_names
            .iter()
            .filter(|n| n.fanout > 0)
            .map(|n| HighFanoutNetItem {
                module_id: top_mod.id,
                net_id: n.id,
                name: n.name.clone(),
                width: n.width,
                fanout: n.fanout,
                is_global: n.is_global,
            })
            .collect();
        high_fanout_nets.sort_by(|a, b| b.fanout.cmp(&a.fanout).then_with(|| a.name.cmp(&b.name)));
        high_fanout_nets.truncate(MAX_HIGH_FANOUT_NETS);

        // 6. Structural lint diagnostics on top module
        let diagnostics = compute_diagnostics(top_mod);

        Ok(DesignReport {
            file_name: self.file_name.clone(),
            creator: self.creator.clone(),
            parse_time_ms: self.parse_time_ms,
            top_module_id: top_mod.id,
            top_module_name: top_mod.name.clone(),
            top_module_src: top_mod.src.clone(),
            unique_module_count: self.modules.len(),
            max_hierarchy_depth: top_elab.max_depth,
            elaborated_leaf_cells: top_elab.elaborated_leaf_cells,
            elaborated_submodule_instances: top_elab.elaborated_submodules,
            sequential_cells,
            combinational_cells,
            total_definition_cells,
            total_definition_nets,
            top_comb_depth,
            family_breakdown,
            cell_utilization,
            top_io,
            modules,
            high_fanout_nets,
            diagnostics,
        })
    }

    fn compute_module_elab(
        &self,
        module_id: u32,
        cache: &mut AHashMap<u32, ModuleElabCache>,
        visiting: &mut AHashSet<u32>,
    ) -> ModuleElabCache {
        if let Some(entry) = cache.get(&module_id) {
            return entry.clone();
        }
        if !visiting.insert(module_id) {
            return ModuleElabCache {
                elaborated_leaf_cells: 0,
                elaborated_submodules: 0,
                max_depth: 0,
            };
        }

        let Some(m) = self.modules.get(module_id as usize) else {
            visiting.remove(&module_id);
            return ModuleElabCache {
                elaborated_leaf_cells: 0,
                elaborated_submodules: 0,
                max_depth: 0,
            };
        };

        let mut leaf_cells = 0usize;
        let mut submodules = 0usize;
        let mut max_depth = 0usize;

        for cell in &m.cells {
            if let Some(sub_id) = cell.submodule {
                submodules += 1;
                let sub = self.compute_module_elab(sub_id, cache, visiting);
                leaf_cells += sub.elaborated_leaf_cells;
                submodules += sub.elaborated_submodules;
                max_depth = max_depth.max(sub.max_depth + 1);
            } else {
                leaf_cells += 1;
            }
        }

        visiting.remove(&module_id);
        let entry = ModuleElabCache {
            elaborated_leaf_cells: leaf_cells,
            elaborated_submodules: submodules,
            max_depth,
        };
        cache.insert(module_id, entry.clone());
        entry
    }

    fn accumulate_instance_counts(
        &self,
        module_id: u32,
        parent_mult: usize,
        counts: &mut [usize],
        active_stack: &mut Vec<u32>,
    ) {
        let Some(m) = self.modules.get(module_id as usize) else {
            return;
        };
        let mut child_mults: AHashMap<u32, usize> = AHashMap::new();
        for cell in &m.cells {
            if let Some(sub_id) = cell.submodule {
                if !active_stack.contains(&sub_id) {
                    *child_mults.entry(sub_id).or_insert(0) += parent_mult;
                }
            }
        }
        for (sub_id, add_count) in child_mults {
            counts[sub_id as usize] += add_count;
            active_stack.push(sub_id);
            self.accumulate_instance_counts(sub_id, add_count, counts, active_stack);
            active_stack.pop();
        }
    }
}

fn family_label(category: CellCategory) -> &'static str {
    match category {
        CellCategory::Module => "Submodule",
        CellCategory::Logic => "Combinational Logic",
        CellCategory::Sequential => "Sequential (FF/Latch)",
        CellCategory::Mux => "Multiplexers",
        CellCategory::Datapath => "Datapath / ALU",
        CellCategory::Memory => "Memory / SRAM",
        CellCategory::FpgaLut => "FPGA LUT",
        CellCategory::Generic => "Generic / Tie",
    }
}

fn build_top_io_summary(m: &ModuleGraph) -> TopIoSummary {
    let mut input_ports = 0usize;
    let mut output_ports = 0usize;
    let mut inout_ports = 0usize;
    let mut input_bits = 0usize;
    let mut output_bits = 0usize;
    let mut inout_bits = 0usize;

    let mut ports = Vec::with_capacity(m.ports.len());
    for p in &m.ports {
        match p.direction {
            PortDirection::Input => {
                input_ports += 1;
                input_bits += p.width;
            }
            PortDirection::Output => {
                output_ports += 1;
                output_bits += p.width;
            }
            PortDirection::Inout => {
                inout_ports += 1;
                inout_bits += p.width;
            }
        }

        let mut max_fanout = 0usize;
        let mut is_global = false;
        for b in &p.bits {
            if let BitVal::Net(bit_id) = *b {
                let fo = m.bit_loads.get(&bit_id).map_or(0, |v| v.len());
                if fo > max_fanout {
                    max_fanout = fo;
                }
                if m.global_bits.contains(&bit_id) {
                    is_global = true;
                }
            }
        }

        ports.push(ReportPortItem {
            id: p.id,
            name: p.name.clone(),
            direction: p.direction,
            width: p.width,
            signed: p.signed,
            fanout: max_fanout,
            is_global,
        });
    }

    TopIoSummary {
        input_ports,
        output_ports,
        inout_ports,
        input_bits,
        output_bits,
        inout_bits,
        ports,
    }
}

fn estimate_comb_depth(m: &ModuleGraph) -> usize {
    let mut comb_cells: Vec<u32> = Vec::new();
    let mut cell_to_idx: AHashMap<u32, usize> = AHashMap::new();

    for c in &m.cells {
        if c.submodule.is_none() && !c.symbol.is_sequential() {
            cell_to_idx.insert(c.id, comb_cells.len());
            comb_cells.push(c.id);
        }
    }

    let n = comb_cells.len();
    if n == 0 {
        return 0;
    }

    let mut adj: Vec<Vec<usize>> = vec![Vec::new(); n];
    let mut in_deg: Vec<usize> = vec![0; n];

    for (u, &cid) in comb_cells.iter().enumerate() {
        let cell = &m.cells[cid as usize];
        let mut seen_targets: AHashSet<usize> = AHashSet::new();
        for pin in &cell.pins {
            if pin.direction != PortDirection::Output {
                continue;
            }
            for b in &pin.bits {
                let BitVal::Net(bit_id) = *b else { continue };
                if m.global_bits.contains(&bit_id) {
                    continue;
                }
                if let Some(loads) = m.bit_loads.get(&bit_id) {
                    for ep in loads {
                        if let PinEndpoint::CellPin { cell_id: dst, .. } = *ep {
                            if let Some(&v) = cell_to_idx.get(&dst) {
                                if v != u && seen_targets.insert(v) {
                                    adj[u].push(v);
                                    in_deg[v] += 1;
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    let mut depth: Vec<usize> = vec![1; n];
    let mut queue: VecDeque<usize> = VecDeque::new();
    for i in 0..n {
        if in_deg[i] == 0 {
            queue.push_back(i);
        }
    }

    let mut max_depth = 0usize;
    while let Some(u) = queue.pop_front() {
        let du = depth[u];
        if du > max_depth {
            max_depth = du;
        }
        for &v in &adj[u] {
            if du + 1 > depth[v] {
                depth[v] = du + 1;
            }
            in_deg[v] = in_deg[v].saturating_sub(1);
            if in_deg[v] == 0 {
                queue.push_back(v);
            }
        }
    }

    max_depth
}

fn compute_diagnostics(m: &ModuleGraph) -> DesignDiagnostics {
    let mut undriven_total = 0usize;
    let mut floating_total = 0usize;
    let mut multi_driver_total = 0usize;
    let mut undriven_nets = Vec::new();
    let mut floating_nets = Vec::new();
    let mut multi_driver_nets = Vec::new();

    let is_non_inout_driver = |ep: PinEndpoint| -> bool {
        match ep {
            PinEndpoint::ModulePort(pid) => m.ports[pid as usize].direction == PortDirection::Input,
            PinEndpoint::CellPin { cell_id, pin_idx } => {
                m.cells[cell_id as usize].pins[pin_idx as usize].direction == PortDirection::Output
            }
        }
    };

    for net in &m.net_names {
        if net.is_global {
            continue;
        }

        let mut has_real_bit = false;
        let mut has_undriven_bit = false;
        let mut has_loaded_bit = false;
        let mut has_driven_bit = false;
        let mut max_drivers = 0usize;
        let mut max_loads = 0usize;
        let mut max_non_inout_drivers = 0usize;

        for b in &net.bits {
            let BitVal::Net(bit_id) = *b else { continue };
            if m.global_bits.contains(&bit_id) {
                continue;
            }
            has_real_bit = true;

            let drvs = m.bit_drivers.get(&bit_id);
            let lds = m.bit_loads.get(&bit_id);
            let drv_cnt = drvs.map_or(0, |v| v.len());
            let ld_cnt = lds.map_or(0, |v| v.len());
            let non_inout_drv_cnt = drvs.map_or(0, |v| {
                v.iter().filter(|&&ep| is_non_inout_driver(ep)).count()
            });

            if drv_cnt > 0 {
                has_driven_bit = true;
            } else if ld_cnt > 0 {
                has_undriven_bit = true;
            }
            if ld_cnt > 0 {
                has_loaded_bit = true;
            }
            if drv_cnt > max_drivers {
                max_drivers = drv_cnt;
            }
            if ld_cnt > max_loads {
                max_loads = ld_cnt;
            }
            if non_inout_drv_cnt > max_non_inout_drivers {
                max_non_inout_drivers = non_inout_drv_cnt;
            }
        }

        if !has_real_bit {
            continue;
        }

        if has_undriven_bit && max_loads > 0 {
            undriven_total += 1;
            if undriven_nets.len() < MAX_DIAGNOSTIC_ITEMS {
                undriven_nets.push(DiagnosticNetItem {
                    module_id: m.id,
                    net_id: net.id,
                    name: net.name.clone(),
                    width: net.width,
                    drivers: max_drivers,
                    loads: max_loads,
                });
            }
        }

        if has_driven_bit && !has_loaded_bit {
            floating_total += 1;
            if floating_nets.len() < MAX_DIAGNOSTIC_ITEMS {
                floating_nets.push(DiagnosticNetItem {
                    module_id: m.id,
                    net_id: net.id,
                    name: net.name.clone(),
                    width: net.width,
                    drivers: max_drivers,
                    loads: 0,
                });
            }
        }

        if max_non_inout_drivers > 1 {
            multi_driver_total += 1;
            if multi_driver_nets.len() < MAX_DIAGNOSTIC_ITEMS {
                multi_driver_nets.push(DiagnosticNetItem {
                    module_id: m.id,
                    net_id: net.id,
                    name: net.name.clone(),
                    width: net.width,
                    drivers: max_non_inout_drivers,
                    loads: max_loads,
                });
            }
        }
    }

    DesignDiagnostics {
        undriven_total,
        floating_total,
        multi_driver_total,
        undriven_nets,
        floating_nets,
        multi_driver_nets,
    }
}
