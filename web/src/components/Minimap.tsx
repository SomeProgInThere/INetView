import React, { useEffect, useRef } from 'react';
import type { Camera } from '../renderer/canvasRenderer';
import { DARK_PALETTE, getNodeColors } from '../renderer/symbols';
import type { LaidOutGraph } from '../types/netlist';

interface MinimapProps {
  graph: LaidOutGraph;
  camera: Camera;
  viewportW: number;
  viewportH: number;
  highlightedNetId: string | null;
  onNavigate: (worldX: number, worldY: number) => void;
}

const MAP_W = 190;
const MAP_H = 128;

export const Minimap: React.FC<MinimapProps> = ({
  graph,
  camera,
  viewportW,
  viewportH,
  highlightedNetId,
  onNavigate,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef(false);

  const bounds = graph.bounds;
  const pad = 40;
  const bw = Math.max(100, bounds.maxX - bounds.minX + pad * 2);
  const bh = Math.max(80, bounds.maxY - bounds.minY + pad * 2);
  const scale = Math.min((MAP_W - 8) / bw, (MAP_H - 8) / bh);
  const ox = (MAP_W - bw * scale) / 2 - (bounds.minX - pad) * scale;
  const oy = (MAP_H - bh * scale) / 2 - (bounds.minY - pad) * scale;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = MAP_W * dpr;
    canvas.height = MAP_H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.fillStyle = '#1e1e1e';
    ctx.fillRect(0, 0, MAP_W, MAP_H);

    const edgeStep = graph.edges.length > 3000 ? Math.ceil(graph.edges.length / 3000) : 1;
    ctx.lineWidth = 0.7;
    for (let i = 0; i < graph.edges.length; i += edgeStep) {
      const e = graph.edges[i];
      if (e.points.length < 2) continue;
      const isHi = highlightedNetId !== null && e.logicalNetId === highlightedNetId;
      ctx.strokeStyle = isHi ? DARK_PALETTE.wireHighlight : 'rgba(133, 133, 133, 0.35)';
      ctx.beginPath();
      ctx.moveTo(ox + e.points[0].x * scale, oy + e.points[0].y * scale);
      for (let j = 1; j < e.points.length; j++) {
        ctx.lineTo(ox + e.points[j].x * scale, oy + e.points[j].y * scale);
      }
      ctx.stroke();
    }

    for (const n of graph.nodes) {
      if (n.isExpanded) continue;
      ctx.fillStyle = getNodeColors(n, DARK_PALETTE).stroke;
      const rx = ox + n.x * scale;
      const ry = oy + n.y * scale;
      const rw = Math.max(1.8, n.width * scale);
      const rh = Math.max(1.5, n.height * scale);
      ctx.fillRect(rx, ry, rw, rh);
    }

    const vx = ox + camera.x * scale;
    const vy = oy + camera.y * scale;
    const vw = (viewportW / camera.zoom) * scale;
    const vh = (viewportH / camera.zoom) * scale;

    ctx.fillStyle = 'rgba(0, 127, 212, 0.16)';
    ctx.strokeStyle = '#007fd4';
    ctx.lineWidth = 1.2;
    ctx.fillRect(vx, vy, vw, vh);
    ctx.strokeRect(vx, vy, vw, vh);
  }, [graph, camera, viewportW, viewportH, highlightedNetId, ox, oy, scale]);

  const moveCameraToEvent = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const wx = (mx - ox) / scale;
    const wy = (my - oy) / scale;
    onNavigate(wx, wy);
  };

  return (
    <div className="absolute bottom-3 right-3 rounded-[3px] overflow-hidden border border-[#3e3e42] shadow-xl bg-[#1e1e1e]/95">
      <canvas
        ref={canvasRef}
        style={{ width: MAP_W, height: MAP_H }}
        className="block cursor-crosshair"
        onMouseDown={(e) => {
          draggingRef.current = true;
          moveCameraToEvent(e);
        }}
        onMouseMove={(e) => {
          if (draggingRef.current) moveCameraToEvent(e);
        }}
        onMouseUp={() => {
          draggingRef.current = false;
        }}
        onMouseLeave={() => {
          draggingRef.current = false;
        }}
      />
    </div>
  );
};
