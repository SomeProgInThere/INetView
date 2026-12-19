use crate::yosys::PortDirection;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SymbolKind {
    Module,
    And,
    Nand,
    Or,
    Nor,
    Xor,
    Xnor,
    Not,
    Buf,
    Mux,
    Dff,
    Latch,
    Alu,
    Comparator,
    Memory,
    Lut,
    GenericBox,
    SplitJoin,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CellCategory {
    Module,
    Logic,
    Datapath,
    Mux,
    Sequential,
    Memory,
    FpgaLut,
    Generic,
}

#[derive(Debug, Clone)]
pub struct CellVisualInfo {
    pub symbol: SymbolKind,
    pub category: CellCategory,
    pub op_badge: Option<String>,
}

impl SymbolKind {
    pub fn is_sequential(self) -> bool {
        matches!(self, SymbolKind::Dff | SymbolKind::Latch | SymbolKind::Memory)
    }
}

/// Strips verbose PDK/library prefixes (such as `sky130_fd_sc_hd__`, `gf180mcu_fd_sc_mcu7t5v0__`,
/// `asap7sc7p5t_`, `sg13g2_`) and Yosys `$_..._` wrappers to produce a crisp schematic label,
/// while the full original `cell_type` remains available in the Property Inspector.
pub fn clean_cell_type_name(cell_type: &str) -> String {
    if let Some((_, stem)) = cell_type.rsplit_once("__") {
        if !stem.is_empty() {
            return stem.to_string();
        }
    }
    if cell_type.starts_with("$_") && cell_type.ends_with('_') && cell_type.len() > 3 {
        return cell_type[2..cell_type.len() - 1].to_string();
    }
    if let Some(stripped) = cell_type.strip_prefix('$') {
        return stripped.to_string();
    }
    for prefix in ["sg13g2_", "asap7sc7p5t_", "sky130_sram_"] {
        if let Some(rest) = cell_type.strip_prefix(prefix) {
            if !rest.is_empty() {
                return rest.to_string();
            }
        }
    }
    cell_type.to_string()
}

/// Produces a clean, compact instance label for the schematic canvas while the full raw
/// Yosys instance name (e.g. `$abc$1234$auto$blifparse.cc:386:parse_blif$9812`) stays in
/// the Property Inspector.
pub fn clean_instance_label(
    cell_name: &str,
    cell_type: &str,
    hide_name: bool,
    op_badge: Option<&str>,
) -> String {
    let short_type = clean_cell_type_name(cell_type);

    // Strip leading Yosys escaped-identifier backslash if present
    let trimmed = cell_name.trim_start_matches('\\').trim();

    // Very noisy Yosys/ABC auto-generated names -> compact `TYPE_ID` label
    let is_ugly_auto = hide_name
        || trimmed.starts_with("$abc$")
        || trimmed.starts_with("$auto$")
        || trimmed.starts_with("$techmap")
        || trimmed.starts_with("$procmux$")
        || trimmed.starts_with("$procdff$")
        || (trimmed.starts_with('$') && trimmed[1..].contains('$'));

    if is_ugly_auto {
        let base = op_badge
            .filter(|b| !b.is_empty() && b.chars().all(|c| c.is_ascii_alphanumeric() || c == '_'))
            .map(str::to_string)
            .unwrap_or_else(|| strip_drive_strength(&short_type).to_ascii_uppercase());
        if let Some(id_num) = extract_trailing_id(trimmed) {
            return format!("{base}_{id_num}");
        }
        return base;
    }

    // If a user/tool instance name embeds a long PDK prefix (e.g. `sky130_fd_sc_hd__nand2_1_i0`),
    // trim the PDK prefix on canvas for readability
    if let Some((_, after)) = trimmed.rsplit_once("__") {
        if !after.is_empty() {
            return after.to_string();
        }
    }

    trimmed.to_string()
}

/// Strips trailing drive-strength suffix like `_1`, `_2`, `_4`, `_lp` from a standard-cell stem
/// (e.g. `a21oi_1` -> `a21oi`, `edfxtp_2` -> `edfxtp`).
fn strip_drive_strength(stem: &str) -> String {
    if let Some((base, suffix)) = stem.rsplit_once('_') {
        if !base.is_empty()
            && !suffix.is_empty()
            && (suffix.chars().all(|c| c.is_ascii_digit())
                || suffix.eq_ignore_ascii_case("lp")
                || suffix.starts_with('x')
                || suffix.starts_with('X'))
        {
            return base.to_string();
        }
    }
    stem.to_string()
}

fn extract_trailing_id(name: &str) -> Option<&str> {
    let tail = name.rsplit(['$', '.', '_', ':']).next()?;
    if !tail.is_empty() && tail.len() <= 8 && tail.chars().all(|c| c.is_ascii_digit()) {
        Some(tail)
    } else {
        None
    }
}

/// Returns true if a pin name is a standard-cell power/ground supply pin (e.g. Sky130 `VPWR`/`VGND`).
pub fn is_power_pin_name(pin_name: &str) -> bool {
    matches!(
        pin_name.to_ascii_uppercase().as_str(),
        "VPWR" | "VGND" | "VPB" | "VNB" | "KAPWR" | "LVPWR" | "VDD" | "VSS" | "GND"
    )
}

/// Classifies coarse-grain Yosys RTL (`$*`), gate-level Yosys (`$_*_`), Sky130 standard cells
/// (`sky130_fd_sc_*`), other ASIC libraries, and FPGA primitives into schematic symbols.
pub fn classify_cell(cell_type: &str, is_submodule: bool) -> CellVisualInfo {
    if is_submodule {
        return CellVisualInfo {
            symbol: SymbolKind::Module,
            category: CellCategory::Module,
            op_badge: None,
        };
    }

    // 1. Exact coarse-grain Yosys RTL cells ($*)
    match cell_type {
        "$and" | "$logic_and" | "$reduce_and" => {
            return info(SymbolKind::And, CellCategory::Logic, Some("&"))
        }
        "$or" | "$logic_or" | "$reduce_or" | "$reduce_bool" => {
            return info(SymbolKind::Or, CellCategory::Logic, Some("|"))
        }
        "$xor" | "$reduce_xor" => return info(SymbolKind::Xor, CellCategory::Logic, Some("^")),
        "$xnor" | "$reduce_xnor" => return info(SymbolKind::Xnor, CellCategory::Logic, Some("~^")),
        "$not" | "$logic_not" => return info(SymbolKind::Not, CellCategory::Logic, Some("~")),
        "$pos" | "$buf" => return info(SymbolKind::Buf, CellCategory::Logic, None),
        "$mux" | "$pmux" | "$bmux" | "$demux" => {
            return info(SymbolKind::Mux, CellCategory::Mux, Some("MUX"))
        }
        "$tribuf" => return info(SymbolKind::Buf, CellCategory::Logic, Some("TRI")),
        "$add" => return info(SymbolKind::Alu, CellCategory::Datapath, Some("+")),
        "$sub" => return info(SymbolKind::Alu, CellCategory::Datapath, Some("-")),
        "$mul" => return info(SymbolKind::Alu, CellCategory::Datapath, Some("×")),
        "$div" | "$divfloor" => return info(SymbolKind::Alu, CellCategory::Datapath, Some("÷")),
        "$mod" | "$modfloor" => return info(SymbolKind::Alu, CellCategory::Datapath, Some("%")),
        "$neg" => return info(SymbolKind::Alu, CellCategory::Datapath, Some("-A")),
        "$shl" | "$sshl" => return info(SymbolKind::Alu, CellCategory::Datapath, Some("<<")),
        "$shr" | "$sshr" | "$shift" | "$shiftx" => {
            return info(SymbolKind::Alu, CellCategory::Datapath, Some(">>"))
        }
        "$eq" | "$eqx" => return info(SymbolKind::Comparator, CellCategory::Datapath, Some("==")),
        "$ne" | "$nex" => return info(SymbolKind::Comparator, CellCategory::Datapath, Some("!=")),
        "$lt" => return info(SymbolKind::Comparator, CellCategory::Datapath, Some("<")),
        "$le" => return info(SymbolKind::Comparator, CellCategory::Datapath, Some("<=")),
        "$gt" => return info(SymbolKind::Comparator, CellCategory::Datapath, Some(">")),
        "$ge" => return info(SymbolKind::Comparator, CellCategory::Datapath, Some(">=")),
        "$dff" | "$dffe" | "$adff" | "$adffe" | "$sdff" | "$sdffe" | "$sdffce" | "$aldff"
        | "$aldffe" | "$dffsr" | "$dffsre" => {
            return info(SymbolKind::Dff, CellCategory::Sequential, Some("DFF"))
        }
        "$dlatch" | "$adlatch" | "$dlatchsr" | "$sr" => {
            return info(SymbolKind::Latch, CellCategory::Sequential, Some("LATCH"))
        }
        "$mem" | "$mem_v2" | "$memrd" | "$memrd_v2" | "$memwr" | "$memwr_v2" | "$meminit"
        | "$meminit_v2" => return info(SymbolKind::Memory, CellCategory::Memory, Some("MEM")),
        "$lut" | "$sop" => return info(SymbolKind::Lut, CellCategory::FpgaLut, Some("LUT")),
        "$slice" | "$concat" => {
            return info(SymbolKind::SplitJoin, CellCategory::Generic, None)
        }
        _ => {}
    }

    let upper = cell_type.to_ascii_uppercase();

    // 2. Yosys gate-level internal primitives ($_..._)
    if upper.starts_with("$_") {
        if upper.contains("DFF") {
            return info(SymbolKind::Dff, CellCategory::Sequential, Some("DFF"));
        }
        if upper.contains("DLATCH") || upper.contains("SR_") {
            return info(SymbolKind::Latch, CellCategory::Sequential, Some("LAT"));
        }
        if upper.contains("MUX") {
            return info(SymbolKind::Mux, CellCategory::Mux, Some("MUX"));
        }
        if upper.contains("NAND") {
            return info(SymbolKind::Nand, CellCategory::Logic, None);
        }
        if upper.contains("AND") {
            return info(SymbolKind::And, CellCategory::Logic, None);
        }
        if upper.contains("XNOR") {
            return info(SymbolKind::Xnor, CellCategory::Logic, None);
        }
        if upper.contains("XOR") {
            return info(SymbolKind::Xor, CellCategory::Logic, None);
        }
        if upper.contains("NOR") {
            return info(SymbolKind::Nor, CellCategory::Logic, None);
        }
        if upper.contains("OR") {
            return info(SymbolKind::Or, CellCategory::Logic, None);
        }
        if upper.contains("NOT") {
            return info(SymbolKind::Not, CellCategory::Logic, None);
        }
        if upper.contains("BUF") || upper.contains("TBUF") {
            return info(SymbolKind::Buf, CellCategory::Logic, None);
        }
    }

    // 3. Extract stripped stem for PDK / standard cell matching (e.g. `sky130_fd_sc_hd__edfxtp_2` -> `EDFXTP_2`, base `EDFXTP`)
    let stem = upper.rsplit("__").next().unwrap_or(&upper);
    let base_stem = strip_drive_strength(stem);

    // 4. FPGA primitives (Xilinx / Lattice ICE40 / ECP5 / Intel)
    if upper.contains("LUT") {
        return CellVisualInfo {
            symbol: SymbolKind::Lut,
            category: CellCategory::FpgaLut,
            op_badge: Some(extract_lut_badge(&upper)),
        };
    }
    if upper.starts_with("RAMB")
        || upper.starts_with("URAM")
        || upper.starts_with("SB_RAM")
        || upper.starts_with("DP16KD")
        || upper.contains("SRAM")
    {
        return info(SymbolKind::Memory, CellCategory::Memory, Some("SRAM"));
    }
    if upper.starts_with("DSP48") || upper.starts_with("SB_MAC") || upper.starts_with("MULT") {
        return info(SymbolKind::Alu, CellCategory::Datapath, Some("DSP"));
    }

    // 5. Sky130 & standard-cell sequential cells (DFF, enabled DFF, scan DFF, latch, clock gate)
    if base_stem.starts_with("SEDF") || base_stem.starts_with("SDF") {
        return info(SymbolKind::Dff, CellCategory::Sequential, Some("SDFF"));
    }
    if base_stem.starts_with("EDF") {
        return info(SymbolKind::Dff, CellCategory::Sequential, Some("EDFF"));
    }
    if base_stem.starts_with("DF")
        || upper.starts_with("FDRE")
        || upper.starts_with("FDCE")
        || upper.starts_with("FDSE")
        || upper.starts_with("FDPE")
        || upper.starts_with("SB_DFF")
        || upper.starts_with("TRELLIS_FF")
        || upper.contains("_DFF")
    {
        return info(SymbolKind::Dff, CellCategory::Sequential, Some("DFF"));
    }
    if base_stem.starts_with("DLCLK") || base_stem.starts_with("SDLCLK") {
        return info(SymbolKind::Latch, CellCategory::Sequential, Some("ICG"));
    }
    if base_stem.starts_with("DL") || upper.starts_with("LDCE") || upper.starts_with("LDPE") {
        return info(SymbolKind::Latch, CellCategory::Sequential, Some("LATCH"));
    }

    // 6. Muxes (Sky130 mux2/mux2i/mux4, Xilinx MUXF*, generic MUX)
    if base_stem.starts_with("MUX") || upper.starts_with("MUXF") {
        let badge = if base_stem == "MUX4" {
            "MUX4"
        } else if base_stem == "MUX2I" {
            "MUX2i"
        } else {
            "MUX"
        };
        return info(SymbolKind::Mux, CellCategory::Mux, Some(badge));
    }

    // 7. Standard logic gates (Sky130 and2/nand2b/or3/nor4/xor2/xnor2/inv/clkinv/buf/clkbuf/dly*)
    if base_stem.starts_with("NAND") {
        return info(SymbolKind::Nand, CellCategory::Logic, Some(&base_stem));
    }
    if base_stem.starts_with("AND") {
        return info(SymbolKind::And, CellCategory::Logic, Some(&base_stem));
    }
    if base_stem.starts_with("XNOR") {
        return info(SymbolKind::Xnor, CellCategory::Logic, Some(&base_stem));
    }
    if base_stem.starts_with("XOR") {
        return info(SymbolKind::Xor, CellCategory::Logic, Some(&base_stem));
    }
    if base_stem.starts_with("NOR") {
        return info(SymbolKind::Nor, CellCategory::Logic, Some(&base_stem));
    }
    if base_stem.starts_with("OR") {
        return info(SymbolKind::Or, CellCategory::Logic, Some(&base_stem));
    }
    if base_stem.starts_with("INV")
        || base_stem.starts_with("NOT")
        || base_stem.starts_with("CLKINV")
        || base_stem.starts_with("EINV")
        || base_stem == "BUFINV"
    {
        return info(SymbolKind::Not, CellCategory::Logic, Some(&base_stem));
    }
    if base_stem.starts_with("DLY") || base_stem.starts_with("CLKDLY") {
        return info(SymbolKind::Buf, CellCategory::Logic, Some("DLY"));
    }
    if base_stem.starts_with("EBUF") {
        return info(SymbolKind::Buf, CellCategory::Logic, Some("TRI"));
    }
    if base_stem.starts_with("BUF")
        || base_stem.starts_with("CLKBUF")
        || base_stem.starts_with("IBUF")
        || base_stem.starts_with("OBUF")
        || base_stem.contains("ISOBUF")
    {
        return info(SymbolKind::Buf, CellCategory::Logic, Some(&base_stem));
    }

    // 8. Sky130 complex AOI / OAI / Majority cells (a21oi, a22o, o21ai, o2bb2ai, maj3, etc.)
    if is_sky130_aoi_oai(&base_stem) || base_stem.starts_with("AOI") || base_stem.starts_with("OAI")
    {
        return info(SymbolKind::GenericBox, CellCategory::Logic, Some(&base_stem));
    }
    if base_stem.starts_with("MAJ") {
        return info(SymbolKind::GenericBox, CellCategory::Logic, Some(&base_stem));
    }

    // 9. Sky130 / standard-cell arithmetic (fa, ha, carry)
    if base_stem == "FA" {
        return info(SymbolKind::Alu, CellCategory::Datapath, Some("FA"));
    }
    if base_stem == "HA" {
        return info(SymbolKind::Alu, CellCategory::Datapath, Some("HA"));
    }
    if base_stem.starts_with("CARRY") {
        return info(SymbolKind::Alu, CellCategory::Datapath, Some("+"));
    }

    // 10. Sky130 tie / physical cells (conb, decap, fill, tap, diode)
    if base_stem == "CONB" || base_stem.starts_with("TIE") {
        return info(SymbolKind::GenericBox, CellCategory::Generic, Some("TIE"));
    }
    if base_stem.starts_with("DECAP") {
        return info(SymbolKind::GenericBox, CellCategory::Generic, Some("DECAP"));
    }
    if base_stem.starts_with("FILL") {
        return info(SymbolKind::GenericBox, CellCategory::Generic, Some("FILL"));
    }
    if base_stem.starts_with("TAP") {
        return info(SymbolKind::GenericBox, CellCategory::Generic, Some("TAP"));
    }
    if base_stem.starts_with("DIODE") {
        return info(SymbolKind::GenericBox, CellCategory::Generic, Some("DIODE"));
    }

    // Fallback: use cleaned short stem as the visual badge
    let fallback_badge = if !base_stem.is_empty() && base_stem.len() <= 14 {
        Some(base_stem)
    } else {
        None
    };
    CellVisualInfo {
        symbol: SymbolKind::GenericBox,
        category: CellCategory::Generic,
        op_badge: fallback_badge,
    }
}

fn is_sky130_aoi_oai(base: &str) -> bool {
    let bytes = base.as_bytes();
    if bytes.len() < 4 {
        return false;
    }
    let starts_ao = (bytes[0] == b'A' || bytes[0] == b'O') && bytes[1].is_ascii_digit();
    let ends_ao = base.ends_with('O')
        || base.ends_with("OI")
        || base.ends_with('A')
        || base.ends_with("AI");
    starts_ao && ends_ao
}

fn info(symbol: SymbolKind, category: CellCategory, badge: Option<&str>) -> CellVisualInfo {
    CellVisualInfo {
        symbol,
        category,
        op_badge: badge.map(str::to_string),
    }
}

fn extract_lut_badge(upper: &str) -> String {
    if let Some(pos) = upper.find("LUT") {
        let rest = &upper[pos + 3..];
        let digits: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
        if !digits.is_empty() {
            return format!("LUT{digits}");
        }
    }
    "LUT".to_string()
}

/// Infers port direction when `port_directions` is missing in Yosys JSON (common for blackboxes
/// or post-P&R Sky130 netlists parsed without liberty files).
pub fn infer_port_direction(
    cell_type: &str,
    port_name: &str,
    explicit: Option<PortDirection>,
    submodule_dir: Option<PortDirection>,
) -> PortDirection {
    if let Some(dir) = explicit {
        return dir;
    }
    if let Some(dir) = submodule_dir {
        return dir;
    }

    // Known Yosys $ cell conventions
    if cell_type.starts_with('$') {
        match port_name {
            "Y" | "Q" | "RD_DATA" | "DATA" => return PortDirection::Output,
            "A" | "B" | "C" | "D" | "S" | "EN" | "CLK" | "ARST" | "SRST" | "ALOAD" | "AD"
            | "SET" | "CLR" | "RD_CLK" | "RD_EN" | "RD_ADDR" | "WR_CLK" | "WR_EN" | "WR_ADDR"
            | "WR_DATA" | "CTRL_IN" => return PortDirection::Input,
            _ => {}
        }
    }

    // Standard-cell (including Sky130) & FPGA pin naming heuristics
    let p = port_name.to_ascii_uppercase();
    if matches!(
        p.as_str(),
        "Y" | "X" | "Z" | "ZN" | "Q" | "QN" | "Q_N" | "O" | "OUT" | "CO" | "COUT" | "SUM"
            | "DO" | "DOUT" | "S_OUT" | "HI" | "LO" | "GCLK"
    ) || p.starts_with("OUT")
        || p.ends_with("_OUT")
        || p.ends_with("_O")
    {
        return PortDirection::Output;
    }

    if matches!(
        p.as_str(),
        "A" | "A0" | "A1" | "A2" | "A3" | "A4" | "A1_N" | "A2_N" | "A3_N" | "A4_N" | "B" | "B0"
            | "B1" | "B2" | "B1_N" | "B2_N" | "C" | "C0" | "C1" | "C2" | "C1_N" | "D" | "D_N"
            | "E" | "S" | "S0" | "S1" | "SEL" | "CLK" | "CLK_N" | "CK" | "C_IN" | "CI" | "CIN"
            | "CE" | "DE" | "EN" | "E_N" | "RST" | "RESET" | "RESET_B" | "SET" | "SET_B" | "CLR"
            | "R" | "I" | "I0" | "I1" | "I2" | "I3" | "I4" | "I5" | "IN" | "DI" | "DIN" | "WE"
            | "WEN" | "REN" | "ADDR" | "GATE" | "GATE_N" | "SLEEP" | "SLEEP_B" | "SCD" | "SCE"
            | "TE_B" | "VPWR" | "VGND" | "VPB" | "VNB" | "KAPWR" | "LVPWR"
    ) || p.starts_with("IN")
        || p.ends_with("_IN")
        || p.ends_with("_I")
    {
        return PortDirection::Input;
    }

    PortDirection::Inout
}
