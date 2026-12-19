import type { ElkExtendedEdge, ElkNode, ElkPort } from 'elkjs/lib/elk-api';
import type {
  Bounds,
  JunctionDot,
  LaidOutEdge,
  LaidOutGraph,
  LaidOutNode,
  LaidOutPort,
  Point,
  PortSide,
  ViewEdge,
  ViewGraph,
  ViewNode,
  ViewPort,
} from '../types/netlist';

const PORT_SIDE_TO_ELK: Record<PortSide, string> = {
  west: 'WEST',
  east: 'EAST',
  south: 'SOUTH',
  north: 'NORTH',
};

function isCompactGate(node: ViewNode): boolean {
  return (
    node.kind === 'cell' &&
    ['and', 'nand', 'or', 'nor', 'xor', 'xnor', 'not', 'buf'].includes(node.symbol) &&
    node.ports.length <= 5
  );
}

export function estimateNodeDimensions(node: ViewNode): { width: number; height: number } {
  if (node.kind === 'port') {
    const w = Math.max(76, Math.min(230, node.label.length * 7.2 + 30));
    return { width: w, height: 24 };
  }

  if (isCompactGate(node)) {
    const westCount = node.ports.filter((p) => p.side === 'west').length;
    const height = Math.max(38, westCount * 15 + 14);
    const width = node.symbol === 'not' || node.symbol === 'buf' ? 52 : 64;
    return { width, height };
  }

  if (node.symbol === 'mux' && node.ports.length <= 6) {
    const westCount = node.ports.filter((p) => p.side === 'west').length;
    const longestWest = node.ports
      .filter((p) => p.side === 'west')
      .reduce((m, p) => Math.max(m, p.name.length + (p.width > 1 ? 6 : 0)), 0);
    const longestEast = node.ports
      .filter((p) => p.side === 'east')
      .reduce((m, p) => Math.max(m, p.name.length + (p.width > 1 ? 6 : 0)), 0);
    const width = Math.max(84, (longestWest + longestEast) * 5.2 + 32);
    return { width, height: Math.max(54, westCount * 18 + 20) };
  }

  const westCount = node.ports.filter((p) => p.side === 'west').length;
  const eastCount = node.ports.filter((p) => p.side === 'east').length;
  const maxSide = Math.max(westCount, eastCount, 1);

  const longestWest = node.ports
    .filter((p) => p.side === 'west')
    .reduce((m, p) => Math.max(m, p.name.length + (p.width > 1 ? 6 : 0)), 0);
  const longestEast = node.ports
    .filter((p) => p.side === 'east')
    .reduce((m, p) => Math.max(m, p.name.length + (p.width > 1 ? 6 : 0)), 0);

  const headerChars = Math.max(node.label.length, node.display_type.length);
  const pinLabelWidth = (longestWest + longestEast) * 6.5 + 44;
  const titleWidth = headerChars * 7.2 + (node.kind === 'submodule' ? 52 : 34);
  const width = Math.max(108, Math.min(320, Math.max(pinLabelWidth, titleWidth)));

  const headerExtra = node.kind === 'submodule' ? 38 : 30;
  const height = Math.max(52, maxSide * 19 + headerExtra);
  return { width, height };
}

function buildElkPort(port: ViewPort, index: number): ElkPort {
  return {
    id: port.id,
    width: 1,
    height: 1,
    layoutOptions: {
      'elk.port.side': PORT_SIDE_TO_ELK[port.side],
      'elk.port.index': String(index),
    },
  };
}

function buildElkNode(node: ViewNode): ElkNode {
  const ports = node.ports.map((p, idx) => buildElkPort(p, idx));

  if (node.is_expanded && node.children.length > 0) {
    return {
      id: node.id,
      ports,
      children: node.children.map(buildElkNode),
      layoutOptions: {
        'elk.portConstraints': 'FIXED_ORDER',
        'elk.padding': '[top=42,left=76,bottom=26,right=64]',
        'elk.spacing.nodeNode': '28',
        'elk.layered.spacing.nodeNodeBetweenLayers': '64',
        'elk.spacing.portPort': '18',
        'elk.nodeSize.minimum': '(180, 100)',
      },
    };
  }

  const { width, height } = estimateNodeDimensions(node);
  return {
    id: node.id,
    width,
    height,
    ports,
    layoutOptions: {
      'elk.portConstraints': 'FIXED_ORDER',
      'elk.spacing.portPort': '14',
      'elk.portAlignment.default': 'CENTER',
    },
  };
}

function buildParentMap(
  nodes: ViewNode[],
  parentId: string,
  parentOf: Map<string, string>,
  expandedSet: Set<string>,
): void {
  for (const n of nodes) {
    parentOf.set(n.id, parentId);
    if (n.is_expanded && n.children.length > 0) {
      expandedSet.add(n.id);
      buildParentMap(n.children, n.id, parentOf, expandedSet);
    }
  }
}

function getAncestors(nodeId: string, parentOf: Map<string, string>): string[] {
  const chain: string[] = [];
  let cur: string | undefined = nodeId;
  while (cur) {
    chain.push(cur);
    cur = parentOf.get(cur);
  }
  chain.reverse(); // ['root', ..., nodeId]
  return chain;
}

/**
 * Finds the ELK container node that owns an edge between `sourceNode` and `targetNode`:
 * - If one endpoint is an expanded compound node and the other is strictly inside it,
 *   the edge is an internal boundary edge owned by that compound node.
 * - Otherwise it is owned by the lowest common ancestor strictly above both endpoints.
 */
function findEdgeContainer(
  sourceNode: string,
  targetNode: string,
  parentOf: Map<string, string>,
  expandedSet: Set<string>,
): string {
  const srcAnc = getAncestors(sourceNode, parentOf);
  const dstAnc = getAncestors(targetNode, parentOf);

  if (expandedSet.has(sourceNode) && dstAnc.includes(sourceNode)) {
    return sourceNode;
  }
  if (expandedSet.has(targetNode) && srcAnc.includes(targetNode)) {
    return targetNode;
  }

  let lca = 'root';
  const len = Math.min(srcAnc.length, dstAnc.length);
  for (let i = 0; i < len; i++) {
    if (srcAnc[i] === dstAnc[i]) {
      lca = srcAnc[i];
    } else {
      break;
    }
  }
  if (lca === sourceNode || lca === targetNode) {
    return parentOf.get(lca) ?? 'root';
  }
  return lca;
}

export function viewGraphToElk(view: ViewGraph): ElkNode {
  // Scale thoroughness smoothly so larger views finish quickly without starving UI
  const thoroughness =
    view.visible_cell_count > 700 ? '3' : view.visible_cell_count > 250 ? '5' : '7';

  const parentOf = new Map<string, string>();
  const expandedSet = new Set<string>();
  buildParentMap(view.nodes, 'root', parentOf, expandedSet);

  const root: ElkNode = {
    id: 'root',
    children: view.nodes.map(buildElkNode),
    edges: [],
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': 'RIGHT',
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
      'elk.layered.mergeEdges': 'true',
      'elk.layered.thoroughness': thoroughness,
      'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
      'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
      'elk.spacing.nodeNode': '32',
      'elk.layered.spacing.nodeNodeBetweenLayers': '72',
      'elk.spacing.edgeNode': '16',
      'elk.spacing.edgeEdge': '12',
      'elk.layered.spacing.edgeNodeBetweenLayers': '18',
      'elk.layered.spacing.edgeEdgeBetweenLayers': '12',
      'elk.padding': '[top=36,left=36,bottom=36,right=36]',
    },
  };

  // Index ELK nodes so every edge can be placed directly on its true owning container
  const elkNodeById = new Map<string, ElkNode>();
  const indexElk = (n: ElkNode) => {
    elkNodeById.set(n.id, n);
    for (const c of n.children ?? []) indexElk(c);
  };
  indexElk(root);

  for (const e of view.edges) {
    const ownerId = findEdgeContainer(e.source_node, e.target_node, parentOf, expandedSet);
    const owner = elkNodeById.get(ownerId) ?? root;
    if (!owner.edges) owner.edges = [];
    const elkEdge: ElkExtendedEdge = {
      id: e.id,
      sources: [e.source_port],
      targets: [e.target_port],
    };
    owner.edges.push(elkEdge);
  }

  return root;
}

function indexViewNodes(nodes: ViewNode[], map: Map<string, ViewNode>): void {
  for (const n of nodes) {
    map.set(n.id, n);
    if (n.children.length > 0) {
      indexViewNodes(n.children, map);
    }
  }
}

function computePointsBounds(points: Point[]): Bounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  if (!Number.isFinite(minX)) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }
  return { minX, minY, maxX, maxY };
}

function computeJunctionDots(edges: LaidOutEdge[]): JunctionDot[] {
  // Group interior/branch points by logicalNetId + snapped coordinate; points where >=3 segments meet get a junction dot
  const degreeMap = new Map<string, { x: number; y: number; logicalNetId: string; width: number; count: number }>();

  const bump = (x: number, y: number, logicalNetId: string, width: number, delta: number) => {
    const rx = Math.round(x * 2) / 2;
    const ry = Math.round(y * 2) / 2;
    const key = `${logicalNetId}|${rx}|${ry}`;
    const existing = degreeMap.get(key);
    if (existing) {
      existing.count += delta;
      existing.width = Math.max(existing.width, width);
    } else {
      degreeMap.set(key, { x: rx, y: ry, logicalNetId, width, count: delta });
    }
  };

  // Deduplicate identical segments per net first so merged overlapping trunks count cleanly
  const seenSegments = new Set<string>();
  for (const edge of edges) {
    const pts = edge.points;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const ax = Math.round(a.x * 2) / 2;
      const ay = Math.round(a.y * 2) / 2;
      const bx = Math.round(b.x * 2) / 2;
      const by = Math.round(b.y * 2) / 2;
      if (ax === bx && ay === by) continue;
      const segKey =
        ax < bx || (ax === bx && ay < by)
          ? `${edge.logicalNetId}|${ax},${ay}-${bx},${by}`
          : `${edge.logicalNetId}|${bx},${by}-${ax},${ay}`;
      if (seenSegments.has(segKey)) continue;
      seenSegments.add(segKey);
      bump(ax, ay, edge.logicalNetId, edge.width, 1);
      bump(bx, by, edge.logicalNetId, edge.width, 1);
    }
  }

  const dots: JunctionDot[] = [];
  for (const entry of degreeMap.values()) {
    if (entry.count >= 3) {
      dots.push({
        x: entry.x,
        y: entry.y,
        logicalNetId: entry.logicalNetId,
        width: entry.width,
      });
    }
  }
  return dots;
}

export function elkResultToLaidOutGraph(
  view: ViewGraph,
  elkRoot: ElkNode,
  layoutTimeMs: number,
): LaidOutGraph {
  const viewNodeById = new Map<string, ViewNode>();
  indexViewNodes(view.nodes, viewNodeById);

  const viewEdgeById = new Map<string, ViewEdge>();
  for (const e of view.edges) {
    viewEdgeById.set(e.id, e);
  }

  const nodes: LaidOutNode[] = [];
  const nodeById: Record<string, LaidOutNode> = {};
  const ports: LaidOutPort[] = [];
  const edges: LaidOutEdge[] = [];
  const containerOffsets = new Map<string, Point>();
  containerOffsets.set('root', { x: 0, y: 0 });

  const bounds: Bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const expandBounds = (x1: number, y1: number, x2: number, y2: number) => {
    if (x1 < bounds.minX) bounds.minX = x1;
    if (y1 < bounds.minY) bounds.minY = y1;
    if (x2 > bounds.maxX) bounds.maxX = x2;
    if (y2 > bounds.maxY) bounds.maxY = y2;
  };

  const collectedEdges: { containerId: string; elkEdge: ElkExtendedEdge }[] = [];

  const walkNode = (elkNode: ElkNode, offsetX: number, offsetY: number, depth: number) => {
    const absX = offsetX + (elkNode.x ?? 0);
    const absY = offsetY + (elkNode.y ?? 0);
    const width = elkNode.width ?? 100;
    const height = elkNode.height ?? 50;

    containerOffsets.set(elkNode.id, { x: absX, y: absY });

    const meta = viewNodeById.get(elkNode.id);
    if (meta) {
      const portMetaById = new Map(meta.ports.map((p) => [p.id, p]));
      const laidOutPorts: LaidOutPort[] = [];

      for (const ep of elkNode.ports ?? []) {
        const pm = portMetaById.get(ep.id);
        if (!pm) continue;
        const px = absX + (ep.x ?? 0);
        const py = absY + (ep.y ?? 0);
        const lp: LaidOutPort = {
          id: pm.id,
          nodeId: meta.id,
          name: pm.name,
          direction: pm.direction,
          side: pm.side,
          width: pm.width,
          x: px,
          y: py,
          constantValue: pm.constant_value,
          stubLabel: pm.stub_label,
          logicalNetId: pm.logical_net_id,
          netId: pm.net_id,
          isGlobal: pm.is_global,
        };
        laidOutPorts.push(lp);
        ports.push(lp);
      }

      const ln: LaidOutNode = {
        id: meta.id,
        label: meta.label,
        instancePath: meta.instance_path,
        moduleId: meta.module_id,
        cellId: meta.cell_id,
        portId: meta.port_id,
        submoduleId: meta.submodule_id,
        cellType: meta.cell_type,
        displayType: meta.display_type,
        kind: meta.kind,
        symbol: meta.symbol,
        category: meta.category,
        opBadge: meta.op_badge,
        isExpanded: meta.is_expanded,
        hideName: meta.hide_name,
        src: meta.src,
        depth,
        x: absX,
        y: absY,
        width,
        height,
        ports: laidOutPorts,
      };
      nodes.push(ln);
      nodeById[ln.id] = ln;
      expandBounds(absX, absY, absX + width, absY + height);
    }

    for (const child of elkNode.children ?? []) {
      walkNode(child, absX, absY, depth + 1);
    }

    for (const ee of elkNode.edges ?? []) {
      // ELK sets `ee.container` to the exact node whose coordinate system `ee.sections` use
      const explicitContainer = (ee as ElkExtendedEdge & { container?: string }).container;
      collectedEdges.push({
        containerId: explicitContainer ?? elkNode.id,
        elkEdge: ee,
      });
    }
  };

  walkNode(elkRoot, 0, 0, -1);

  // Convert all edge sections using the resolved container's absolute world offset
  for (const { containerId, elkEdge: ee } of collectedEdges) {
    const em = viewEdgeById.get(ee.id);
    if (!em) continue;
    const origin = containerOffsets.get(containerId) ?? { x: 0, y: 0 };
    const pts: Point[] = [];
    for (const section of ee.sections ?? []) {
      if (section.startPoint) {
        pts.push({ x: origin.x + section.startPoint.x, y: origin.y + section.startPoint.y });
      }
      for (const bp of section.bendPoints ?? []) {
        pts.push({ x: origin.x + bp.x, y: origin.y + bp.y });
      }
      if (section.endPoint) {
        pts.push({ x: origin.x + section.endPoint.x, y: origin.y + section.endPoint.y });
      }
    }
    if (pts.length < 2) continue;
    const eb = computePointsBounds(pts);
    expandBounds(eb.minX, eb.minY, eb.maxX, eb.maxY);

    edges.push({
      id: em.id,
      sourceNode: em.source_node,
      sourcePort: em.source_port,
      targetNode: em.target_node,
      targetPort: em.target_port,
      width: em.width,
      label: em.label,
      netName: em.net_name,
      moduleId: em.module_id,
      netId: em.net_id,
      logicalNetId: em.logical_net_id,
      isGlobal: em.is_global,
      points: pts,
      bounds: eb,
    });
  }

  if (!Number.isFinite(bounds.minX)) {
    bounds.minX = 0;
    bounds.minY = 0;
    bounds.maxX = 800;
    bounds.maxY = 600;
  }

  const junctions = computeJunctionDots(edges);
  return {
    nodes,
    nodeById,
    ports,
    edges,
    junctions,
    bounds,
    layoutTimeMs,
    engine: 'elk',
  };
}

/**
 * Converts a precomputed Rust fast-layout ViewGraph directly into a LaidOutGraph.
 */
export function precomputedViewToLaidOutGraph(view: ViewGraph, layoutTimeMs: number): LaidOutGraph {
  const nodes: LaidOutNode[] = [];
  const nodeById: Record<string, LaidOutNode> = {};
  const ports: LaidOutPort[] = [];
  const bounds: Bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };

  const expand = (x1: number, y1: number, x2: number, y2: number) => {
    if (x1 < bounds.minX) bounds.minX = x1;
    if (y1 < bounds.minY) bounds.minY = y1;
    if (x2 > bounds.maxX) bounds.maxX = x2;
    if (y2 > bounds.maxY) bounds.maxY = y2;
  };

  for (const n of view.nodes) {
    const r = n.precomputed ?? { x: 0, y: 0, width: 120, height: 50 };
    const west = n.ports.filter((p) => p.side === 'west');
    const east = n.ports.filter((p) => p.side === 'east');
    const south = n.ports.filter((p) => p.side === 'south' || p.side === 'north');

    const laidOutPorts: LaidOutPort[] = [];
    const placeSide = (list: ViewPort[], side: PortSide) => {
      list.forEach((p, idx) => {
        let px = r.x;
        let py = r.y + r.height / 2;
        if (side === 'west') {
          px = r.x;
          py = r.y + (r.height / (list.length + 1)) * (idx + 1);
        } else if (side === 'east') {
          px = r.x + r.width;
          py = r.y + (r.height / (list.length + 1)) * (idx + 1);
        } else {
          px = r.x + (r.width / (list.length + 1)) * (idx + 1);
          py = r.y + r.height;
        }
        const lp: LaidOutPort = {
          id: p.id,
          nodeId: n.id,
          name: p.name,
          direction: p.direction,
          side: p.side,
          width: p.width,
          x: px,
          y: py,
          constantValue: p.constant_value,
          stubLabel: p.stub_label,
          logicalNetId: p.logical_net_id,
          netId: p.net_id,
          isGlobal: p.is_global,
        };
        laidOutPorts.push(lp);
        ports.push(lp);
      });
    };

    placeSide(west, 'west');
    placeSide(east, 'east');
    placeSide(south, 'south');

    const ln: LaidOutNode = {
      id: n.id,
      label: n.label,
      instancePath: n.instance_path,
      moduleId: n.module_id,
      cellId: n.cell_id,
      portId: n.port_id,
      submoduleId: n.submodule_id,
      cellType: n.cell_type,
      displayType: n.display_type,
      kind: n.kind,
      symbol: n.symbol,
      category: n.category,
      opBadge: n.op_badge,
      isExpanded: n.is_expanded,
      hideName: n.hide_name,
      src: n.src,
      depth: 0,
      x: r.x,
      y: r.y,
      width: r.width,
      height: r.height,
      ports: laidOutPorts,
    };
    nodes.push(ln);
    nodeById[ln.id] = ln;
    expand(r.x, r.y, r.x + r.width, r.y + r.height);
  }

  const edges: LaidOutEdge[] = [];
  for (const e of view.edges) {
    if (!e.sections || e.sections.length < 2) continue;
    const eb = computePointsBounds(e.sections);
    expand(eb.minX, eb.minY, eb.maxX, eb.maxY);
    edges.push({
      id: e.id,
      sourceNode: e.source_node,
      sourcePort: e.source_port,
      targetNode: e.target_node,
      targetPort: e.target_port,
      width: e.width,
      label: e.label,
      netName: e.net_name,
      moduleId: e.module_id,
      netId: e.net_id,
      logicalNetId: e.logical_net_id,
      isGlobal: e.is_global,
      points: e.sections,
      bounds: eb,
    });
  }

  if (!Number.isFinite(bounds.minX)) {
    bounds.minX = 0;
    bounds.minY = 0;
    bounds.maxX = 800;
    bounds.maxY = 600;
  }

  return {
    nodes,
    nodeById,
    ports,
    edges,
    junctions: computeJunctionDots(edges),
    bounds,
    layoutTimeMs,
    engine: 'rust-fast',
  };
}
