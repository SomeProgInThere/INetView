import type { Bounds, CellCategory, LaidOutNode, LaidOutPort } from '../types/netlist';
import { getExpandToggleRect } from './spatialIndex';

export type LodLevel = 'high' | 'medium' | 'overview';

export interface SymbolColors {
  fill: string;
  stroke: string;
  header: string;
  badge: string;
}

export interface Palette {
  bg: string;
  gridDot: string;
  wire: string;
  wireBus: string;
  wireDim: string;
  wireHighlight: string;
  wireHover: string;
  pinDot: string;
  pinText: string;
  textPrimary: string;
  textMuted: string;
  constBg: string;
  constBorder: string;
  constText: string;
  stubBg: string;
  stubBorder: string;
  stubText: string;
  selectionStroke: string;
  familyColors: Record<CellCategory, SymbolColors>;
}

/** Authentic VS Code Dark+ schematic palette colored by logic family */
export const DARK_PALETTE: Palette = {
  bg: '#1e1e1e',
  gridDot: '#2d2d30',
  wire: '#858585',
  wireBus: '#5d8aa8',
  wireDim: 'rgba(133, 133, 133, 0.22)',
  wireHighlight: '#ffcc00',
  wireHover: '#4fc1ff',
  pinDot: '#9e9e9e',
  pinText: '#a6a6a6',
  textPrimary: '#d4d4d4',
  textMuted: '#858585',
  constBg: '#252526',
  constBorder: '#6a9955',
  constText: '#b5cea8',
  stubBg: '#252526',
  stubBorder: '#569cd6',
  stubText: '#9cdcfe',
  selectionStroke: '#007fd4',
  familyColors: {
    module: { fill: '#1b292e', stroke: '#4ec9b0', header: '#1d3a40', badge: '#4ec9b0' },
    logic: { fill: '#1b2938', stroke: '#569cd6', header: '#22384f', badge: '#569cd6' },
    sequential: { fill: '#30241b', stroke: '#e5a05c', header: '#423020', badge: '#e5a05c' },
    mux: { fill: '#2e2038', stroke: '#c586c0', header: '#3e294d', badge: '#d2a8ff' },
    datapath: { fill: '#2e2d1d', stroke: '#dcdcaa', header: '#403e25', badge: '#dcdcaa' },
    memory: { fill: '#172e2e', stroke: '#2dd4bf', header: '#1d4040', badge: '#2dd4bf' },
    fpga_lut: { fill: '#222e1c', stroke: '#9ece6a', header: '#2e4024', badge: '#9ece6a' },
    generic: { fill: '#252526', stroke: '#858585', header: '#2f2f32', badge: '#cccccc' },
  },
};

/** Resolves schematic colors by logic family (module, logic, sequential, mux, datapath, memory, fpga_lut, generic). */
export function getNodeColors(node: LaidOutNode, palette: Palette = DARK_PALETTE): SymbolColors {
  return palette.familyColors[node.category] ?? palette.familyColors.generic;
}

export function formatBitRange(width: number): string {
  return width > 1 ? `[${width - 1}:0]` : '';
}

function isCompactGateNode(node: LaidOutNode): boolean {
  return (
    node.kind === 'cell' &&
    ['and', 'nand', 'or', 'nor', 'xor', 'xnor', 'not', 'buf'].includes(node.symbol) &&
    node.ports.length <= 5
  );
}

export function drawNode(
  ctx: CanvasRenderingContext2D,
  node: LaidOutNode,
  lod: LodLevel,
  isSelected: boolean,
  isHovered: boolean,
  highlightedNetId: string | null,
  palette: Palette,
): void {
  const { x, y, width: w, height: h } = node;
  const colors = getNodeColors(node, palette);

  if (lod === 'overview') {
    ctx.fillStyle = node.isExpanded ? 'rgba(37, 37, 38, 0.35)' : colors.fill;
    ctx.strokeStyle = isSelected ? palette.selectionStroke : colors.stroke;
    ctx.lineWidth = isSelected ? 3 : 1.5;
    ctx.fillRect(x, y, w, h);
    ctx.strokeRect(x, y, w, h);
    return;
  }

  const stroke = isSelected
    ? palette.selectionStroke
    : isHovered
      ? palette.wireHover
      : colors.stroke;
  const lineWidth = isSelected ? 2.4 : isHovered ? 1.8 : 1.35;

  if (node.kind === 'port') {
    drawPortFlag(ctx, node, isSelected, isHovered, lineWidth, lod, palette);
    return;
  }

  if (node.isExpanded) {
    drawExpandedContainer(ctx, node, colors, stroke, lineWidth, lod, highlightedNetId, palette);
    return;
  }

  if (isCompactGateNode(node)) {
    drawLogicGate(ctx, node, colors, stroke, lineWidth, lod, highlightedNetId, palette);
    return;
  }

  if (node.symbol === 'mux' && node.ports.length <= 6) {
    drawMuxSymbol(ctx, node, colors, stroke, lineWidth, lod, highlightedNetId, palette);
    return;
  }

  drawBlockNode(ctx, node, colors, stroke, lineWidth, lod, highlightedNetId, palette);
}

export function drawNodeStubOverlays(
  ctx: CanvasRenderingContext2D,
  node: LaidOutNode,
  highlightedNetId: string | null,
  palette: Palette,
  occupied?: Bounds[],
): void {
  if (node.kind === 'port') return;
  for (const port of node.ports) {
    drawPortStubBadge(ctx, port, highlightedNetId, palette, occupied);
  }
}

/**
 * Draws text that sits inside expanded submodules (perimeter port labels) and
 * beneath compact gates/muxes in the final topmost pass so crossing wires never
 * obscure them.
 */
export function drawNodeTopTextOverlays(
  ctx: CanvasRenderingContext2D,
  node: LaidOutNode,
  highlightedNetId: string | null,
  palette: Palette,
  occupied?: Bounds[],
): void {
  if (node.isExpanded) {
    for (const port of node.ports) {
      drawExpandedPerimeterPortOverlay(ctx, port, highlightedNetId, palette, occupied);
    }
    return;
  }

  if (isCompactGateNode(node) || (node.symbol === 'mux' && node.ports.length <= 6)) {
    const maxPx = isCompactGateNode(node) ? node.width + 36 : node.width + 40;
    const label = truncateText(node.label, maxPx, 5.2);
    const cx = node.x + node.width / 2;
    const topY = node.y + node.height + 3;
    ctx.font = '500 8px ui-monospace, SFMono-Regular, Menlo, monospace';
    const tw = ctx.measureText(label).width;
    const pillH = 10;
    const pillX = cx - tw / 2 - 2.5;
    const pillY = topY - 1;
    ctx.fillStyle = 'rgba(30, 30, 30, 0.88)';
    ctx.fillRect(pillX, pillY, tw + 5, pillH);
    ctx.fillStyle = palette.textMuted;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, cx, pillY + pillH / 2 + 0.3);
    occupied?.push({
      minX: pillX,
      minY: pillY,
      maxX: pillX + tw + 5,
      maxY: pillY + pillH,
    });
  }
}

function drawExpandedPerimeterPortOverlay(
  ctx: CanvasRenderingContext2D,
  port: LaidOutPort,
  highlightedNetId: string | null,
  palette: Palette,
  occupied?: Bounds[],
): void {
  const isHighlighted =
    highlightedNetId !== null && port.logicalNetId === highlightedNetId;

  ctx.beginPath();
  ctx.arc(port.x, port.y, isHighlighted ? 3.2 : 2.1, 0, Math.PI * 2);
  ctx.fillStyle = isHighlighted ? palette.wireHighlight : palette.pinDot;
  ctx.fill();

  const label = `${port.name}${formatBitRange(port.width)}`;
  ctx.font = '500 7.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  const tw = ctx.measureText(label).width;
  const pillH = 10;
  const pillW = tw + 5;

  let tx = port.x + 5;
  let ty = port.y - 7;
  let pillX = tx - 2.5;
  let pillY = ty - pillH / 2;

  if (port.side === 'east') {
    tx = port.x - 5;
    pillX = tx - tw - 2.5;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
  } else if (port.side === 'west') {
    tx = port.x + 5;
    pillX = tx - 2.5;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
  } else {
    tx = port.x;
    ty = port.y - 7;
    pillX = tx - pillW / 2;
    pillY = ty - pillH / 2;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
  }

  ctx.fillStyle = 'rgba(30, 30, 30, 0.9)';
  ctx.fillRect(pillX, pillY, pillW, pillH);
  ctx.fillStyle = isHighlighted ? palette.wireHighlight : palette.pinText;
  ctx.fillText(label, tx, ty + 0.3);
  occupied?.push({
    minX: pillX,
    minY: pillY,
    maxX: pillX + pillW,
    maxY: pillY + pillH,
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function drawPortFlag(
  ctx: CanvasRenderingContext2D,
  node: LaidOutNode,
  isSelected: boolean,
  isHovered: boolean,
  lineWidth: number,
  lod: LodLevel,
  palette: Palette,
): void {
  const { x, y, width: w, height: h } = node;
  const tip = 9;
  const isInput = node.cellType === 'input';
  const isOutput = node.cellType === 'output';

  ctx.beginPath();
  if (isInput) {
    ctx.moveTo(x, y);
    ctx.lineTo(x + w - tip, y);
    ctx.lineTo(x + w, y + h / 2);
    ctx.lineTo(x + w - tip, y + h);
    ctx.lineTo(x, y + h);
  } else if (isOutput) {
    ctx.moveTo(x + tip, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x + tip, y + h);
    ctx.lineTo(x, y + h / 2);
  } else {
    ctx.moveTo(x + tip, y);
    ctx.lineTo(x + w - tip, y);
    ctx.lineTo(x + w, y + h / 2);
    ctx.lineTo(x + w - tip, y + h);
    ctx.lineTo(x + tip, y + h);
    ctx.lineTo(x, y + h / 2);
  }
  ctx.closePath();

  ctx.fillStyle = isInput ? '#1c2f27' : isOutput ? '#33261d' : '#2d2233';
  ctx.fill();
  ctx.strokeStyle = isSelected
    ? palette.selectionStroke
    : isHovered
      ? palette.wireHover
      : isInput
        ? '#4ec9b0'
        : isOutput
          ? '#ce9178'
          : '#c586c0';
  ctx.lineWidth = lineWidth;
  ctx.stroke();

  if (lod === 'high' || lod === 'medium') {
    ctx.fillStyle = palette.textPrimary;
    ctx.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    ctx.fillText(truncateText(node.label, w - 16, 5.8), x + w / 2, y + h / 2 + 0.5);
  }
}

function drawExpandedContainer(
  ctx: CanvasRenderingContext2D,
  node: LaidOutNode,
  colors: SymbolColors,
  stroke: string,
  lineWidth: number,
  _lod: LodLevel,
  _highlightedNetId: string | null,
  palette: Palette,
): void {
  const { x, y, width: w, height: h } = node;
  const headerH = 28;

  drawRoundedRect(ctx, x, y, w, h, 5);
  ctx.fillStyle = 'rgba(27, 41, 46, 0.52)';
  ctx.fill();
  ctx.save();
  ctx.setLineDash([6, 4]);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lineWidth;
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, headerH);
  ctx.clip();
  drawRoundedRect(ctx, x, y, w, h, 5);
  ctx.fillStyle = colors.header;
  ctx.fill();
  ctx.restore();

  ctx.beginPath();
  ctx.moveTo(x, y + headerH);
  ctx.lineTo(x + w, y + headerH);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = palette.textPrimary;
  ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillText(
    truncateText(`${node.label} : ${node.displayType}`, w - 34, 6.0),
    x + 10,
    y + headerH / 2 + 0.5,
  );

  drawExpandButton(ctx, node, true, colors.stroke, palette);
}

function drawLogicGate(
  ctx: CanvasRenderingContext2D,
  node: LaidOutNode,
  colors: SymbolColors,
  stroke: string,
  lineWidth: number,
  lod: LodLevel,
  highlightedNetId: string | null,
  palette: Palette,
): void {
  const { x, y, width: w, height: h, symbol } = node;
  const hasBubble = symbol === 'nand' || symbol === 'nor' || symbol === 'xnor' || symbol === 'not';
  const bubbleR = 4;
  const bodyW = hasBubble ? w - bubbleR * 2 - 2 : w;

  ctx.fillStyle = colors.fill;
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lineWidth;

  if (symbol === 'and' || symbol === 'nand') {
    const mid = x + bodyW * 0.52;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(mid, y);
    ctx.arc(mid, y + h / 2, h / 2, -Math.PI / 2, Math.PI / 2);
    ctx.lineTo(x, y + h);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (symbol === 'or' || symbol === 'nor' || symbol === 'xor' || symbol === 'xnor') {
    const shift = symbol === 'xor' || symbol === 'xnor' ? 6 : 0;
    ctx.beginPath();
    ctx.moveTo(x + shift, y);
    ctx.quadraticCurveTo(x + bodyW * 0.65, y, x + bodyW, y + h / 2);
    ctx.quadraticCurveTo(x + bodyW * 0.65, y + h, x + shift, y + h);
    ctx.quadraticCurveTo(x + shift + bodyW * 0.22, y + h / 2, x + shift, y);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    if (symbol === 'xor' || symbol === 'xnor') {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + bodyW * 0.22, y + h / 2, x, y + h);
      ctx.stroke();
    }
  } else {
    ctx.beginPath();
    ctx.moveTo(x, y + 2);
    ctx.lineTo(x + bodyW, y + h / 2);
    ctx.lineTo(x, y + h - 2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  if (hasBubble) {
    ctx.beginPath();
    ctx.arc(x + bodyW + bubbleR + 1, y + h / 2, bubbleR, 0, Math.PI * 2);
    ctx.fillStyle = palette.bg;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }

  if (lod === 'high') {
    for (const p of node.ports) {
      drawPortPin(ctx, p, highlightedNetId, palette, false);
    }
  }
}

function drawMuxSymbol(
  ctx: CanvasRenderingContext2D,
  node: LaidOutNode,
  colors: SymbolColors,
  stroke: string,
  lineWidth: number,
  lod: LodLevel,
  highlightedNetId: string | null,
  palette: Palette,
): void {
  const { x, y, width: w, height: h } = node;
  const inset = Math.min(12, h * 0.2);

  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w, y + inset);
  ctx.lineTo(x + w, y + h - inset);
  ctx.lineTo(x, y + h);
  ctx.closePath();
  ctx.fillStyle = colors.fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lineWidth;
  ctx.stroke();

  if (lod === 'high' || lod === 'medium') {
    ctx.fillStyle = colors.badge;
    ctx.font = '700 8.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(node.opBadge ?? 'MUX', x + w / 2 + 2, y + h / 2);
  }
  if (lod === 'high') {
    for (const p of node.ports) {
      drawPortPin(ctx, p, highlightedNetId, palette, true);
    }
  }
}

function drawBlockNode(
  ctx: CanvasRenderingContext2D,
  node: LaidOutNode,
  colors: SymbolColors,
  stroke: string,
  lineWidth: number,
  lod: LodLevel,
  highlightedNetId: string | null,
  palette: Palette,
): void {
  const { x, y, width: w, height: h } = node;
  const headerH = node.kind === 'submodule' ? 28 : 22;

  drawRoundedRect(ctx, x, y, w, h, 4);
  ctx.fillStyle = colors.fill;
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, headerH);
  ctx.clip();
  drawRoundedRect(ctx, x, y, w, h, 4);
  ctx.fillStyle = colors.header;
  ctx.fill();
  ctx.restore();

  drawRoundedRect(ctx, x, y, w, h, 4);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lineWidth;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(x, y + headerH);
  ctx.lineTo(x + w, y + headerH);
  ctx.strokeStyle = 'rgba(204, 204, 204, 0.16)';
  ctx.lineWidth = 1;
  ctx.stroke();

  const rightPad = node.kind === 'submodule' ? 26 : 8;
  ctx.fillStyle = palette.textPrimary;
  ctx.font = '600 9.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(
    truncateText(node.label, w - rightPad - 8, 5.8),
    x + 8,
    y + (node.kind === 'submodule' ? 10 : headerH / 2 + 0.5),
  );

  if (node.kind === 'submodule') {
    ctx.fillStyle = colors.badge;
    ctx.font = '500 8px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText(truncateText(node.displayType, w - rightPad - 8, 5.0), x + 8, y + 21);
    drawExpandButton(ctx, node, false, colors.stroke, palette);
  } else if (lod === 'high') {
    const centerText = node.opBadge ?? node.displayType;
    if (centerText) {
      ctx.fillStyle = colors.badge;
      ctx.font =
        centerText.length > 5
          ? '700 9px ui-monospace, SFMono-Regular, Menlo, monospace'
          : '700 10.5px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(truncateText(centerText, w - 16, 6.2), x + w / 2, y + headerH + (h - headerH) / 2);
    }
  }

  if (lod === 'high') {
    for (const p of node.ports) {
      const isClockPin =
        (node.symbol === 'dff' || node.symbol === 'latch') &&
        p.side === 'west' &&
        /^(clk|clk_n|c|ck|rd_clk|wr_clk)$/i.test(p.name);
      if (isClockPin) {
        ctx.beginPath();
        ctx.moveTo(p.x, p.y - 4.5);
        ctx.lineTo(p.x + 7, p.y);
        ctx.lineTo(p.x, p.y + 4.5);
        ctx.strokeStyle = colors.stroke;
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
      drawPortPin(ctx, p, highlightedNetId, palette, true, isClockPin ? 11 : 6);
    }
  }
}

function drawExpandButton(
  ctx: CanvasRenderingContext2D,
  node: LaidOutNode,
  expanded: boolean,
  borderColor: string,
  palette: Palette,
): void {
  const rect = getExpandToggleRect(node);
  if (!rect) return;
  const w = rect.maxX - rect.minX;
  const h = rect.maxY - rect.minY;
  drawRoundedRect(ctx, rect.minX, rect.minY, w, h, 3);
  ctx.fillStyle = '#1e1e1e';
  ctx.fill();
  ctx.strokeStyle = borderColor;
  ctx.lineWidth = 1.2;
  ctx.stroke();

  const cx = rect.minX + w / 2;
  const cy = rect.minY + h / 2;
  ctx.beginPath();
  ctx.moveTo(cx - 3.5, cy);
  ctx.lineTo(cx + 3.5, cy);
  if (!expanded) {
    ctx.moveTo(cx, cy - 3.5);
    ctx.lineTo(cx, cy + 3.5);
  }
  ctx.strokeStyle = palette.textPrimary;
  ctx.lineWidth = 1.5;
  ctx.stroke();
}

function drawPortPin(
  ctx: CanvasRenderingContext2D,
  port: LaidOutPort,
  highlightedNetId: string | null,
  palette: Palette,
  drawNameInside: boolean,
  westLabelOffset = 6,
): void {
  const isHighlighted =
    highlightedNetId !== null && port.logicalNetId === highlightedNetId;

  ctx.beginPath();
  ctx.arc(port.x, port.y, isHighlighted ? 3.5 : 2.3, 0, Math.PI * 2);
  ctx.fillStyle = isHighlighted ? palette.wireHighlight : palette.pinDot;
  ctx.fill();

  if (drawNameInside) {
    ctx.fillStyle = isHighlighted ? palette.wireHighlight : palette.pinText;
    ctx.font = '500 7.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textBaseline = 'middle';
    const label = `${port.name}${formatBitRange(port.width)}`;
    if (port.side === 'west') {
      ctx.textAlign = 'left';
      ctx.fillText(label, port.x + westLabelOffset, port.y + 0.5);
    } else if (port.side === 'east') {
      ctx.textAlign = 'right';
      ctx.fillText(label, port.x - 5, port.y + 0.5);
    } else {
      ctx.textAlign = 'center';
      ctx.fillText(label, port.x, port.y - 6);
    }
  }
}

function drawPortStubBadge(
  ctx: CanvasRenderingContext2D,
  port: LaidOutPort,
  highlightedNetId: string | null,
  palette: Palette,
  occupied?: Bounds[],
): void {
  const badgeText = port.constantValue ?? port.stubLabel;
  if (!badgeText) return;

  const isHighlighted =
    highlightedNetId !== null && port.logicalNetId === highlightedNetId;
  const isConst = port.constantValue !== null;
  ctx.font = '600 7.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  const tw = ctx.measureText(badgeText).width;
  const bw = tw + 8;
  const bh = 11;
  const stubLen = 9;

  let bx = port.x - stubLen - bw;
  let lineEndX = port.x - stubLen;
  if (port.side === 'east') {
    bx = port.x + stubLen;
    lineEndX = port.x + stubLen;
  }
  const by = port.y - bh / 2;

  ctx.beginPath();
  ctx.moveTo(port.x, port.y);
  ctx.lineTo(lineEndX, port.y);
  ctx.strokeStyle = isHighlighted
    ? palette.wireHighlight
    : isConst
      ? palette.constBorder
      : palette.stubBorder;
  ctx.lineWidth = isHighlighted ? 2 : 1.1;
  ctx.stroke();

  drawRoundedRect(ctx, bx, by, bw, bh, 2.5);
  ctx.fillStyle = isConst ? palette.constBg : palette.stubBg;
  ctx.fill();
  ctx.strokeStyle = isHighlighted
    ? palette.wireHighlight
    : isConst
      ? palette.constBorder
      : palette.stubBorder;
  ctx.lineWidth = 0.9;
  ctx.stroke();

  ctx.fillStyle = isHighlighted
    ? palette.wireHighlight
    : isConst
      ? palette.constText
      : palette.stubText;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeText, bx + bw / 2, port.y + 0.3);

  occupied?.push({ minX: bx, minY: by, maxX: bx + bw, maxY: by + bh });
}

function truncateText(text: string, maxPx: number, charPx = 5.8): string {
  const maxChars = Math.max(3, Math.floor(maxPx / charPx));
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars - 1)}…`;
}
