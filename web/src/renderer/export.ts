import type { LaidOutGraph } from '../types/netlist';
import { computeFitCamera, renderSchematic } from './canvasRenderer';
import { SchematicSpatialIndex } from './spatialIndex';
import { DARK_PALETTE, formatBitRange, getNodeColors } from './symbols';

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Generates a standalone vector SVG document from the laid-out schematic graph.
 */
export function exportGraphToSvgBytes(
  graph: LaidOutGraph,
  highlightedNetId: string | null,
): Uint8Array {
  const pad = 40;
  const minX = graph.bounds.minX - pad;
  const minY = graph.bounds.minY - pad;
  const width = Math.max(200, graph.bounds.maxX - graph.bounds.minX + pad * 2);
  const height = Math.max(150, graph.bounds.maxY - graph.bounds.minY + pad * 2);

  const lines: string[] = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${minX} ${minY} ${width} ${height}" width="${Math.round(width)}" height="${Math.round(height)}">`,
    `<rect x="${minX}" y="${minY}" width="${width}" height="${height}" fill="${DARK_PALETTE.bg}"/>`,
    `<style>text { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }</style>`,
  ];

  // Expanded containers first
  for (const n of graph.nodes) {
    if (!n.isExpanded) continue;
    const stroke = getNodeColors(n, DARK_PALETTE).stroke;
    lines.push(
      `<rect x="${n.x}" y="${n.y}" width="${n.width}" height="${n.height}" rx="5" fill="rgba(37,37,38,0.65)" stroke="${stroke}" stroke-dasharray="6 4" stroke-width="1.4"/>`,
    );
    lines.push(
      `<text x="${n.x + 10}" y="${n.y + 18}" fill="#d4d4d4" font-size="11.5" font-weight="600">${escapeXml(`${n.label} : ${n.displayType}`)}</text>`,
    );
  }

  // Wires
  for (const e of graph.edges) {
    const pts = e.points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const isHi = highlightedNetId !== null && e.logicalNetId === highlightedNetId;
    const color = isHi
      ? DARK_PALETTE.wireHighlight
      : e.width > 1
        ? DARK_PALETTE.wireBus
        : DARK_PALETTE.wire;
    const sw = isHi ? (e.width > 1 ? 3.2 : 2.2) : e.width > 1 ? 2.4 : 1.2;
    lines.push(
      `<polyline points="${pts}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`,
    );
  }

  // Junction dots
  for (const d of graph.junctions) {
    const isHi = highlightedNetId !== null && d.logicalNetId === highlightedNetId;
    const color = isHi
      ? DARK_PALETTE.wireHighlight
      : d.width > 1
        ? DARK_PALETTE.wireBus
        : DARK_PALETTE.wire;
    lines.push(`<circle cx="${d.x}" cy="${d.y}" r="${d.width > 1 ? 3.2 : 2.3}" fill="${color}"/>`);
  }

  // Leaf cells, ports, collapsed submodules
  for (const n of graph.nodes) {
    if (n.isExpanded) continue;
    const { fill, stroke } = getNodeColors(n, DARK_PALETTE);
    lines.push(
      `<rect x="${n.x}" y="${n.y}" width="${n.width}" height="${n.height}" rx="5" fill="${fill}" stroke="${stroke}" stroke-width="1.4"/>`,
    );
    lines.push(
      `<text x="${n.x + 8}" y="${n.y + 15}" fill="#e6edf3" font-size="11" font-weight="600">${escapeXml(n.label)}</text>`,
    );
    if (n.opBadge) {
      lines.push(
        `<text x="${n.x + n.width / 2}" y="${n.y + n.height / 2 + 8}" text-anchor="middle" fill="${stroke}" font-size="12" font-weight="700">${escapeXml(n.opBadge)}</text>`,
      );
    }
    for (const p of n.ports) {
      lines.push(`<circle cx="${p.x}" cy="${p.y}" r="2.2" fill="#94a3b8"/>`);
      const anchor = p.side === 'west' ? 'start' : p.side === 'east' ? 'end' : 'middle';
      const tx = p.side === 'west' ? p.x + 6 : p.side === 'east' ? p.x - 6 : p.x;
      const ty = p.side === 'south' ? p.y - 6 : p.y + 3;
      lines.push(
        `<text x="${tx}" y="${ty}" text-anchor="${anchor}" fill="#a6a6a6" font-size="9">${escapeXml(`${p.name}${formatBitRange(p.width)}`)}</text>`,
      );
    }
  }

  lines.push('</svg>');
  return new TextEncoder().encode(lines.join('\n'));
}

/**
 * Renders the full schematic onto a high-DPI offscreen canvas and encodes to PNG bytes.
 */
export async function exportGraphToPngBytes(
  graph: LaidOutGraph,
  highlightedNetId: string | null,
  showNetLabels: boolean,
): Promise<Uint8Array> {
  const worldW = Math.max(200, graph.bounds.maxX - graph.bounds.minX + 120);
  const worldH = Math.max(150, graph.bounds.maxY - graph.bounds.minY + 120);
  const maxDim = 4096;
  const scale = Math.min(2, maxDim / Math.max(worldW, worldH));
  const canvasW = Math.round(worldW * scale);
  const canvasH = Math.round(worldH * scale);

  const canvas = document.createElement('canvas');
  canvas.width = canvasW;
  canvas.height = canvasH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize 2D canvas for PNG export');

  const index = new SchematicSpatialIndex(graph);
  const camera = computeFitCamera(graph.bounds, canvasW, canvasH, 48);
  renderSchematic(ctx, canvasW, canvasH, 1, graph, index, camera, {
    selectedNodeIds: new Set(),
    highlightedNetId,
    hoveredNodeId: null,
    hoveredEdgeId: null,
    showNetLabels,
    marqueeWorld: null,
  });

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Failed to encode PNG');
  return new Uint8Array(await blob.arrayBuffer());
}
