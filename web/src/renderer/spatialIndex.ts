import RBush from 'rbush';
import type {
  Bounds,
  LaidOutEdge,
  LaidOutGraph,
  LaidOutNode,
  LaidOutPort,
} from '../types/netlist';

export interface NodeBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  node: LaidOutNode;
}

export interface PortBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  port: LaidOutPort;
}

export interface EdgeSegmentBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  edge: LaidOutEdge;
}

export type HitTarget =
  | { kind: 'expand_toggle'; node: LaidOutNode }
  | { kind: 'port'; port: LaidOutPort; node: LaidOutNode }
  | { kind: 'edge'; edge: LaidOutEdge }
  | { kind: 'node'; node: LaidOutNode }
  | null;

export function getExpandToggleRect(node: LaidOutNode): Bounds | null {
  if (node.kind !== 'submodule') return null;
  const size = 16;
  const minX = node.x + node.width - size - 6;
  const minY = node.y + 6;
  return { minX, minY, maxX: minX + size, maxY: minY + size };
}

export class SchematicSpatialIndex {
  private nodeTree = new RBush<NodeBox>();
  private portTree = new RBush<PortBox>();
  private segmentTree = new RBush<EdgeSegmentBox>();
  private nodeById: Record<string, LaidOutNode> = {};

  constructor(graph: LaidOutGraph) {
    this.nodeById = graph.nodeById;

    const nodeItems: NodeBox[] = graph.nodes.map((node) => ({
      minX: node.x,
      minY: node.y,
      maxX: node.x + node.width,
      maxY: node.y + node.height,
      node,
    }));
    this.nodeTree.load(nodeItems);

    const portPad = 7;
    const portItems: PortBox[] = graph.ports.map((port) => ({
      minX: port.x - portPad,
      minY: port.y - portPad,
      maxX: port.x + portPad,
      maxY: port.y + portPad,
      port,
    }));
    this.portTree.load(portItems);

    const segItems: EdgeSegmentBox[] = [];
    for (const edge of graph.edges) {
      const pts = edge.points;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        segItems.push({
          minX: Math.min(a.x, b.x),
          minY: Math.min(a.y, b.y),
          maxX: Math.max(a.x, b.x),
          maxY: Math.max(a.y, b.y),
          x1: a.x,
          y1: a.y,
          x2: b.x,
          y2: b.y,
          edge,
        });
      }
    }
    this.segmentTree.load(segItems);
  }

  public queryNodes(viewport: Bounds): LaidOutNode[] {
    const boxes = this.nodeTree.search(viewport);
    // Draw outer compound containers before inner children (ascending depth)
    boxes.sort((a, b) => a.node.depth - b.node.depth);
    return boxes.map((b) => b.node);
  }

  public queryEdges(viewport: Bounds): LaidOutEdge[] {
    const segs = this.segmentTree.search(viewport);
    const seen = new Set<string>();
    const out: LaidOutEdge[] = [];
    for (const s of segs) {
      if (!seen.has(s.edge.id)) {
        seen.add(s.edge.id);
        out.push(s.edge);
      }
    }
    return out;
  }

  public queryNodesInMarquee(box: Bounds): LaidOutNode[] {
    return this.nodeTree
      .search(box)
      .filter((item) => !item.node.isExpanded)
      .map((item) => item.node);
  }

  public hitTest(worldX: number, worldY: number, zoom: number): HitTarget {
    const tol = Math.max(5, 8 / Math.max(zoom, 0.15));

    // 1. Check submodule expand/collapse [+] / [-] toggle first (deepest node wins)
    const nodeHits = this.nodeTree
      .search({ minX: worldX - 2, minY: worldY - 2, maxX: worldX + 2, maxY: worldY + 2 })
      .sort((a, b) => b.node.depth - a.node.depth);

    for (const hit of nodeHits) {
      const toggle = getExpandToggleRect(hit.node);
      if (
        toggle &&
        worldX >= toggle.minX - 2 &&
        worldX <= toggle.maxX + 2 &&
        worldY >= toggle.minY - 2 &&
        worldY <= toggle.maxY + 2
      ) {
        return { kind: 'expand_toggle', node: hit.node };
      }
    }

    // 2. Check pins (when zoomed enough to interact with pins)
    if (zoom >= 0.25) {
      const portHits = this.portTree.search({
        minX: worldX - tol * 0.7,
        minY: worldY - tol * 0.7,
        maxX: worldX + tol * 0.7,
        maxY: worldY + tol * 0.7,
      });
      let bestPort: LaidOutPort | null = null;
      let bestDist = tol;
      for (const ph of portHits) {
        const d = Math.hypot(worldX - ph.port.x, worldY - ph.port.y);
        if (d < bestDist) {
          bestDist = d;
          bestPort = ph.port;
        }
      }
      if (bestPort && this.nodeById[bestPort.nodeId]) {
        return { kind: 'port', port: bestPort, node: this.nodeById[bestPort.nodeId] };
      }
    }

    // 3. Check non-expanded leaf/cell nodes BEFORE edges, but allow clicking edges inside expanded containers
    const leafHit = nodeHits.find((h) => !h.node.isExpanded);
    if (leafHit) {
      return { kind: 'node', node: leafHit.node };
    }

    // 4. Check wire segments
    const segHits = this.segmentTree.search({
      minX: worldX - tol,
      minY: worldY - tol,
      maxX: worldX + tol,
      maxY: worldY + tol,
    });
    let bestEdge: LaidOutEdge | null = null;
    let bestEdgeDist = tol;
    for (const seg of segHits) {
      const d = pointToSegmentDist(worldX, worldY, seg.x1, seg.y1, seg.x2, seg.y2);
      if (d < bestEdgeDist) {
        bestEdgeDist = d;
        bestEdge = seg.edge;
      }
    }
    if (bestEdge) {
      return { kind: 'edge', edge: bestEdge };
    }

    // 5. Expanded module container header / border hit
    if (nodeHits.length > 0) {
      return { kind: 'node', node: nodeHits[0].node };
    }

    return null;
  }
}

function pointToSegmentDist(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}
