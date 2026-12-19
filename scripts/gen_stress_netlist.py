#!/usr/bin/env python3
"""
Generate synthetic large Yosys JSON netlists (both hierarchical and flat gate-level)
for benchmarking inetview parse speed, memory footprint, search, cone tracing, and rendering.

Usage:
  python3 scripts/gen_stress_netlist.py --cells 50000 --mode flat -o /tmp/stress_50k.json
  python3 scripts/gen_stress_netlist.py --cells 20000 --mode hier -o /tmp/stress_hier.json
"""
import argparse
import json
import time


def build_flat(num_cells: int) -> dict:
    gates = ["$_AND_", "$_OR_", "$_XOR_", "$_NAND_", "$_NOR_", "sky130_fd_sc_hd__nand2_1"]
    cells = {}
    netnames = {
        "clk": {"hide_name": 0, "bits": [2]},
        "rst": {"hide_name": 0, "bits": [3]},
    }

    # Build parallel pipelines of depth ~16 so cones & shortest paths are realistic
    lanes = max(4, min(64, num_cells // 32))
    next_bit = 4
    in_bits = [next_bit + i for i in range(lanes)]
    next_bit += lanes
    lane_tip = list(in_bits)

    for i in range(num_cells):
        lane = i % lanes
        other = (lane + 1) % lanes
        out_bit = next_bit
        next_bit += 1

        if (i // lanes) % 6 == 5:
            cells[f"u_ff_{lane}_{i}"] = {
                "hide_name": 0,
                "type": "FDRE",
                "port_directions": {"C": "input", "CE": "input", "R": "input", "D": "input", "Q": "output"},
                "connections": {
                    "C": [2],
                    "CE": ["1"],
                    "R": [3],
                    "D": [lane_tip[lane]],
                    "Q": [out_bit],
                },
            }
            if i % 25 == 0:
                netnames[f"stage_q_{lane}_{i}"] = {"hide_name": 0, "bits": [out_bit]}
        elif (i // lanes) % 6 == 3:
            cells[f"u_mux_{lane}_{i}"] = {
                "hide_name": 0,
                "type": "$_MUX_",
                "port_directions": {"A": "input", "B": "input", "S": "input", "Y": "output"},
                "connections": {
                    "A": [lane_tip[lane]],
                    "B": [lane_tip[other]],
                    "S": [in_bits[(lane + 2) % lanes]],
                    "Y": [out_bit],
                },
            }
        else:
            gtype = gates[i % len(gates)]
            cells[f"u_gate_{lane}_{i}"] = {
                "hide_name": 0,
                "type": gtype,
                "port_directions": {"A": "input", "B": "input", "Y": "output"},
                "connections": {
                    "A": [lane_tip[lane]],
                    "B": [lane_tip[other]],
                    "Y": [out_bit],
                },
            }
        lane_tip[lane] = out_bit

    return {
        "creator": f"inetview stress generator (flat {num_cells} cells)",
        "modules": {
            "stress_flat_top": {
                "attributes": {"top": "00000000000000000000000000000001"},
                "ports": {
                    "clk": {"direction": "input", "bits": [2]},
                    "rst": {"direction": "input", "bits": [3]},
                    "data_in": {"direction": "input", "bits": in_bits},
                    "data_out": {"direction": "output", "bits": lane_tip},
                },
                "cells": cells,
                "netnames": netnames,
            }
        },
    }


def build_hier(total_cells: int) -> dict:
    # 16 tiles in top, each tile instantiates 4 cluster submodules with balanced gates + FFs
    tiles = 16
    clusters_per_tile = 4
    cells_per_cluster = max(8, total_cells // (tiles * clusters_per_tile))

    cluster_cells = {}
    next_bit = 18
    prev_bus = list(range(4, 12))
    for i in range(cells_per_cluster):
        out_b = next_bit
        next_bit += 1
        src_a = prev_bus[i % len(prev_bus)]
        src_b = prev_bus[(i + 1) % len(prev_bus)]
        if i % 5 == 4:
            cluster_cells[f"u_reg_{i}"] = {
                "hide_name": 0,
                "type": "$_DFF_P_",
                "port_directions": {"C": "input", "D": "input", "Q": "output"},
                "connections": {"C": [2], "D": [src_a], "Q": [out_b]},
            }
        else:
            cluster_cells[f"u_lut_{i}"] = {
                "hide_name": 0,
                "type": "LUT4",
                "port_directions": {"I0": "input", "I1": "input", "I2": "input", "I3": "input", "O": "output"},
                "connections": {"I0": [src_a], "I1": [src_b], "I2": [3], "I3": ["1"], "O": [out_b]},
            }
        prev_bus[i % len(prev_bus)] = out_b

    cluster_mod = {
        "ports": {
            "clk": {"direction": "input", "bits": [2]},
            "rst": {"direction": "input", "bits": [3]},
            "din": {"direction": "input", "bits": list(range(4, 12))},
            "dout": {"direction": "output", "bits": prev_bus},
        },
        "cells": cluster_cells,
        "netnames": {
            "clk": {"hide_name": 0, "bits": [2]},
            "rst": {"hide_name": 0, "bits": [3]},
            "din": {"hide_name": 0, "bits": list(range(4, 12))},
            "dout": {"hide_name": 0, "bits": prev_bus},
        },
    }

    tile_cells = {}
    tile_nets = {"clk": {"hide_name": 0, "bits": [2]}, "rst": {"hide_name": 0, "bits": [3]}}
    cur = list(range(4, 12))
    tbit = 12
    for c in range(clusters_per_tile):
        nxt = list(range(tbit, tbit + 8))
        tbit += 8
        tile_cells[f"u_cluster_{c}"] = {
            "hide_name": 0,
            "type": "logic_cluster",
            "connections": {"clk": [2], "rst": [3], "din": cur, "dout": nxt},
        }
        tile_nets[f"bus_c{c}"] = {"hide_name": 0, "bits": nxt}
        cur = nxt

    tile_mod = {
        "ports": {
            "clk": {"direction": "input", "bits": [2]},
            "rst": {"direction": "input", "bits": [3]},
            "din": {"direction": "input", "bits": list(range(4, 12))},
            "dout": {"direction": "output", "bits": cur},
        },
        "cells": tile_cells,
        "netnames": tile_nets,
    }

    top_cells = {}
    top_nets = {"clk": {"hide_name": 0, "bits": [2]}, "rst": {"hide_name": 0, "bits": [3]}}
    cur = list(range(4, 12))
    gbit = 12
    for t in range(tiles):
        nxt = list(range(gbit, gbit + 8))
        gbit += 8
        top_cells[f"u_tile_{t:02d}"] = {
            "hide_name": 0,
            "type": "compute_tile",
            "connections": {"clk": [2], "rst": [3], "din": cur, "dout": nxt},
        }
        top_nets[f"tile_bus_{t:02d}"] = {"hide_name": 0, "bits": nxt}
        cur = nxt

    top_mod = {
        "attributes": {"top": "00000000000000000000000000000001"},
        "ports": {
            "clk": {"direction": "input", "bits": [2]},
            "rst": {"direction": "input", "bits": [3]},
            "in_bus": {"direction": "input", "bits": list(range(4, 12))},
            "out_bus": {"direction": "output", "bits": cur},
        },
        "cells": top_cells,
        "netnames": top_nets,
    }

    return {
        "creator": f"inetview stress generator (hierarchical ~{total_cells} flattened cells)",
        "modules": {
            "logic_cluster": cluster_mod,
            "compute_tile": tile_mod,
            "stress_hier_top": top_mod,
        },
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cells", type=int, default=50000)
    ap.add_argument("--mode", choices=["flat", "hier"], default="flat")
    ap.add_argument("-o", "--output", required=True)
    args = ap.parse_args()

    t0 = time.time()
    data = build_flat(args.cells) if args.mode == "flat" else build_hier(args.cells)
    with open(args.output, "w") as f:
        json.dump(data, f, separators=(",", ":"))
    dt = (time.time() - t0) * 1000
    print(f"Wrote {args.output} ({args.mode}, ~{args.cells} cells) in {dt:.0f}ms")


if __name__ == "__main__":
    main()
