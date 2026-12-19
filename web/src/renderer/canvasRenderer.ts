import type {
  Bounds,
  LaidOutEdge,
  LaidOutGraph,
  LaidOutNode,
  Point,
} from '../types/netlist';
import type { SchematicSpatialIndex } from './spatialIndex';
import {
  DARK_PALETTE,
  drawNode,
  drawNodeStubOverlays,
  drawNodeTopTextOverlays,
  formatBitRange,
  type LodLevel,
  type Palette,
} from './symbols';

export interface Camera {
  x: number; // world X at viewport top-left
  y: number; // world Y at viewport top-left
  zoom: number;
}

export interface RenderState {
  selectedNodeIds: Set<string>;
  highlightedNetId: string | null;
  hoveredNodeId: string | null;
  hoveredEdgeId: string | null;
  showNetLabels: boolean;
  marqueeWorld: Bounds | null;
}

export function getLodLevel(zoom: number): LodLevel {
  if (zoom >= 0.45) return 'high';
  if (zoom >= 0.15) return 'medium';
  return 'overview';
}

export function screenToWorld(camera: Camera, sx: number, sy: number): Point {
  return {
    x: camera.x + sx / camera.zoom,
    y: camera.y + sy / camera.zoom,
  };
}

export function worldToScreen(camera: Camera, wx: number, wy: number): Point {
  return {
    x: (wx - camera.x) * camera.zoom,
    y: (wy - camera.y) * camera.zoom,
  };
}

export function getViewportWorldBounds(camera: Camera, width: number, height: number): Bounds {
  const pad = 80 / Math.max(camera.zoom, 0.05);
  return {
    minX: camera.x - pad,
    minY: camera.y - pad,
    maxX: camera.x + width / camera.zoom + pad,
    maxY: camera.y + height / camera.zoom + pad,
  };
}

export function computeFitCamera(
  bounds: Bounds,
  viewportW: number,
  viewportH: number,
  paddingPx = 56,
): Camera {
  const bw = Math.max(100, bounds.maxX - bounds.minX);
  const bh = Math.max(80, bounds.maxY - bounds.minY);
  const availW = Math.max(120, viewportW - paddingPx * 2);
  const availH = Math.max(120, viewportH - paddingPx * 2);
  const zoom = Math.max(0.03, Math.min(2.2, Math.min(availW / bw, availH / bh)));
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  return {
    zoom,
    x: cx - viewportW / (2 * zoom),
    y: cy - viewportH / (2 * zoom),
  };
}

export function renderSchematic(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  dpr: number,
  graph: LaidOutGraph,
  index: SchematicSpatialIndex,
  camera: Camera,
  state: RenderState,
  palette: Palette = DARK_PALETTE,
): { drawnNodes: number; drawnEdges: number; lod: LodLevel } {
  const lod = getLodLevel(camera.zoom);

  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Background fill (VS Code Dark+ #1e1e1e)
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, width, height);

  // Subtle dot grid at medium/high zoom
  if (camera.zoom >= 0.35) {
    drawGrid(ctx, width, height, camera, palette);
  }

  // World transform
  ctx.scale(camera.zoom, camera.zoom);
  ctx.translate(-camera.x, -camera.y);

  const viewport = getViewportWorldBounds(camera, width, height);
  const visibleNodes = index.queryNodes(viewport);
  const visibleEdges = index.queryEdges(viewport);

  // 1. Expanded compound containers behind wires & inner cells
  for (const node of visibleNodes) {
    if (node.isExpanded) {
      drawNode(
        ctx,
        node,
        lod,
        state.selectedNodeIds.has(node.id),
        state.hoveredNodeId === node.id,
        state.highlightedNetId,
        palette,
      );
    }
  }

  // 2. Non-highlighted wire geometry (polylines only — labels are drawn in final Pass 6)
  const hasHighlight = state.highlightedNetId !== null;
  const regularEdges: LaidOutEdge[] = [];
  const highlightedEdges: LaidOutEdge[] = [];

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const edge of visibleEdges) {
    if (
      (hasHighlight && edge.logicalNetId === state.highlightedNetId) ||
      state.hoveredEdgeId === edge.id
    ) {
      highlightedEdges.push(edge);
      continue;
    }
    regularEdges.push(edge);
    drawEdgeWire(ctx, edge, lod, hasHighlight, false, false, palette);
  }

  // 3. Non-highlighted junction dots
  if (lod !== 'overview') {
    for (const dot of graph.junctions) {
      if (
        dot.x < viewport.minX ||
        dot.x > viewport.maxX ||
        dot.y < viewport.minY ||
        dot.y > viewport.maxY
      ) {
        continue;
      }
      if (hasHighlight && dot.logicalNetId === state.highlightedNetId) continue;
      ctx.beginPath();
      ctx.arc(dot.x, dot.y, dot.width > 1 ? 3.2 : 2.3, 0, Math.PI * 2);
      ctx.fillStyle = hasHighlight
        ? palette.wireDim
        : dot.width > 1
          ? palette.wireBus
          : palette.wire;
      ctx.fill();
    }
  }

  // 4. Leaf cells, gates, collapsed submodules, and ports
  for (const node of visibleNodes) {
    if (!node.isExpanded) {
      drawNode(
        ctx,
        node,
        lod,
        state.selectedNodeIds.has(node.id),
        state.hoveredNodeId === node.id,
        state.highlightedNetId,
        palette,
      );
    }
  }

  // 5. Foreground highlight pass: highlighted & hovered wire geometry + junction dots
  for (const edge of highlightedEdges) {
    const isSelectedNet = hasHighlight && edge.logicalNetId === state.highlightedNetId;
    const isHovered = state.hoveredEdgeId === edge.id;
    drawEdgeWire(ctx, edge, lod, false, isSelectedNet, isHovered, palette);
  }

  if (hasHighlight && lod !== 'overview') {
    for (const dot of graph.junctions) {
      if (dot.logicalNetId !== state.highlightedNetId) continue;
      if (
        dot.x < viewport.minX ||
        dot.x > viewport.maxX ||
        dot.y < viewport.minY ||
        dot.y > viewport.maxY
      ) {
        continue;
      }
      ctx.beginPath();
      ctx.arc(dot.x, dot.y, dot.width > 1 ? 4.2 : 3.2, 0, Math.PI * 2);
      ctx.fillStyle = palette.wireHighlight;
      ctx.fill();
    }
  }

  // 6. Topmost overlay pass: pin stub/constant badges, submodule/gate text & collision-aware wire labels!
  if (lod === 'high') {
    const occupied: Bounds[] = [];
    for (const node of visibleNodes) {
      drawNodeStubOverlays(ctx, node, state.highlightedNetId, palette, occupied);
      drawNodeTopTextOverlays(ctx, node, state.highlightedNetId, palette, occupied);
    }

    for (const edge of highlightedEdges) {
      const isSelectedNet = hasHighlight && edge.logicalNetId === state.highlightedNetId;
      drawEdgeOverlay(ctx, edge, false, isSelectedNet, true, palette, occupied);
    }

    for (const edge of regularEdges) {
      drawEdgeOverlay(ctx, edge, hasHighlight, false, state.showNetLabels, palette, occupied);
    }
  }

  // 7. Marquee selection box
  if (state.marqueeWorld) {
    const m = state.marqueeWorld;
    ctx.fillStyle = 'rgba(0, 127, 212, 0.18)';
    ctx.strokeStyle = '#007fd4';
    ctx.lineWidth = 1.2 / camera.zoom;
    ctx.fillRect(m.minX, m.minY, m.maxX - m.minX, m.maxY - m.minY);
    ctx.strokeRect(m.minX, m.minY, m.maxX - m.minX, m.maxY - m.minY);
  }

  ctx.restore();
  return {
    drawnNodes: visibleNodes.length,
    drawnEdges: visibleEdges.length,
    lod,
  };
}

function drawGrid(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  camera: Camera,
  palette: Palette,
): void {
  const step = camera.zoom < 0.7 ? 48 : 24;
  const startX = Math.floor(camera.x / step) * step;
  const startY = Math.floor(camera.y / step) * step;
  const endX = camera.x + width / camera.zoom;
  const endY = camera.y + height / camera.zoom;

  ctx.fillStyle = palette.gridDot;
  for (let wx = startX; wx <= endX; wx += step) {
    const sx = (wx - camera.x) * camera.zoom;
    for (let wy = startY; wy <= endY; wy += step) {
      const sy = (wy - camera.y) * camera.zoom;
      ctx.fillRect(sx, sy, 1.2, 1.2);
    }
  }
}

function drawEdgeWire(
  ctx: CanvasRenderingContext2D,
  edge: LaidOutEdge,
  lod: LodLevel,
  dimmed: boolean,
  highlighted: boolean,
  hovered: boolean,
  palette: Palette,
): void {
  const pts = edge.points;
  if (pts.length < 2) return;

  const isBus = edge.width > 1;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }

  if (highlighted) {
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 204, 0, 0.28)';
    ctx.lineWidth = isBus ? 7 : 5;
    ctx.stroke();
    ctx.restore();
  }

  ctx.strokeStyle = highlighted
    ? palette.wireHighlight
    : hovered
      ? palette.wireHover
      : dimmed
        ? palette.wireDim
        : isBus
          ? palette.wireBus
          : palette.wire;

  ctx.lineWidth = highlighted
    ? isBus
      ? 3.0
      : 2.2
    : isBus
      ? lod === 'overview'
        ? 2.0
        : 2.2
      : 1.2;

  ctx.stroke();
}

function rectsOverlap(a: Bounds, b: Bounds, margin = 2): boolean {
  return (
    a.minX - margin < b.maxX &&
    a.maxX + margin > b.minX &&
    a.minY - margin < b.maxY &&
    a.maxY + margin > b.minY
  );
}

function drawEdgeOverlay(
  ctx: CanvasRenderingContext2D,
  edge: LaidOutEdge,
  dimmed: boolean,
  highlighted: boolean,
  showLabel: boolean,
  palette: Palette,
  occupied: Bounds[],
): void {
  const pts = edge.points;
  if (pts.length < 2) return;

  const seg = findLongestSegment(pts);
  if (!seg) return;
  const isBus = edge.width > 1;
  const mx = (seg.a.x + seg.b.x) / 2;
  const my = (seg.a.y + seg.b.y) / 2;

  if (isBus && seg.length >= 22) {
    ctx.beginPath();
    ctx.moveTo(mx - 3.5, my + 3.5);
    ctx.lineTo(mx + 3.5, my - 3.5);
    ctx.strokeStyle = highlighted ? palette.wireHighlight : dimmed ? palette.wireDim : palette.wireBus;
    ctx.lineWidth = 1.3;
    ctx.stroke();

    if (!showLabel && !highlighted && !dimmed && seg.length >= 40) {
      const rangeTxt = formatBitRange(edge.width);
      ctx.font = '600 7.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      const tw = ctx.measureText(rangeTxt).width;
      const pillW = tw + 4;
      const pillH = 10;
      const pillRect: Bounds = {
        minX: mx - pillW / 2,
        minY: my - 13,
        maxX: mx + pillW / 2,
        maxY: my - 13 + pillH,
      };
      if (!occupied.some((b) => rectsOverlap(pillRect, b))) {
        ctx.fillStyle = 'rgba(30, 30, 30, 0.92)';
        ctx.fillRect(pillRect.minX, pillRect.minY, pillW, pillH);
        ctx.fillStyle = palette.wireBus;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(rangeTxt, mx, pillRect.minY + pillH / 2 + 0.3);
        occupied.push(pillRect);
      }
    }
  }

  if ((showLabel || highlighted) && seg.length >= 36 && !dimmed) {
    const txt = edge.label.length > 26 ? `${edge.label.slice(0, 25)}…` : edge.label;
    ctx.font = '600 7.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    const tw = ctx.measureText(txt).width;
    const pillW = tw + 6;
    const pillH = 11;
    const pillRect: Bounds = {
      minX: mx - pillW / 2,
      minY: my - 14,
      maxX: mx + pillW / 2,
      maxY: my - 14 + pillH,
    };

    if (highlighted || !occupied.some((b) => rectsOverlap(pillRect, b))) {
      ctx.fillStyle = highlighted ? '#2d2814' : '#252526';
      ctx.fillRect(pillRect.minX, pillRect.minY, pillW, pillH);
      ctx.strokeStyle = highlighted ? palette.wireHighlight : '#3e3e42';
      ctx.lineWidth = 0.8;
      ctx.strokeRect(pillRect.minX, pillRect.minY, pillW, pillH);

      ctx.fillStyle = highlighted ? palette.wireHighlight : isBus ? palette.wireBus : palette.textPrimary;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, mx, pillRect.minY + pillH / 2 + 0.3);
      occupied.push(pillRect);
    }
  }
}

function findLongestSegment(
  pts: Point[],
): { a: Point; b: Point; length: number } | null {
  let best: { a: Point; b: Point; length: number } | null = null;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const isHoriz = Math.abs(a.y - b.y) < 1;
    const score = len * (isHoriz ? 1.25 : 1.0);
    const bestScore = best
      ? best.length * (Math.abs(best.a.y - best.b.y) < 1 ? 1.25 : 1.0)
      : -1;
    if (score > bestScore) {
      best = { a, b, length: len };
    }
  }
  return best;
}

export function focusNodeCamera(
  node: LaidOutNode,
  viewportW: number,
  viewportH: number,
): Camera {
  const padBounds: Bounds = {
    minX: node.x - 120,
    minY: node.y - 90,
    maxX: node.x + node.width + 120,
    maxY: node.y + node.height + 90,
  };
  const cam = computeFitCamera(padBounds, viewportW, viewportH, 40);
  cam.zoom = Math.min(cam.zoom, 1.35);
  const cx = node.x + node.width / 2;
  const cy = node.y + node.height / 2;
  cam.x = cx - viewportW / (2 * cam.zoom);
  cam.y = cy - viewportH / (2 * cam.zoom);
  return cam;
}
