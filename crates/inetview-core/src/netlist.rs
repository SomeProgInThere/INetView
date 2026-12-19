use crate::symbols::{classify_cell, infer_port_direction, CellCategory, SymbolKind};
use crate::yosys::{format_const_bits, BitVal, DecodedAttr, PortDirection, YosysJson};
use crate::{InetviewError, Result};
use ahash::{AHashMap, AHashSet};
use serde::{Deserialize, Serialize};
use smallvec::SmallVec;
use std::collections::BTreeMap;
use std::fs::File;
use std::io::BufReader;
use std::path::Path;
use std::time::Instant;

pub const DEFAULT_GLOBAL_FANOUT_THRESHOLD: usize = 24;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum PinEndpoint {
    ModulePort(u32),
    CellPin { cell_id: u32, pin_idx: u16 },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PortDef {
    pub id: u32,
    pub name: String,
    pub direction: PortDirection,
    pub bits: Vec<BitVal>,
    pub offset: i64,
    pub upto: bool,
    pub signed: bool,
    pub width: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CellPin {
    pub name: String,
    pub direction: PortDirection,
    pub bits: Vec<BitVal>,
    pub width: usize,
    /// Present if every bit on this pin is a constant literal (`"0"`, `"1"`, `"x"`, `"z"`).
    pub constant_value: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CellDef {
    pub id: u32,
    pub name: String,
    pub hide_name: bool,
    pub cell_type: String,
    pub submodule: Option<u32>,
    pub symbol: SymbolKind,
    pub category: CellCategory,
    pub op_badge: Option<String>,
    pub params: Vec<DecodedAttr>,
    pub attrs: Vec<DecodedAttr>,
    pub src: Option<String>,
    pub pins: Vec<CellPin>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NetNameDef {
    pub id: u32,
    pub name: String,
    pub hide_name: bool,
    pub bits: Vec<BitVal>,
    pub offset: i64,
    pub upto: bool,
    pub signed: bool,
    pub width: usize,
    pub src: Option<String>,
    pub fanout: usize,
    pub is_global: bool,
}

#[derive(Debug, Clone)]
pub struct BitNetInfo {
    pub net_id: u32,
    pub bit_index: usize,
}

pub struct ModuleGraph {
    pub id: u32,
    pub name: String,
    pub attributes: Vec<DecodedAttr>,
    pub src: Option<String>,
    pub ports: Vec<PortDef>,
    pub port_by_name: AHashMap<String, u32>,
    pub cells: Vec<CellDef>,
    pub cell_by_name: AHashMap<String, u32>,
    pub net_names: Vec<NetNameDef>,
    pub net_by_name: AHashMap<String, u32>,
    pub bit_drivers: AHashMap<u32, SmallVec<[PinEndpoint; 2]>>,
    pub bit_loads: AHashMap<u32, SmallVec<[PinEndpoint; 4]>>,
    pub bit_to_net: AHashMap<u32, BitNetInfo>,
    pub global_bits: AHashSet<u32>,
    pub cell_type_counts: Vec<(String, usize)>,
}

pub struct Design {
    pub creator: String,
    pub file_name: Option<String>,
    pub modules: Vec<ModuleGraph>,
    pub module_by_name: AHashMap<String, u32>,
    pub top_modules: Vec<u32>,
    pub global_fanout_threshold: usize,
    pub parse_time_ms: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModuleSummary {
    pub id: u32,
    pub name: String,
    pub port_count: usize,
    pub cell_count: usize,
    pub submodule_instance_count: usize,
    pub net_count: usize,
    pub is_top: bool,
    pub src: Option<String>,
    pub cell_type_counts: Vec<(String, usize)>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DesignSummary {
    pub creator: String,
    pub file_name: Option<String>,
    pub module_count: usize,
    pub total_cells: usize,
    pub total_nets: usize,
    pub top_modules: Vec<u32>,
    pub default_top_module: u32,
    pub parse_time_ms: f64,
    pub global_fanout_threshold: usize,
    pub modules: Vec<ModuleSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PinConnectionSummary {
    pub pin_name: String,
    pub direction: PortDirection,
    pub width: usize,
    pub constant_value: Option<String>,
    pub net_id: Option<u32>,
    pub net_name: Option<String>,
    pub bit_range: Option<String>,
    pub is_global: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CellDetail {
    pub module_id: u32,
    pub module_name: String,
    pub cell_id: u32,
    pub name: String,
    pub cell_type: String,
    pub submodule_id: Option<u32>,
    pub symbol: SymbolKind,
    pub category: CellCategory,
    pub op_badge: Option<String>,
    pub src: Option<String>,
    pub params: Vec<DecodedAttr>,
    pub attrs: Vec<DecodedAttr>,
    pub pins: Vec<PinConnectionSummary>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EndpointSummary {
    pub kind: String, // "port" | "cell"
    pub port_id: Option<u32>,
    pub cell_id: Option<u32>,
    pub name: String,
    pub cell_type: Option<String>,
    pub pin_name: String,
    pub direction: PortDirection,
    pub bit_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NetDetail {
    pub module_id: u32,
    pub module_name: String,
    pub net_id: u32,
    pub name: String,
    pub width: usize,
    pub offset: i64,
    pub upto: bool,
    pub signed: bool,
    pub is_global: bool,
    pub fanout: usize,
    pub src: Option<String>,
    pub drivers: Vec<EndpointSummary>,
    pub loads: Vec<EndpointSummary>,
}

impl Design {
    pub fn from_file(path: &Path, global_fanout_threshold: usize) -> Result<Self> {
        let start = Instant::now();
        let file = File::open(path)?;
        let reader = BufReader::with_capacity(256 * 1024, file);
        let raw: YosysJson = serde_json::from_reader(reader)?;
        let file_name = path.file_name().map(|s| s.to_string_lossy().to_string());
        Self::from_yosys_json(raw, file_name, global_fanout_threshold, start)
    }

    pub fn from_json_str(
        json: &str,
        file_name: Option<String>,
        global_fanout_threshold: usize,
    ) -> Result<Self> {
        let start = Instant::now();
        let raw: YosysJson = serde_json::from_str(json)?;
        Self::from_yosys_json(raw, file_name, global_fanout_threshold, start)
    }

    fn from_yosys_json(
        raw: YosysJson,
        file_name: Option<String>,
        global_fanout_threshold: usize,
        start: Instant,
    ) -> Result<Self> {
        if raw.modules.is_empty() {
            return Err(InetviewError::EmptyDesign);
        }

        // First pass: register all module names and their port directions (for submodule pin direction inference)
        let mut module_by_name = AHashMap::with_capacity(raw.modules.len());
        let mut module_port_dirs: Vec<AHashMap<String, PortDirection>> =
            Vec::with_capacity(raw.modules.len());
        let mut explicit_tops: Vec<u32> = Vec::new();

        for (idx, (mod_name, raw_mod)) in raw.modules.iter().enumerate() {
            let mod_id = idx as u32;
            module_by_name.insert(mod_name.clone(), mod_id);
            let mut dirs = AHashMap::with_capacity(raw_mod.ports.len());
            for (pname, p) in &raw_mod.ports {
                dirs.insert(pname.clone(), p.direction);
            }
            module_port_dirs.push(dirs);

            if let Some(top_attr) = raw_mod.attributes.get("top") {
                if top_attr.is_truthy_flag() {
                    explicit_tops.push(mod_id);
                }
            }
        }

        // Second pass: construct compact ModuleGraph per module
        let mut modules = Vec::with_capacity(raw.modules.len());
        let mut referenced_modules = AHashSet::new();

        for (idx, (mod_name, raw_mod)) in raw.modules.into_iter().enumerate() {
            let mod_id = idx as u32;
            let src = raw_mod.attributes.get("src").map(|v| v.as_raw_string());
            let attributes: Vec<DecodedAttr> = raw_mod
                .attributes
                .iter()
                .map(|(k, v)| v.decode(k))
                .collect();

            // Ports
            let mut ports = Vec::with_capacity(raw_mod.ports.len());
            let mut port_by_name = AHashMap::with_capacity(raw_mod.ports.len());
            for (p_idx, (pname, p)) in raw_mod.ports.into_iter().enumerate() {
                let width = p.bits.len();
                port_by_name.insert(pname.clone(), p_idx as u32);
                ports.push(PortDef {
                    id: p_idx as u32,
                    name: pname,
                    direction: p.direction,
                    bits: p.bits,
                    offset: p.offset,
                    upto: p.upto != 0,
                    signed: p.signed != 0,
                    width,
                });
            }

            // Cells
            let mut cells = Vec::with_capacity(raw_mod.cells.len());
            let mut cell_by_name = AHashMap::with_capacity(raw_mod.cells.len());
            let mut type_counts: BTreeMap<String, usize> = BTreeMap::new();

            for (c_idx, (cname, c)) in raw_mod.cells.into_iter().enumerate() {
                let cell_id = c_idx as u32;
                cell_by_name.insert(cname.clone(), cell_id);
                *type_counts.entry(c.cell_type.clone()).or_insert(0) += 1;

                let submodule = module_by_name.get(&c.cell_type).copied();
                if let Some(sub_id) = submodule {
                    referenced_modules.insert(sub_id);
                }

                let visual = classify_cell(&c.cell_type, submodule.is_some());
                let src = c.attributes.get("src").map(|v| v.as_raw_string());
                let params: Vec<DecodedAttr> =
                    c.parameters.iter().map(|(k, v)| v.decode(k)).collect();
                let attrs: Vec<DecodedAttr> =
                    c.attributes.iter().map(|(k, v)| v.decode(k)).collect();

                let mut pins = Vec::with_capacity(c.connections.len());
                for (pin_name, bits) in c.connections {
                    let explicit_dir = c.port_directions.get(&pin_name).copied();
                    let sub_dir = submodule
                        .and_then(|sid| module_port_dirs[sid as usize].get(&pin_name).copied());
                    let direction =
                        infer_port_direction(&c.cell_type, &pin_name, explicit_dir, sub_dir);
                    let width = bits.len();
                    let constant_value = extract_all_const(&bits);
                    pins.push(CellPin {
                        name: pin_name,
                        direction,
                        bits,
                        width,
                        constant_value,
                    });
                }

                // Deterministic pin ordering: inputs first (clk/rst last among inputs), inouts, outputs
                pins.sort_by(|a, b| {
                    let rank = |d: PortDirection| match d {
                        PortDirection::Input => 0,
                        PortDirection::Inout => 1,
                        PortDirection::Output => 2,
                    };
                    rank(a.direction)
                        .cmp(&rank(b.direction))
                        .then_with(|| a.name.cmp(&b.name))
                });

                cells.push(CellDef {
                    id: cell_id,
                    name: cname,
                    hide_name: c.hide_name != 0,
                    cell_type: c.cell_type,
                    submodule,
                    symbol: visual.symbol,
                    category: visual.category,
                    op_badge: visual.op_badge,
                    params,
                    attrs,
                    src,
                    pins,
                });
            }

            // Build bit driver / load adjacency maps
            let mut bit_drivers: AHashMap<u32, SmallVec<[PinEndpoint; 2]>> = AHashMap::new();
            let mut bit_loads: AHashMap<u32, SmallVec<[PinEndpoint; 4]>> = AHashMap::new();

            for port in &ports {
                let ep = PinEndpoint::ModulePort(port.id);
                for bit in &port.bits {
                    if let BitVal::Net(b) = *bit {
                        match port.direction {
                            PortDirection::Input => bit_drivers.entry(b).or_default().push(ep),
                            PortDirection::Output => bit_loads.entry(b).or_default().push(ep),
                            PortDirection::Inout => {
                                bit_drivers.entry(b).or_default().push(ep);
                                bit_loads.entry(b).or_default().push(ep);
                            }
                        }
                    }
                }
            }

            for cell in &cells {
                for (p_idx, pin) in cell.pins.iter().enumerate() {
                    let ep = PinEndpoint::CellPin {
                        cell_id: cell.id,
                        pin_idx: p_idx as u16,
                    };
                    for bit in &pin.bits {
                        if let BitVal::Net(b) = *bit {
                            match pin.direction {
                                PortDirection::Output => {
                                    bit_drivers.entry(b).or_default().push(ep)
                                }
                                PortDirection::Input => bit_loads.entry(b).or_default().push(ep),
                                PortDirection::Inout => {
                                    bit_drivers.entry(b).or_default().push(ep);
                                    bit_loads.entry(b).or_default().push(ep);
                                }
                            }
                        }
                    }
                }
            }

            // Netnames & canonical bit -> net mapping
            let mut net_names = Vec::with_capacity(raw_mod.netnames.len());
            let mut net_by_name = AHashMap::with_capacity(raw_mod.netnames.len());
            let mut bit_to_net: AHashMap<u32, BitNetInfo> = AHashMap::new();
            let mut bit_net_priority: AHashMap<u32, u8> = AHashMap::new();

            for (n_idx, (nname, raw_net)) in raw_mod.netnames.into_iter().enumerate() {
                let net_id = n_idx as u32;
                let hide = raw_net.hide_name != 0;
                let width = raw_net.bits.len();
                let src = raw_net.attributes.get("src").map(|v| v.as_raw_string());

                // Compute max load fanout across bits of this net
                let mut max_fanout = 0usize;
                for b in &raw_net.bits {
                    if let BitVal::Net(bit_id) = *b {
                        let fo = bit_loads.get(&bit_id).map_or(0, |v| v.len());
                        if fo > max_fanout {
                            max_fanout = fo;
                        }
                    }
                }

                let is_global = is_global_net_heuristic(&nname, max_fanout, global_fanout_threshold);

                // Higher priority for visible user-declared net names over Yosys autogenerated names
                let priority = if !hide && !nname.starts_with('$') {
                    3
                } else if !hide {
                    2
                } else {
                    1
                };

                for (bit_pos, b) in raw_net.bits.iter().enumerate() {
                    if let BitVal::Net(bit_id) = *b {
                        let existing_prio = bit_net_priority.get(&bit_id).copied().unwrap_or(0);
                        if priority > existing_prio {
                            bit_net_priority.insert(bit_id, priority);
                            bit_to_net.insert(
                                bit_id,
                                BitNetInfo {
                                    net_id,
                                    bit_index: bit_pos,
                                },
                            );
                        }
                    }
                }

                net_by_name.insert(nname.clone(), net_id);
                net_names.push(NetNameDef {
                    id: net_id,
                    name: nname,
                    hide_name: hide,
                    bits: raw_net.bits,
                    offset: raw_net.offset,
                    upto: raw_net.upto != 0,
                    signed: raw_net.signed != 0,
                    width,
                    src,
                    fanout: max_fanout,
                    is_global,
                });
            }

            // Synthesize fallback netnames for any bits referenced on ports/cells without a netname entry
            let mut orphan_bits: Vec<u32> = bit_drivers
                .keys()
                .chain(bit_loads.keys())
                .copied()
                .filter(|b| !bit_to_net.contains_key(b))
                .collect();
            orphan_bits.sort_unstable();
            orphan_bits.dedup();

            for bit_id in orphan_bits {
                let net_id = net_names.len() as u32;
                let name = format!("net_{bit_id}");
                let fanout = bit_loads.get(&bit_id).map_or(0, |v| v.len());
                let is_global = fanout > global_fanout_threshold;
                bit_to_net.insert(
                    bit_id,
                    BitNetInfo {
                        net_id,
                        bit_index: 0,
                    },
                );
                net_by_name.insert(name.clone(), net_id);
                net_names.push(NetNameDef {
                    id: net_id,
                    name,
                    hide_name: true,
                    bits: vec![BitVal::Net(bit_id)],
                    offset: 0,
                    upto: false,
                    signed: false,
                    width: 1,
                    src: None,
                    fanout,
                    is_global,
                });
            }

            // Collect global bit set
            let mut global_bits = AHashSet::new();
            for net in &net_names {
                if net.is_global {
                    for b in &net.bits {
                        if let BitVal::Net(bit_id) = *b {
                            global_bits.insert(bit_id);
                        }
                    }
                }
            }
            for (&bit_id, loads) in &bit_loads {
                if loads.len() > global_fanout_threshold {
                    global_bits.insert(bit_id);
                }
            }

            let mut cell_type_counts: Vec<(String, usize)> = type_counts.into_iter().collect();
            cell_type_counts.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));

            modules.push(ModuleGraph {
                id: mod_id,
                name: mod_name,
                attributes,
                src,
                ports,
                port_by_name,
                cells,
                cell_by_name,
                net_names,
                net_by_name,
                bit_drivers,
                bit_loads,
                bit_to_net,
                global_bits,
                cell_type_counts,
            });
        }

        // Determine top modules: explicit `(* top *)` attribute wins; otherwise DAG roots (unreferenced modules)
        let mut top_modules = explicit_tops;
        if top_modules.is_empty() {
            for m in &modules {
                if !referenced_modules.contains(&m.id) {
                    top_modules.push(m.id);
                }
            }
        }
        if top_modules.is_empty() {
            top_modules.push(0);
        }

        let parse_time_ms = start.elapsed().as_secs_f64() * 1000.0;

        Ok(Design {
            creator: raw.creator,
            file_name,
            modules,
            module_by_name,
            top_modules,
            global_fanout_threshold,
            parse_time_ms,
        })
    }

    pub fn module(&self, id: u32) -> Result<&ModuleGraph> {
        self.modules
            .get(id as usize)
            .ok_or_else(|| InetviewError::ModuleNotFound(id.to_string()))
    }

    pub fn default_top_module(&self) -> u32 {
        self.top_modules[0]
    }

    pub fn summary(&self) -> DesignSummary {
        let top_set: AHashSet<u32> = self.top_modules.iter().copied().collect();
        let mut total_cells = 0usize;
        let mut total_nets = 0usize;

        let modules = self
            .modules
            .iter()
            .map(|m| {
                total_cells += m.cells.len();
                total_nets += m.net_names.len();
                let submodule_instance_count =
                    m.cells.iter().filter(|c| c.submodule.is_some()).count();
                ModuleSummary {
                    id: m.id,
                    name: m.name.clone(),
                    port_count: m.ports.len(),
                    cell_count: m.cells.len(),
                    submodule_instance_count,
                    net_count: m.net_names.len(),
                    is_top: top_set.contains(&m.id),
                    src: m.src.clone(),
                    cell_type_counts: m.cell_type_counts.iter().take(12).cloned().collect(),
                }
            })
            .collect();

        DesignSummary {
            creator: self.creator.clone(),
            file_name: self.file_name.clone(),
            module_count: self.modules.len(),
            total_cells,
            total_nets,
            top_modules: self.top_modules.clone(),
            default_top_module: self.default_top_module(),
            parse_time_ms: self.parse_time_ms,
            global_fanout_threshold: self.global_fanout_threshold,
            modules,
        }
    }

    pub fn inspect_cell(&self, module_id: u32, cell_id: u32) -> Result<CellDetail> {
        let m = self.module(module_id)?;
        let cell = m
            .cells
            .get(cell_id as usize)
            .ok_or_else(|| InetviewError::CellNotFound(format!("{module_id}:{cell_id}")))?;

        let pins = cell
            .pins
            .iter()
            .map(|pin| {
                let net_summary = m.summarize_bit_slice(&pin.bits);
                PinConnectionSummary {
                    pin_name: pin.name.clone(),
                    direction: pin.direction,
                    width: pin.width,
                    constant_value: pin.constant_value.clone(),
                    net_id: net_summary.as_ref().map(|s| s.net_id),
                    net_name: net_summary.as_ref().map(|s| s.net_name.clone()),
                    bit_range: net_summary.as_ref().and_then(|s| s.range_label.clone()),
                    is_global: net_summary.as_ref().is_some_and(|s| s.is_global),
                }
            })
            .collect();

        Ok(CellDetail {
            module_id: m.id,
            module_name: m.name.clone(),
            cell_id: cell.id,
            name: cell.name.clone(),
            cell_type: cell.cell_type.clone(),
            submodule_id: cell.submodule,
            symbol: cell.symbol,
            category: cell.category,
            op_badge: cell.op_badge.clone(),
            src: cell.src.clone(),
            params: cell.params.clone(),
            attrs: cell.attrs.clone(),
            pins,
        })
    }

    pub fn inspect_net(&self, module_id: u32, net_id: u32) -> Result<NetDetail> {
        let m = self.module(module_id)?;
        let net = m
            .net_names
            .get(net_id as usize)
            .ok_or_else(|| InetviewError::NetNotFound(format!("{module_id}:{net_id}")))?;

        let mut driver_counts: AHashMap<PinEndpoint, usize> = AHashMap::new();
        let mut load_counts: AHashMap<PinEndpoint, usize> = AHashMap::new();

        for b in &net.bits {
            if let BitVal::Net(bit_id) = *b {
                if let Some(drv) = m.bit_drivers.get(&bit_id) {
                    for ep in drv {
                        *driver_counts.entry(*ep).or_insert(0) += 1;
                    }
                }
                if let Some(lds) = m.bit_loads.get(&bit_id) {
                    for ep in lds {
                        *load_counts.entry(*ep).or_insert(0) += 1;
                    }
                }
            }
        }

        let mut drivers: Vec<EndpointSummary> = driver_counts
            .into_iter()
            .map(|(ep, cnt)| m.describe_endpoint(ep, cnt))
            .collect();
        drivers.sort_by(|a, b| a.name.cmp(&b.name).then_with(|| a.pin_name.cmp(&b.pin_name)));

        let mut loads: Vec<EndpointSummary> = load_counts
            .into_iter()
            .map(|(ep, cnt)| m.describe_endpoint(ep, cnt))
            .collect();
        loads.sort_by(|a, b| a.name.cmp(&b.name).then_with(|| a.pin_name.cmp(&b.pin_name)));

        Ok(NetDetail {
            module_id: m.id,
            module_name: m.name.clone(),
            net_id: net.id,
            name: net.name.clone(),
            width: net.width,
            offset: net.offset,
            upto: net.upto,
            signed: net.signed,
            is_global: net.is_global,
            fanout: net.fanout,
            src: net.src.clone(),
            drivers,
            loads,
        })
    }
}

pub struct BitSliceSummary {
    pub net_id: u32,
    pub net_name: String,
    pub range_label: Option<String>,
    pub is_global: bool,
}

impl ModuleGraph {
    pub fn summarize_bit_slice(&self, bits: &[BitVal]) -> Option<BitSliceSummary> {
        let mut primary_net: Option<u32> = None;
        let mut min_idx = usize::MAX;
        let mut max_idx = 0usize;
        let mut matched_bits = 0usize;
        let mut any_global = false;

        for b in bits {
            if let BitVal::Net(bit_id) = *b {
                if self.global_bits.contains(&bit_id) {
                    any_global = true;
                }
                if let Some(info) = self.bit_to_net.get(&bit_id) {
                    if primary_net.is_none() {
                        primary_net = Some(info.net_id);
                    }
                    if primary_net == Some(info.net_id) {
                        min_idx = min_idx.min(info.bit_index);
                        max_idx = max_idx.max(info.bit_index);
                        matched_bits += 1;
                    }
                }
            }
        }

        let net_id = primary_net?;
        let net = &self.net_names[net_id as usize];
        let range_label = if matched_bits == 0 {
            None
        } else if matched_bits == net.width && net.width > 1 {
            let hi = net.offset + (net.width as i64) - 1;
            let lo = net.offset;
            Some(if net.upto {
                format!("[{lo}:{hi}]")
            } else {
                format!("[{hi}:{lo}]")
            })
        } else if net.width > 1 {
            let hi = net.offset + max_idx as i64;
            let lo = net.offset + min_idx as i64;
            if hi == lo {
                Some(format!("[{lo}]"))
            } else {
                Some(format!("[{hi}:{lo}]"))
            }
        } else {
            None
        };

        Some(BitSliceSummary {
            net_id,
            net_name: net.name.clone(),
            range_label,
            is_global: any_global || net.is_global,
        })
    }

    pub fn describe_endpoint(&self, ep: PinEndpoint, bit_count: usize) -> EndpointSummary {
        match ep {
            PinEndpoint::ModulePort(port_id) => {
                let p = &self.ports[port_id as usize];
                EndpointSummary {
                    kind: "port".to_string(),
                    port_id: Some(port_id),
                    cell_id: None,
                    name: p.name.clone(),
                    cell_type: None,
                    pin_name: p.name.clone(),
                    direction: p.direction,
                    bit_count,
                }
            }
            PinEndpoint::CellPin { cell_id, pin_idx } => {
                let c = &self.cells[cell_id as usize];
                let pin = &c.pins[pin_idx as usize];
                EndpointSummary {
                    kind: "cell".to_string(),
                    port_id: None,
                    cell_id: Some(cell_id),
                    name: c.name.clone(),
                    cell_type: Some(c.cell_type.clone()),
                    pin_name: pin.name.clone(),
                    direction: pin.direction,
                    bit_count,
                }
            }
        }
    }
}

fn extract_all_const(bits: &[BitVal]) -> Option<String> {
    if bits.is_empty() {
        return None;
    }
    let mut consts = Vec::with_capacity(bits.len());
    for b in bits {
        match *b {
            BitVal::Const(c) => consts.push(c),
            BitVal::Net(_) => return None,
        }
    }
    Some(format_const_bits(&consts))
}

fn is_global_net_heuristic(name: &str, fanout: usize, threshold: usize) -> bool {
    if fanout > threshold {
        return true;
    }
    let lower = name.to_ascii_lowercase();
    let base = lower.rsplit('/').next().unwrap_or(&lower);
    // Power/ground rails (Sky130 / OpenLane / generic) are always global stubs
    if matches!(
        base,
        "vdd"
            | "vss"
            | "gnd"
            | "vpwr"
            | "vgnd"
            | "vpb"
            | "vnb"
            | "vccd1"
            | "vssd1"
            | "vccd2"
            | "vssd2"
            | "vdda1"
            | "vssa1"
            | "vdda2"
            | "vssa2"
            | "kapwr"
            | "lvpwr"
    ) {
        return true;
    }
    if fanout >= 4 {
        if matches!(
            base,
            "clk"
                | "clock"
                | "aclk"
                | "hclk"
                | "pclk"
                | "rst"
                | "rst_n"
                | "rstn"
                | "reset"
                | "reset_n"
                | "resetn"
                | "aresetn"
                | "arst"
                | "arst_n"
                | "srst"
        ) || base.starts_with("clk_")
            || base.ends_with("_clk")
            || base.starts_with("rst_")
            || base.ends_with("_rst")
            || base.ends_with("_rst_n")
        {
            return true;
        }
    }
    false
}
