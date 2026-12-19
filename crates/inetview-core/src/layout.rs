use crate::view::{PrecomputedPoint, PrecomputedRect, ViewGraph, ViewNode, ViewNodeKind};
use ahash::AHashMap;
use std::collections::VecDeque;

/// Fast native Rust topological layered orthogonal layout used as a fallback when explicitly
/// laying out large flat modules (>1,500 visible nodes) where JS `elkjs` would be slow.
pub fn compute_fast_layout(graph: &mut ViewGraph) {
    let n = graph.nodes.len();
    if n == 0 {
        return;
    }

    let mut id_to_idx: AHashMap<String, usize> = AHashMap::with_capacity(n);
    for (idx, node) in graph.nodes.iter().enumerate() {
        id_to_idx.insert(node.id.clone(), idx);
    }

    // Build DAG adjacency + in-degrees
    let mut adj: Vec<Vec<usize>> = vec![Vec::new(); n];
    let mut rev: Vec<Vec<usize>> = vec![Vec::new(); n];
    let mut in_deg: Vec<usize> = vec![0; n];

    for edge in &graph.edges {
        let (Some(&u), Some(&v)) = (
            id_to_idx.get(&edge.source_node),
            id_to_idx.get(&edge.target_node),
        ) else {
            continue;
        };
        if u != v {
            adj[u].push(v);
            rev[v].push(u);
            in_deg[v] += 1;
        }
    }

    // Kahn's algorithm for longest-path rank assignment (breaks cycles gracefully)
    let mut rank: Vec<usize> = vec![0; n];
    let mut queue: VecDeque<usize> = VecDeque::new();
    let mut visited = vec![false; n];

    for i in 0..n {
        if in_deg[i] == 0 {
            queue.push_back(i);
        }
    }

    let mut processed = 0usize;
    while let Some(u) = queue.pop_front() {
        if visited[u] {
            continue;
        }
        visited[u] = true;
        processed += 1;
        let next_rank = rank[u] + 1;
        for &v in &adj[u] {
            if next_rank > rank[v] {
                rank[v] = next_rank;
            }
            in_deg[v] = in_deg[v].saturating_sub(1);
            if in_deg[v] == 0 {
                queue.push_back(v);
            }
        }
    }

    // Place any cycle participants after their predecessors
    if processed < n {
        for u in 0..n {
            if !visited[u] {
                let pred_max = rev[u].iter().map(|&p| rank[p]).max().unwrap_or(0);
                rank[u] = pred_max + 1;
            }
        }
    }

    // Push input ports to rank 0 and output ports to max_rank + 1
    let max_rank = rank.iter().copied().max().unwrap_or(0);
    for (i, node) in graph.nodes.iter().enumerate() {
        if node.kind == ViewNodeKind::Port {
            if node.cell_type == "input" {
                rank[i] = 0;
            } else if node.cell_type == "output" {
                rank[i] = max_rank + 1;
            }
        }
    }

    let final_max_rank = rank.iter().copied().max().unwrap_or(0);
    let mut layers: Vec<Vec<usize>> = vec![Vec::new(); final_max_rank + 1];
    for (i, &r) in rank.iter().enumerate() {
        layers[r].push(i);
    }

    // Two-pass barycenter ordering to reduce wire crossings
    let mut order_in_layer: Vec<f64> = vec![0.0; n];
    for layer in &layers {
        for (pos, &idx) in layer.iter().enumerate() {
            order_in_layer[idx] = pos as f64;
        }
    }
    for _ in 0..2 {
        for r in 1..layers.len() {
            layers[r].sort_by(|&a, &b| {
                let ba = barycenter(&rev[a], &order_in_layer);
                let bb = barycenter(&rev[b], &order_in_layer);
                ba.partial_cmp(&bb).unwrap_or(std::cmp::Ordering::Equal)
            });
            for (pos, &idx) in layers[r].iter().enumerate() {
                order_in_layer[idx] = pos as f64;
            }
        }
    }

    // Assign coordinates per layer with generous horizontal channels
    let mut x_cursor = 40.0;
    let h_gap = 120.0;
    let v_gap = 28.0;

    for layer in &layers {
        if layer.is_empty() {
            continue;
        }
        let mut max_w: f64 = 0.0;
        let mut y_cursor = 40.0;

        for &idx in layer {
            let (w, h) = estimate_node_size(&graph.nodes[idx]);
            max_w = max_w.max(w);
            graph.nodes[idx].precomputed = Some(PrecomputedRect {
                x: x_cursor,
                y: y_cursor,
                width: w,
                height: h,
            });
            y_cursor += h + v_gap;
        }

        x_cursor += max_w + h_gap;
    }

    // Compute clean 3-segment Manhattan orthogonal paths for every edge
    let mut channel_slot: AHashMap<usize, usize> = AHashMap::new();
    for edge in &mut graph.edges {
        let (Some(&u), Some(&v)) = (
            id_to_idx.get(&edge.source_node),
            id_to_idx.get(&edge.target_node),
        ) else {
            continue;
        };
        let (Some(su), Some(sv)) = (
            graph.nodes[u].precomputed.as_ref(),
            graph.nodes[v].precomputed.as_ref(),
        ) else {
            continue;
        };

        let sy = port_y(&graph.nodes[u], &edge.source_port, su);
        let ty = port_y(&graph.nodes[v], &edge.target_port, sv);
        let sx = su.x + su.width;
        let tx = sv.x;

        let slot = channel_slot.entry(rank[u]).or_insert(0);
        let offset = ((*slot % 14) as f64 - 7.0) * 5.0;
        *slot += 1;

        if tx >= sx + 12.0 {
            let mid_x = (sx + tx) * 0.5 + offset;
            edge.sections = Some(vec![
                PrecomputedPoint { x: sx, y: sy },
                PrecomputedPoint { x: mid_x, y: sy },
                PrecomputedPoint { x: mid_x, y: ty },
                PrecomputedPoint { x: tx, y: ty },
            ]);
        } else {
            // Feedback / back-edge: route cleanly around
            let out_x = sx + 22.0 + offset.abs();
            let in_x = tx - 22.0 - offset.abs();
            let detour_y = sy.min(ty) - 24.0 - offset.abs();
            edge.sections = Some(vec![
                PrecomputedPoint { x: sx, y: sy },
                PrecomputedPoint { x: out_x, y: sy },
                PrecomputedPoint {
                    x: out_x,
                    y: detour_y,
                },
                PrecomputedPoint {
                    x: in_x,
                    y: detour_y,
                },
                PrecomputedPoint { x: in_x, y: ty },
                PrecomputedPoint { x: tx, y: ty },
            ]);
        }
    }
}

fn barycenter(neighbors: &[usize], order: &[f64]) -> f64 {
    if neighbors.is_empty() {
        return f64::MAX * 0.5;
    }
    let sum: f64 = neighbors.iter().map(|&n| order[n]).sum();
    sum / (neighbors.len() as f64)
}

fn estimate_node_size(node: &ViewNode) -> (f64, f64) {
    if node.kind == ViewNodeKind::Port {
        let w = (node.label.len() as f64 * 7.2 + 28.0).clamp(68.0, 220.0);
        return (w, 26.0);
    }
    let west = node
        .ports
        .iter()
        .filter(|p| matches!(p.side, crate::view::PortSide::West))
        .count();
    let east = node
        .ports
        .iter()
        .filter(|p| matches!(p.side, crate::view::PortSide::East))
        .count();
    let rows = west.max(east).max(1);
    let h = (rows as f64 * 18.0 + 30.0).max(46.0);
    let label_w = node.label.len().max(node.display_type.len()) as f64 * 7.0 + 48.0;
    let w = label_w.clamp(92.0, 240.0);
    (w, h)
}

fn port_y(node: &ViewNode, port_id: &str, rect: &PrecomputedRect) -> f64 {
    if node.kind == ViewNodeKind::Port {
        return rect.y + rect.height * 0.5;
    }
    let side = node
        .ports
        .iter()
        .find(|p| p.id == port_id)
        .map(|p| p.side);
    let Some(side) = side else {
        return rect.y + rect.height * 0.5;
    };
    let same_side: Vec<&str> = node
        .ports
        .iter()
        .filter(|p| p.side == side)
        .map(|p| p.id.as_str())
        .collect();
    let idx = same_side.iter().position(|&id| id == port_id).unwrap_or(0);
    let step = rect.height / (same_side.len() as f64 + 1.0);
    rect.y + step * (idx as f64 + 1.0)
}
