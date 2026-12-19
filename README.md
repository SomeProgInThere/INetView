# <img src="resources/icon.png" alt="inetview icon" width="44" align="absmiddle" /> INetView
[![CI & Linux Bundles](https://github.com/SomeProgInThere/INetView/actions/workflows/ci-build.yml/badge.svg?branch=main&event=status)](https://github.com/SomeProgInThere/INetView/actions/workflows/ci-build.yml)

A native desktop, Vivado-style interactive schematic viewer for **Yosys JSON** netlists (`write_json`), built with **Tauri v2**, **Rust**, **ELK**, and **Canvas2D**.

![inetview interactive schematic viewer](resources/hierarchy_example.png)

> [!IMPORTANT]
> This project is developed using Antigravity (Gemini Neon) and is ment for personal use.
> This means it is not TESTED or VERIFIED for all senarios and it might not work for all use cases.
> Please DO report an issue if it arises and i will try and fix it :)

## Features

- **Design Report tab**: Opens first alongside the top module with KPI cards, an interactive logic-family donut chart, sortable/filterable cell utilization table, clickable top I/O ports, module hierarchy breakdown, and collapsible undriven/floating/multi-driver lint diagnostics.
- **Interactive schematic & cone tracing**: Expand/collapse submodules in place (with **Expand All** / **Collapse All**), push in/out of hierarchy, isolate cones, step fan-in/fan-out incrementally or to flip-flop boundaries, extract shortest paths, and export SVG/PNG.
- **VS Code Dark+ multi-tab workbench**: Multi-tab viewing with per-tab cameras, an Outline-style collapsible **Hierarchy** pane anchored at the top module (clickable top row, **Sort**, **Collapse All**), an integrated **Properties** pane, fuzzy/regex search, and a right-side **Source / Shortcuts** panel.
- **RTL, FPGA & Sky130 symbols**: Supports Yosys `$`/`$_*` cells, Xilinx/Lattice primitives, and Sky130 standard cells with logic-family coloring, pin-direction inference, clean canvas labels (raw names kept in Properties), and automatic power-rail hiding (`VPWR`/`VGND`/`VPB`/`VNB`).
- **Recursive source cross-probing**: Jump from Yosys `src` tags to Verilog/SystemVerilog lines via `--src-root` or **File → Set Source Folder…**, with bounded recursive search and path-suffix disambiguation for duplicate filenames.
- **Large-design scalability**: Pure-Rust arena parser, `[x:0]` bus bundling, constant badges, global net stubbing, >1,500-cell auto-layout guard (with Cone Mode or fast Rust layout), `rbush` viewport culling, 3-tier LOD, and minimap.

## Building

### Prerequisites
- **Rust** (`rustc` / `cargo`)
- **Node.js** & **npm**
- **Linux system libraries (Ubuntu/Debian)**:
  ```bash
  sudo apt install build-essential pkg-config \
    libwebkit2gtk-4.1-dev libgtk-3-dev \
    libayatana-appindicator3-dev librsvg2-dev
  ```

### Install Frontend Dependencies
```bash
cd web && npm install && cd ..
```

### Build & Run
Run all commands below from the **repository root** (not inside `web/`):

```bash
# Development mode (hot reload)
npm run dev

# Debug build -> ./target/debug/inetview-desktop
npm run build:debug

# Optimized release binary (no installer bundle) -> ./target/release/inetview-desktop
./web/node_modules/.bin/tauri build --no-bundle

# Register Linux desktop entry & dock icon for the --no-bundle binary
./scripts/install_desktop_entry.sh

# Full release build with installer bundles
npm run build
```

### Usage
Generate a JSON netlist from Yosys with `write_json`:
```bash
yosys -p "read_verilog *.v; hierarchy -top top; proc; write_json design.json"
```

Then launch `inetview` with an optional RTL source folder:
```bash
./target/release/inetview-desktop samples/soc_hierarchy.json --src-root path/to/rtl
```

## Shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+O` | Open netlist (or drag & drop a `.json` file) |
| `Ctrl+K` / `Ctrl+P` | Search modules, cells, nets, and ports |
| `Ctrl+W` / `Ctrl+Tab` | Close tab / cycle open tabs |
| `Ctrl+B` / `Ctrl+J` | Toggle Explorer / Source panel |
| `E` / `Shift+E` | Push into / out of selected module |
| `T` | Open selected module in a new tab |
| `G` | Isolate 1-hop cone |
| `[` / `]` | Expand fan-in / fan-out (1 hop) |
| `Shift+[` / `Shift+]` | Expand fan-in / fan-out to FF boundary |
| `F` / `Z` | Fit view / zoom to selection |
| `H` / `Esc` | Hide selected / clear selection |

## Tests

```bash
cargo test --workspace
npm run typecheck:web
npm run test:web
```
