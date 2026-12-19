use inetview_core::netlist::{Design, DEFAULT_GLOBAL_FANOUT_THRESHOLD};
use inetview_core::search::{SearchKind, SearchRequest};
use inetview_core::symbols::SymbolKind;
use inetview_core::view::{ConeDirection, ConeViewRequest, HierarchyViewRequest, ViewNodeKind};
use inetview_core::yosys::{format_const_bits, ConstBit};
use std::time::Instant;

const SAMPLE_HIER_JSON: &str = r#"{
  "creator": "Yosys 0.45",
  "modules": {
    "alu": {
      "attributes": { "src": "alu.v:1.1-15.10" },
      "ports": {
        "a": { "direction": "input", "bits": [2, 3, 4, 5] },
        "b": { "direction": "input", "bits": [6, 7, 8, 9] },
        "y": { "direction": "output", "bits": [10, 11, 12, 13] }
      },
      "cells": {
        "$add$alu.v:8$1": {
          "hide_name": 1,
          "type": "$add",
          "parameters": {
            "A_WIDTH": "00000000000000000000000000000100",
            "B_WIDTH": "00000000000000000000000000000100",
            "Y_WIDTH": "00000000000000000000000000000100"
          },
          "attributes": { "src": "alu.v:8.12-8.20" },
          "port_directions": { "A": "input", "B": "input", "Y": "output" },
          "connections": {
            "A": [2, 3, 4, 5],
            "B": [6, 7, 8, 9],
            "Y": [10, 11, 12, 13]
          }
        }
      },
      "netnames": {
        "a": { "hide_name": 0, "bits": [2, 3, 4, 5] },
        "b": { "hide_name": 0, "bits": [6, 7, 8, 9] },
        "y": { "hide_name": 0, "bits": [10, 11, 12, 13] }
      }
    },
    "top": {
      "attributes": {
        "top": "00000000000000000000000000000001",
        "src": "top.v:1.1-30.10"
      },
      "ports": {
        "clk": { "direction": "input", "bits": [2] },
        "in_a": { "direction": "input", "bits": [3, 4, 5, 6] },
        "out_q": { "direction": "output", "bits": [11, 12, 13, 14] }
      },
      "cells": {
        "u_alu": {
          "hide_name": 0,
          "type": "alu",
          "parameters": {},
          "attributes": { "src": "top.v:10.7-10.12" },
          "connections": {
            "a": [3, 4, 5, 6],
            "b": ["1", "0", "1", "0"],
            "y": [7, 8, 9, 10]
          }
        },
        "u_reg": {
          "hide_name": 0,
          "type": "$dff",
          "parameters": { "WIDTH": "00000000000000000000000000000100" },
          "port_directions": { "CLK": "input", "D": "input", "Q": "output" },
          "connections": {
            "CLK": [2],
            "D": [7, 8, 9, 10],
            "Q": [11, 12, 13, 14]
          }
        },
        "u_gate": {
          "hide_name": 0,
          "type": "sky130_fd_sc_hd__nand2_1",
          "connections": {
            "A": [11],
            "B": [12],
            "Y": [15]
          }
        }
      },
      "netnames": {
        "clk": { "hide_name": 0, "bits": [2] },
        "in_a": { "hide_name": 0, "bits": [3, 4, 5, 6] },
        "alu_sum": { "hide_name": 0, "bits": [7, 8, 9, 10] },
        "out_q": { "hide_name": 0, "bits": [11, 12, 13, 14] }
      }
    }
  }
}"#;

#[test]
fn parses_yosys_json_constants_inference_and_hierarchy() {
    let design = Design::from_json_str(
        SAMPLE_HIER_JSON,
        Some("sample.json".into()),
        DEFAULT_GLOBAL_FANOUT_THRESHOLD,
    )
    .expect("should parse sample");

    let summary = design.summary();
    assert_eq!(summary.module_count, 2);
    let top_mod = design.module(summary.default_top_module).unwrap();
    assert_eq!(top_mod.name, "top");

    // Verify missing port_directions on submodule u_alu were inferred from alu module
    let u_alu = top_mod.cells.iter().find(|c| c.name == "u_alu").unwrap();
    assert_eq!(u_alu.symbol, SymbolKind::Module);
    assert!(u_alu.submodule.is_some());
    let pin_b = u_alu.pins.iter().find(|p| p.name == "b").unwrap();
    assert_eq!(pin_b.constant_value.as_deref(), Some("4'h5"));

    // Verify sky130 standard cell symbol classification & port direction inference
    let u_gate = top_mod.cells.iter().find(|c| c.name == "u_gate").unwrap();
    assert_eq!(u_gate.symbol, SymbolKind::Nand);
    assert_eq!(
        u_gate.pins.iter().find(|p| p.name == "Y").unwrap().direction,
        inetview_core::yosys::PortDirection::Output
    );

    // Verify binary parameter decoding on $add inside alu
    let alu_id = u_alu.submodule.unwrap();
    let add_detail = design.inspect_cell(alu_id, 0).unwrap();
    let a_width = add_detail
        .params
        .iter()
        .find(|p| p.key == "A_WIDTH")
        .unwrap();
    assert_eq!(a_width.display, "4");
}

#[test]
fn expands_submodule_in_place_with_unified_cross_hierarchy_logical_net() {
    let design = Design::from_json_str(SAMPLE_HIER_JSON, None, 24).unwrap();
    let top_id = design.default_top_module();

    let view = design
        .build_hierarchy_view(&HierarchyViewRequest {
            module_id: top_id,
            expanded_paths: vec!["u_alu".into()],
            hidden_paths: vec![],
            show_global_nets: true,
            force_full_layout: false,
            use_fast_layout: false,
            auto_layout_limit: None,
        })
        .unwrap();

    let alu_node = view
        .nodes
        .iter()
        .find(|n| n.instance_path == "u_alu")
        .expect("u_alu node present");
    assert!(alu_node.is_expanded);
    assert_eq!(alu_node.kind, ViewNodeKind::Submodule);
    assert_eq!(alu_node.children.len(), 1);

    // Outer edge from port in_a driving u_alu.a and inner edge from u_alu.a to $add.A must share logical_net_id
    let outer_edge = view
        .edges
        .iter()
        .find(|e| e.source_node.starts_with("port:") && e.target_node == alu_node.id && e.width == 4)
        .expect("outer bus into u_alu");
    let inner_edge = view
        .edges
        .iter()
        .find(|e| e.source_node == alu_node.id && e.target_node.contains("$add"))
        .expect("inner bus from u_alu port to $add");
    assert_eq!(outer_edge.logical_net_id, inner_edge.logical_net_id);
}

#[test]
fn traces_fanin_and_fanout_cones_with_sequential_boundary() {
    let design = Design::from_json_str(SAMPLE_HIER_JSON, None, 24).unwrap();
    let top_id = design.default_top_module();
    let top = design.module(top_id).unwrap();
    let gate_id = top.cell_by_name["u_gate"];
    let reg_id = top.cell_by_name["u_reg"];
    let alu_id = top.cell_by_name["u_alu"];

    // Fan-in from u_gate stopping at sequential boundary should include u_reg but stop before u_alu
    let cone_stop = design
        .build_cone_view(&ConeViewRequest {
            module_id: top_id,
            existing_cell_ids: vec![],
            seed_cell_ids: vec![gate_id],
            seed_port_ids: vec![],
            seed_net_ids: vec![],
            direction: ConeDirection::FanIn,
            depth: 5,
            stop_at_sequential: true,
            bit_filter: None,
            shortest_path: None,
            hidden_cell_ids: vec![],
            show_global_nets: false,
            max_nodes: None,
        })
        .unwrap();
    assert!(cone_stop.visible_cell_ids.contains(&gate_id));
    assert!(cone_stop.visible_cell_ids.contains(&reg_id));
    assert!(!cone_stop.visible_cell_ids.contains(&alu_id));

    // Fan-in without sequential stopping should traverse through u_reg to u_alu
    let cone_full = design
        .build_cone_view(&ConeViewRequest {
            module_id: top_id,
            existing_cell_ids: vec![],
            seed_cell_ids: vec![gate_id],
            seed_port_ids: vec![],
            seed_net_ids: vec![],
            direction: ConeDirection::FanIn,
            depth: 5,
            stop_at_sequential: false,
            bit_filter: None,
            shortest_path: None,
            hidden_cell_ids: vec![],
            show_global_nets: false,
            max_nodes: None,
        })
        .unwrap();
    assert!(cone_full.visible_cell_ids.contains(&alu_id));
}

#[test]
fn formats_constants_and_handles_50k_cell_stress_benchmark() {
    assert_eq!(
        format_const_bits(&[ConstBit::Zero, ConstBit::One, ConstBit::Zero, ConstBit::One]),
        "4'hA"
    );
    assert_eq!(
        format_const_bits(&[ConstBit::X, ConstBit::One]),
        "2'b1x"
    );

    // Synthesize a 50,000-cell flat netlist chain/tree in memory and benchmark parse, search, and cone speed
    let num_cells = 50_000usize;
    let mut json = String::with_capacity(num_cells * 160);
    json.push_str(r#"{"creator":"bench","modules":{"big":{"attributes":{"top":"1"},"ports":{"clk":{"direction":"input","bits":[2]},"in0":{"direction":"input","bits":[3]},"out0":{"direction":"output","bits":["#);
    json.push_str(&(num_cells + 3).to_string());
    json.push_str(r#"]}},"cells":{"#);
    for i in 0..num_cells {
        if i > 0 {
            json.push(',');
        }
        let in_bit = i + 3;
        let out_bit = i + 4;
        if i % 8 == 7 {
            json.push_str(&format!(
                r#""u_ff_{i}":{{"type":"$_DFF_P_","port_directions":{{"C":"input","D":"input","Q":"output"}},"connections":{{"C":[2],"D":[{in_bit}],"Q":[{out_bit}]}}}}"#
            ));
        } else {
            json.push_str(&format!(
                r#""u_g_{i}":{{"type":"$_AND_","port_directions":{{"A":"input","B":"input","Y":"output"}},"connections":{{"A":[{in_bit}],"B":["1"],"Y":[{out_bit}]}}}}"#
            ));
        }
    }
    json.push_str(r#"},"netnames":{"clk":{"hide_name":0,"bits":[2]}}}}}"#);

    let t0 = Instant::now();
    let design = Design::from_json_str(&json, Some("bench_50k.json".into()), 24).unwrap();
    let parse_ms = t0.elapsed().as_secs_f64() * 1000.0;
    assert_eq!(design.summary().total_cells, num_cells);
    assert!(parse_ms < 5000.0, "50k cell parse took {parse_ms:.1}ms");

    // Large module guard should trigger instead of trying to auto-layout 50k nodes in ELK
    let t1 = Instant::now();
    let guard_view = design
        .build_hierarchy_view(&HierarchyViewRequest {
            module_id: 0,
            expanded_paths: vec![],
            hidden_paths: vec![],
            show_global_nets: false,
            force_full_layout: false,
            use_fast_layout: false,
            auto_layout_limit: Some(1500),
        })
        .unwrap();
    assert!(guard_view.exceeds_auto_layout_limit);
    assert!(t1.elapsed().as_millis() < 50);

    // Search latency across 50k cells
    let t2 = Instant::now();
    let res = design
        .search(&SearchRequest {
            query: "u_ff_4999".into(),
            kind: SearchKind::Cell,
            module_id: None,
            limit: Some(20),
            use_regex: false,
        })
        .unwrap();
    let search_ms = t2.elapsed().as_secs_f64() * 1000.0;
    assert!(!res.hits.is_empty());
    assert!(search_ms < 250.0, "50k cell search took {search_ms:.1}ms");

    // Cone query latency on 50k cells
    let t3 = Instant::now();
    let cone = design
        .build_cone_view(&ConeViewRequest {
            module_id: 0,
            existing_cell_ids: vec![],
            seed_cell_ids: vec![25_000],
            seed_port_ids: vec![],
            seed_net_ids: vec![],
            direction: ConeDirection::Both,
            depth: 10,
            stop_at_sequential: true,
            bit_filter: None,
            shortest_path: None,
            hidden_cell_ids: vec![],
            show_global_nets: false,
            max_nodes: Some(200),
        })
        .unwrap();
    let cone_ms = t3.elapsed().as_secs_f64() * 1000.0;
    assert!(cone.visible_cell_count >= 2 && cone.visible_cell_count <= 20);
    assert!(cone_ms < 50.0, "50k cell cone took {cone_ms:.1}ms");

    // Design report latency on 50k cells
    let t4 = Instant::now();
    let report = design.build_design_report(None).unwrap();
    let report_ms = t4.elapsed().as_secs_f64() * 1000.0;
    assert_eq!(report.elaborated_leaf_cells, num_cells);
    assert!(report_ms < 1000.0, "50k cell report took {report_ms:.1}ms");
}

#[test]
fn parses_repository_sample_netlists() {
    let manifest_dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
    let samples_dir = manifest_dir.join("../../samples");

    let soc = Design::from_file(&samples_dir.join("soc_hierarchy.json"), 24)
        .expect("soc_hierarchy.json should parse");
    assert_eq!(soc.summary().module_count, 5);
    assert_eq!(soc.module(soc.default_top_module()).unwrap().name, "top");

    let gate = Design::from_file(&samples_dir.join("gate_mapped.json"), 24)
        .expect("gate_mapped.json should parse");
    assert_eq!(gate.summary().module_count, 1);
    assert_eq!(gate.summary().total_cells, 8);

    // Sky130 demo netlist: verify full cell classification, pin inference without port_directions,
    // power pin hiding, clean canvas labels, and full names preserved in Inspector
    let sky = Design::from_file(&samples_dir.join("sky130_demo.json"), 24)
        .expect("sky130_demo.json should parse");
    let top_id = sky.default_top_module();
    let top = sky.module(top_id).unwrap();

    let edff = &top.cells[top.cell_by_name["u_edff0"] as usize];
    assert_eq!(edff.symbol, SymbolKind::Dff);
    assert_eq!(edff.op_badge.as_deref(), Some("EDFF"));

    let sdff = &top.cells[top.cell_by_name["u_sdff0"] as usize];
    assert_eq!(sdff.symbol, SymbolKind::Dff);
    assert_eq!(sdff.op_badge.as_deref(), Some("SDFF"));

    let icg = &top.cells[top.cell_by_name["u_icg0"] as usize];
    assert_eq!(icg.symbol, SymbolKind::Latch);
    assert_eq!(icg.op_badge.as_deref(), Some("ICG"));

    let a21oi_id = top.cell_by_name["$abc$42$auto$blifparse.cc:386:parse_blif$101"];
    let a21oi_detail = sky.inspect_cell(top_id, a21oi_id).unwrap();
    // Property Inspector preserves full raw instance name & full Sky130 cell_type
    assert_eq!(a21oi_detail.name, "$abc$42$auto$blifparse.cc:386:parse_blif$101");
    assert_eq!(a21oi_detail.cell_type, "sky130_fd_sc_hd__a21oi_1");

    // Viewer node gets clean compact label & display_type, with VPWR/VGND hidden by default
    let view = sky
        .build_hierarchy_view(&HierarchyViewRequest {
            module_id: top_id,
            expanded_paths: vec![],
            hidden_paths: vec![],
            show_global_nets: false,
            force_full_layout: false,
            use_fast_layout: false,
            auto_layout_limit: None,
        })
        .unwrap();
    let a21oi_node = view
        .nodes
        .iter()
        .find(|n| n.cell_id == Some(a21oi_id))
        .expect("a21oi node in view");
    assert_eq!(a21oi_node.label, "A21OI_101");
    assert_eq!(a21oi_node.display_type, "a21oi_1");
    assert!(!a21oi_node.ports.iter().any(|p| p.name == "VPWR" || p.name == "VGND"));

    // Verify FF-bounded fan-in from u_sdff0 stops at u_edff0 (doesn't pass through to u_mux0)
    let cone = sky
        .build_cone_view(&ConeViewRequest {
            module_id: top_id,
            existing_cell_ids: vec![],
            seed_cell_ids: vec![sdff.id],
            seed_port_ids: vec![],
            seed_net_ids: vec![],
            direction: ConeDirection::FanIn,
            depth: 10,
            stop_at_sequential: true,
            bit_filter: None,
            shortest_path: None,
            hidden_cell_ids: vec![],
            show_global_nets: false,
            max_nodes: None,
        })
        .unwrap();
    assert!(cone.visible_cell_ids.contains(&edff.id));
    assert!(!cone.visible_cell_ids.contains(&top.cell_by_name["u_mux0"]));
}

#[test]
fn simplifies_yosys_auto_names_in_hierarchy_and_labels() {
    use inetview_core::symbols::clean_instance_label;

    assert_eq!(
        clean_instance_label("$add$/home/avik/design/counter.v:18$2", "$add", false, Some("+")),
        "ADD_2"
    );
    assert_eq!(
        clean_instance_label("$sub$/home/avik/design/counter.v:19$3", "$sub", false, Some("-")),
        "SUB_3"
    );
    assert_eq!(
        clean_instance_label("$procdff$15", "$dff", false, Some("DFF")),
        "DFF_15"
    );
    assert_eq!(
        clean_instance_label("$procmux$5", "$mux", false, Some("MUX")),
        "MUX_5"
    );

    let json = r#"{
      "creator": "Yosys 0.45",
      "modules": {
        "counter": {
          "attributes": { "top": "1" },
          "ports": {
            "clk": { "direction": "input", "bits": [2] },
            "q": { "direction": "output", "bits": [3] }
          },
          "cells": {
            "$add$/home/avik/design/counter.v:18$2": {
              "hide_name": 0,
              "type": "$add",
              "port_directions": { "A": "input", "B": "input", "Y": "output" },
              "connections": { "A": [3], "B": ["1"], "Y": [4] }
            },
            "$procdff$15": {
              "hide_name": 0,
              "type": "$dff",
              "port_directions": { "CLK": "input", "D": "input", "Q": "output" },
              "connections": { "CLK": [2], "D": [4], "Q": [3] }
            }
          },
          "netnames": {}
        }
      }
    }"#;

    let design = Design::from_json_str(json, None, 24).unwrap();
    let children = design.get_hierarchy_children(0, "", 100, 100).unwrap();
    let add_item = children
        .leaf_cells
        .iter()
        .find(|c| c.name == "$add$/home/avik/design/counter.v:18$2")
        .unwrap();
    assert_eq!(add_item.display_name, "ADD_2");
    assert_eq!(add_item.display_type, "add");
    assert_eq!(add_item.cell_type, "$add");

    let dff_item = children
        .leaf_cells
        .iter()
        .find(|c| c.name == "$procdff$15")
        .unwrap();
    assert_eq!(dff_item.display_name, "DFF_15");
    assert_eq!(dff_item.display_type, "dff");
}

#[test]
fn collects_all_nested_submodule_paths_deterministically() {
    let manifest_dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
    let soc = Design::from_file(&manifest_dir.join("../../samples/soc_hierarchy.json"), 24)
        .expect("soc_hierarchy.json should parse");
    let top_id = soc.default_top_module();
    let paths = soc.collect_submodule_paths(top_id, 256).unwrap();
    assert_eq!(
        paths,
        vec![
            "u_cpu".to_string(),
            "u_cpu/u_alu".to_string(),
            "u_cpu/u_regfile".to_string(),
            "u_uart".to_string(),
        ]
    );
}

#[test]
fn builds_design_report_for_hierarchy_sky130_and_diagnostics() {
    let manifest_dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
    let samples_dir = manifest_dir.join("../../samples");

    // 1. Hierarchical SoC report: alu (4) + regfile (1) + uart_tx (2) = 7 elaborated leaf cells
    let soc = Design::from_file(&samples_dir.join("soc_hierarchy.json"), 24).unwrap();
    let soc_rep = soc.build_design_report(None).unwrap();
    assert_eq!(soc_rep.top_module_name, "top");
    assert_eq!(soc_rep.unique_module_count, 5);
    assert_eq!(soc_rep.max_hierarchy_depth, 2);
    assert_eq!(soc_rep.elaborated_leaf_cells, 7);
    assert_eq!(soc_rep.elaborated_submodule_instances, 4);
    assert_eq!(soc_rep.sequential_cells, 2);
    assert_eq!(soc_rep.combinational_cells, 5);
    assert_eq!(soc_rep.top_io.input_ports, 5);
    assert_eq!(soc_rep.top_io.output_ports, 3);
    assert_eq!(soc_rep.top_io.input_bits, 12);
    assert_eq!(soc_rep.top_io.output_bits, 10);

    // 2. Sky130 flat report: 3 sequential (u_icg0, u_edff0, u_sdff0) + 5 combinational
    let sky = Design::from_file(&samples_dir.join("sky130_demo.json"), 24).unwrap();
    let sky_rep = sky.build_design_report(None).unwrap();
    assert_eq!(sky_rep.elaborated_leaf_cells, 8);
    assert_eq!(sky_rep.sequential_cells, 3);
    assert_eq!(sky_rep.combinational_cells, 5);
    assert!(sky_rep.top_comb_depth >= 2);
    assert!(!sky_rep.family_breakdown.is_empty());
    assert!(!sky_rep.cell_utilization.is_empty());

    // 3. Structural lint diagnostics: undriven, floating, multi-driver
    let lint_json = r#"{
      "creator": "lint-test",
      "modules": {
        "lint_top": {
          "attributes": { "top": "1" },
          "ports": {
            "a": { "direction": "input", "bits": [2] },
            "y": { "direction": "output", "bits": [3] }
          },
          "cells": {
            "g_undrv": {
              "type": "$_NOT_",
              "port_directions": { "A": "input", "Y": "output" },
              "connections": { "A": [10], "Y": [11] }
            },
            "g_drv1": {
              "type": "$_BUF_",
              "port_directions": { "A": "input", "Y": "output" },
              "connections": { "A": [2], "Y": [12] }
            },
            "g_drv2": {
              "type": "$_BUF_",
              "port_directions": { "A": "input", "Y": "output" },
              "connections": { "A": [2], "Y": [12] }
            },
            "g_out": {
              "type": "$_BUF_",
              "port_directions": { "A": "input", "Y": "output" },
              "connections": { "A": [12], "Y": [3] }
            }
          },
          "netnames": {
            "n_undriven": { "hide_name": 0, "bits": [10] },
            "n_floating": { "hide_name": 0, "bits": [11] },
            "n_multi": { "hide_name": 0, "bits": [12] }
          }
        }
      }
    }"#;
    let lint_design = Design::from_json_str(lint_json, None, 24).unwrap();
    let lint_rep = lint_design.build_design_report(None).unwrap();
    assert_eq!(lint_rep.diagnostics.undriven_total, 1);
    assert_eq!(lint_rep.diagnostics.floating_total, 1);
    assert_eq!(lint_rep.diagnostics.multi_driver_total, 1);
    assert_eq!(lint_rep.diagnostics.undriven_nets[0].name, "n_undriven");
    assert_eq!(lint_rep.diagnostics.floating_nets[0].name, "n_floating");
    assert_eq!(lint_rep.diagnostics.multi_driver_nets[0].name, "n_multi");
}
