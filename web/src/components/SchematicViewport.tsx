import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftToLine,
  ArrowRightToLine,
  CornerLeftUp,
  ExternalLink,
  EyeOff,
  FolderOpen,
  GitFork,
  Layers,
  Loader2,
  Maximize2,
  Minimize2,
  Route,
  Search,
  Zap,
} from 'lucide-react';
import {
  computeFitCamera,
  focusNodeCamera,
  renderSchematic,
  screenToWorld,
  type Camera,
} from '../renderer/canvasRenderer';
import { SchematicSpatialIndex, type HitTarget } from '../renderer/spatialIndex';
import { formatBitRange } from '../renderer/symbols';
import { useNetlistStore } from '../state/useNetlistStore';
import type { Bounds, LaidOutEdge, LaidOutNode, LaidOutPort } from '../types/netlist';
import { Minimap } from './Minimap';

interface ContextMenuState {
  x: number;
  y: number;
  target: HitTarget;
}

interface HoverInfo {
  x: number;
  y: number;
  title: string;
  subtitle: string;
}

export const SchematicViewport: React.FC = () => {
  const design = useNetlistStore((s) => s.design);
  const tabs = useNetlistStore((s) => s.tabs);
  const breadcrumbs = useNetlistStore((s) => s.breadcrumbs);
  const viewGraph = useNetlistStore((s) => s.viewGraph);
  const laidOutGraph = useNetlistStore((s) => s.laidOutGraph);
  const layoutStatus = useNetlistStore((s) => s.layoutStatus);
  const layoutError = useNetlistStore((s) => s.layoutError);
  const viewMode = useNetlistStore((s) => s.viewMode);
  const selectedNodeIds = useNetlistStore((s) => s.selectedNodeIds);
  const highlightedNetId = useNetlistStore((s) => s.highlightedNetId);
  const showNetLabels = useNetlistStore((s) => s.showNetLabels);
  const savedCamera = useNetlistStore((s) => s.savedCamera);
  const focusRequest = useNetlistStore((s) => s.focusRequest);
  const fitRequestSeq = useNetlistStore((s) => s.fitRequestSeq);
  const zoomSelectionSeq = useNetlistStore((s) => s.zoomSelectionSeq);
  const tabSwitchSeq = useNetlistStore((s) => s.tabSwitchSeq);

  const openFileWithDialog = useNetlistStore((s) => s.openFileWithDialog);
  const selectNodes = useNetlistStore((s) => s.selectNodes);
  const selectNet = useNetlistStore((s) => s.selectNet);
  const clearSelection = useNetlistStore((s) => s.clearSelection);
  const toggleExpandSubmodule = useNetlistStore((s) => s.toggleExpandSubmodule);
  const openModule = useNetlistStore((s) => s.openModule);
  const openModuleInNewTab = useNetlistStore((s) => s.openModuleInNewTab);
  const pushOutOfModule = useNetlistStore((s) => s.pushOutOfModule);
  const expandSelectedCone = useNetlistStore((s) => s.expandSelectedCone);
  const isolateSelectedCone = useNetlistStore((s) => s.isolateSelectedCone);
  const findShortestPathSelected = useNetlistStore((s) => s.findShortestPathSelected);
  const hideSelected = useNetlistStore((s) => s.hideSelected);
  const refreshHierarchyView = useNetlistStore((s) => s.refreshHierarchyView);
  const startConeFromPorts = useNetlistStore((s) => s.startConeFromPorts);
  const setSearchOpen = useNetlistStore((s) => s.setSearchOpen);
  const inspectSrc = useNetlistStore((s) => s.inspectSrc);
  const setViewportStats = useNetlistStore((s) => s.setViewportStats);
  const saveActiveTabCamera = useNetlistStore((s) => s.saveActiveTabCamera);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState({ width: 900, height: 600 });
  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, zoom: 1 });
  const cameraRef = useRef<Camera>(camera);
  cameraRef.current = camera;

  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);
  const [hoverInfo, setHoverInfo] = useState<HoverInfo | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [marqueeWorld, setMarqueeWorld] = useState<Bounds | null>(null);

  const interactionRef = useRef<{
    mode: 'none' | 'pan' | 'marquee';
    startScreenX: number;
    startScreenY: number;
    startCamX: number;
    startCamY: number;
    startWorldX: number;
    startWorldY: number;
    moved: boolean;
  }>({
    mode: 'none',
    startScreenX: 0,
    startScreenY: 0,
    startCamX: 0,
    startCamY: 0,
    startWorldX: 0,
    startWorldY: 0,
    moved: false,
  });

  const spatialIndex = useMemo(() => {
    if (!laidOutGraph) return null;
    return new SchematicSpatialIndex(laidOutGraph);
  }, [laidOutGraph]);

  // Observe container resize (Canvas uses CSS pixels + DPR directly — untouched by 1.25x rem UI zoom)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 0 && height > 0) {
          setSize({ width: Math.floor(width), height: Math.floor(height) });
        }
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Restore saved camera when switching tabs
  useEffect(() => {
    if (tabSwitchSeq === 0) return;
    if (savedCamera) {
      setCamera(savedCamera);
    } else if (laidOutGraph && size.width > 0 && size.height > 0) {
      setCamera(computeFitCamera(laidOutGraph.bounds, size.width, size.height));
    }
  }, [tabSwitchSeq]);

  // Respond to fit-all requests
  useEffect(() => {
    if (!laidOutGraph || size.width === 0 || size.height === 0) return;
    const fitted = computeFitCamera(laidOutGraph.bounds, size.width, size.height);
    setCamera(fitted);
    saveActiveTabCamera(fitted);
  }, [fitRequestSeq, laidOutGraph, size.width === 0]);

  // Respond to focus-node requests
  useEffect(() => {
    if (!focusRequest || !laidOutGraph) return;
    const node = laidOutGraph.nodeById[focusRequest.nodeId];
    if (!node) return;
    const next = focusNodeCamera(node, size.width, size.height);
    setCamera(next);
    saveActiveTabCamera(next);
  }, [focusRequest, laidOutGraph, size.width, size.height]);

  // Respond to zoom-to-selection requests
  useEffect(() => {
    if (zoomSelectionSeq === 0 || !laidOutGraph || selectedNodeIds.length === 0) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const id of selectedNodeIds) {
      const n = laidOutGraph.nodeById[id];
      if (!n) continue;
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + n.width);
      maxY = Math.max(maxY, n.y + n.height);
    }
    if (Number.isFinite(minX)) {
      const next = computeFitCamera({ minX, minY, maxX, maxY }, size.width, size.height, 80);
      setCamera(next);
      saveActiveTabCamera(next);
    }
  }, [zoomSelectionSeq]);

  const selectedSet = useMemo(() => new Set(selectedNodeIds), [selectedNodeIds]);

  // Main Canvas2D render pass
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.floor(size.width * dpr));
    canvas.height = Math.max(1, Math.floor(size.height * dpr));

    if (!laidOutGraph || !spatialIndex) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#1e1e1e';
      ctx.fillRect(0, 0, size.width, size.height);
      return;
    }

    const stats = renderSchematic(
      ctx,
      size.width,
      size.height,
      dpr,
      laidOutGraph,
      spatialIndex,
      camera,
      {
        selectedNodeIds: selectedSet,
        highlightedNetId,
        hoveredNodeId,
        hoveredEdgeId,
        showNetLabels,
        marqueeWorld,
      },
    );
    setViewportStats({
      zoom: camera.zoom,
      lod: stats.lod,
      drawnNodes: stats.drawnNodes,
      drawnEdges: stats.drawnEdges,
    });
  }, [
    size,
    laidOutGraph,
    spatialIndex,
    camera,
    selectedSet,
    highlightedNetId,
    hoveredNodeId,
    hoveredEdgeId,
    showNetLabels,
    marqueeWorld,
    setViewportStats,
  ]);

  // Cursor-anchored wheel zoom
  const handleWheel = useCallback(
    (e: React.WheelEvent<HTMLCanvasElement>) => {
      e.preventDefault();
      const rect = e.currentTarget.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;

      setCamera((cam) => {
        const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
        const nextZoom = Math.max(0.02, Math.min(8.0, cam.zoom * factor));
        const worldX = cam.x + sx / cam.zoom;
        const worldY = cam.y + sy / cam.zoom;
        const next = {
          zoom: nextZoom,
          x: worldX - sx / nextZoom,
          y: worldY - sy / nextZoom,
        };
        saveActiveTabCamera(next);
        return next;
      });
    },
    [saveActiveTabCamera],
  );

  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    setContextMenu(null);
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const world = screenToWorld(cameraRef.current, sx, sy);

    if (e.button === 1 || (e.button === 0 && !e.shiftKey)) {
      interactionRef.current = {
        mode: 'pan',
        startScreenX: sx,
        startScreenY: sy,
        startCamX: cameraRef.current.x,
        startCamY: cameraRef.current.y,
        startWorldX: world.x,
        startWorldY: world.y,
        moved: false,
      };
    } else if (e.button === 0 && e.shiftKey) {
      interactionRef.current = {
        mode: 'marquee',
        startScreenX: sx,
        startScreenY: sy,
        startCamX: cameraRef.current.x,
        startCamY: cameraRef.current.y,
        startWorldX: world.x,
        startWorldY: world.y,
        moved: false,
      };
    }
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const inter = interactionRef.current;

    if (inter.mode === 'pan') {
      const dx = sx - inter.startScreenX;
      const dy = sy - inter.startScreenY;
      if (Math.hypot(dx, dy) > 3) {
        inter.moved = true;
      }
      if (inter.moved) {
        setHoverInfo(null);
        setCamera((cam) => ({
          ...cam,
          x: inter.startCamX - dx / cam.zoom,
          y: inter.startCamY - dy / cam.zoom,
        }));
      }
      return;
    }

    if (inter.mode === 'marquee') {
      const world = screenToWorld(cameraRef.current, sx, sy);
      inter.moved = true;
      setMarqueeWorld({
        minX: Math.min(inter.startWorldX, world.x),
        minY: Math.min(inter.startWorldY, world.y),
        maxX: Math.max(inter.startWorldX, world.x),
        maxY: Math.max(inter.startWorldY, world.y),
      });
      return;
    }

    if (!spatialIndex) return;
    const world = screenToWorld(cameraRef.current, sx, sy);
    const hit = spatialIndex.hitTest(world.x, world.y, cameraRef.current.zoom);
    if (!hit) {
      if (hoveredNodeId !== null) setHoveredNodeId(null);
      if (hoveredEdgeId !== null) setHoveredEdgeId(null);
      if (hoverInfo !== null) setHoverInfo(null);
      return;
    }

    if (hit.kind === 'edge') {
      setHoveredNodeId(null);
      setHoveredEdgeId(hit.edge.id);
      setHoverInfo({
        x: sx + 14,
        y: sy + 14,
        title: hit.edge.label,
        subtitle: `Net ${hit.edge.width > 1 ? formatBitRange(hit.edge.width) : '1b'}${hit.edge.isGlobal ? ' · global' : ''}`,
      });
    } else if (hit.kind === 'port') {
      setHoveredNodeId(hit.node.id);
      setHoveredEdgeId(null);
      const extra = hit.port.constantValue
        ? `const ${hit.port.constantValue}`
        : hit.port.stubLabel
          ? `global ${hit.port.stubLabel}`
          : `${hit.port.direction}${hit.port.width > 1 ? ` ${formatBitRange(hit.port.width)}` : ' 1b'}`;
      setHoverInfo({
        x: sx + 14,
        y: sy + 14,
        title: `${hit.node.label}.${hit.port.name}`,
        subtitle: extra,
      });
    } else {
      setHoveredNodeId(hit.node.id);
      setHoveredEdgeId(null);
      const subMod =
        hit.node.kind === 'submodule' && hit.node.submoduleId !== null
          ? design?.modules.find((m) => m.id === hit.node.submoduleId)
          : undefined;
      setHoverInfo({
        x: sx + 14,
        y: sy + 14,
        title: hit.node.label,
        subtitle: subMod
          ? `${subMod.port_count} ports · ${subMod.submodule_instance_count} submodules · ${subMod.cell_count.toLocaleString()} cells`
          : hit.node.displayType,
      });
    }
  };

  const handleMouseUp = async (e: React.MouseEvent<HTMLCanvasElement>) => {
    const inter = interactionRef.current;
    interactionRef.current.mode = 'none';

    if (inter.mode === 'pan' && inter.moved) {
      saveActiveTabCamera(cameraRef.current);
      return;
    }

    if (inter.mode === 'marquee') {
      if (marqueeWorld && spatialIndex) {
        const nodes = spatialIndex.queryNodesInMarquee(marqueeWorld);
        await selectNodes(
          nodes.map((n) => n.id),
          e.ctrlKey || e.metaKey,
        );
      }
      setMarqueeWorld(null);
      return;
    }

    if (inter.moved || e.button !== 0 || !spatialIndex) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const world = screenToWorld(cameraRef.current, sx, sy);
    const hit = spatialIndex.hitTest(world.x, world.y, cameraRef.current.zoom);

    if (!hit) {
      clearSelection();
      return;
    }

    if (hit.kind === 'expand_toggle') {
      await toggleExpandSubmodule(hit.node.instancePath);
    } else if (hit.kind === 'edge') {
      await selectNet(hit.edge.logicalNetId, hit.edge.moduleId, hit.edge.netId);
    } else if (hit.kind === 'port') {
      if (hit.port.logicalNetId) {
        await selectNet(hit.port.logicalNetId, hit.node.moduleId, hit.port.netId);
      } else {
        await selectNodes([hit.node.id], e.ctrlKey || e.metaKey);
      }
    } else if (hit.kind === 'node') {
      await selectNodes([hit.node.id], e.ctrlKey || e.metaKey);
    }
  };

  const handleDoubleClick = async (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!spatialIndex) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const world = screenToWorld(cameraRef.current, e.clientX - rect.left, e.clientY - rect.top);
    const hit = spatialIndex.hitTest(world.x, world.y, cameraRef.current.zoom);
    if (!hit) return;

    if (hit.kind === 'node' || hit.kind === 'expand_toggle') {
      if (hit.node.kind === 'submodule') {
        if (viewMode === 'hierarchy') {
          await toggleExpandSubmodule(hit.node.instancePath);
        } else if (hit.node.submoduleId !== null) {
          await openModule(hit.node.submoduleId, hit.node.label);
        }
      } else if (hit.node.src) {
        await inspectSrc(hit.node.src);
      }
    }
  };

  const handleContextMenu = async (e: React.MouseEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    if (!spatialIndex) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const world = screenToWorld(cameraRef.current, sx, sy);
    const hit = spatialIndex.hitTest(world.x, world.y, cameraRef.current.zoom);

    if (hit && (hit.kind === 'node' || hit.kind === 'expand_toggle')) {
      if (!selectedSet.has(hit.node.id)) {
        await selectNodes([hit.node.id], false);
      }
    } else if (hit && hit.kind === 'edge') {
      await selectNet(hit.edge.logicalNetId, hit.edge.moduleId, hit.edge.netId);
    }

    setContextMenu({ x: sx, y: sy, target: hit });
  };

  const handleMinimapNavigate = useCallback(
    (wx: number, wy: number) => {
      setCamera((cam) => {
        const next = {
          ...cam,
          x: wx - size.width / (2 * cam.zoom),
          y: wy - size.height / (2 * cam.zoom),
        };
        saveActiveTabCamera(next);
        return next;
      });
    },
    [size.width, size.height, saveActiveTabCamera],
  );

  // Welcome screen when no design loaded
  if (!design) {
    return (
      <div
        ref={containerRef}
        className="relative flex-1 h-full flex flex-col items-center justify-center bg-[#1e1e1e] p-8 text-center"
      >
        <div className="max-w-md border border-[#3e3e42] bg-[#252526] rounded-[4px] p-7 shadow-2xl">
          <div className="w-11 h-11 rounded-[4px] bg-[#007acc]/20 border border-[#007acc]/50 flex items-center justify-center mx-auto mb-4">
            <Layers className="w-6 h-6 text-[#4fc1ff]" />
          </div>
          <h1 className="text-base font-semibold text-[#d4d4d4] mb-1">inetview</h1>
          <p className="text-xs text-[#858585] mb-5 leading-relaxed">
            Interactive schematic viewer for Yosys JSON netlists (RTL &amp; Sky130/gate-level).
            Drag &amp; drop a <span className="font-mono text-[#9cdcfe]">.json</span> file here or
            open one from disk.
          </p>
          <button
            onClick={() => openFileWithDialog()}
            className="inline-flex items-center gap-2 px-4 py-1.5 rounded-[2px] bg-[#0e639c] hover:bg-[#1177bb] text-white text-xs font-medium cursor-pointer transition-colors"
          >
            <FolderOpen className="w-4 h-4" />
            Open Yosys JSON (Ctrl+O)
          </button>
        </div>
      </div>
    );
  }

  // All tabs closed state
  if (tabs.length === 0) {
    const topMod = design.modules.find((m) => m.id === design.default_top_module);
    return (
      <div
        ref={containerRef}
        className="relative flex-1 h-full flex flex-col items-center justify-center bg-[#1e1e1e] p-8 text-center text-[#858585]"
      >
        <Layers className="w-9 h-9 mb-3 opacity-35" />
        <p className="text-xs mb-3">No schematic tabs open.</p>
        <button
          onClick={() => openModuleInNewTab(design.default_top_module, topMod?.name)}
          className="px-3 py-1.5 rounded-[2px] bg-[#0e639c] hover:bg-[#1177bb] text-white text-xs cursor-pointer"
        >
          Open {topMod?.name ?? 'Top Module'}
        </button>
      </div>
    );
  }

  const contextNode: LaidOutNode | null =
    contextMenu?.target &&
    (contextMenu.target.kind === 'node' ||
      contextMenu.target.kind === 'expand_toggle' ||
      contextMenu.target.kind === 'port')
      ? contextMenu.target.node
      : null;
  const contextEdge: LaidOutEdge | null =
    contextMenu?.target && contextMenu.target.kind === 'edge' ? contextMenu.target.edge : null;
  const contextPort: LaidOutPort | null =
    contextMenu?.target && contextMenu.target.kind === 'port' ? contextMenu.target.port : null;

  return (
    <div ref={containerRef} className="relative flex-1 h-full overflow-hidden bg-[#1e1e1e]">
      <canvas
        ref={canvasRef}
        style={{ width: size.width, height: size.height }}
        className="block cursor-grab active:cursor-grabbing"
        onWheel={handleWheel}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onDoubleClick={handleDoubleClick}
        onContextMenu={handleContextMenu}
      />

      {/* Large flat module guard banner */}
      {viewGraph?.exceeds_auto_layout_limit && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#1e1e1e]/92 p-6">
          <div className="max-w-lg border border-[#ce9178]/50 bg-[#252526] rounded-[4px] p-5 shadow-2xl">
            <div className="flex items-start gap-3 mb-4">
              <AlertTriangle className="w-5 h-5 text-[#ce9178] shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-semibold text-[#d4d4d4]">
                  Large Flat Module ({viewGraph.total_module_cells.toLocaleString()} cells)
                </h2>
                <p className="text-xs text-[#858585] mt-1 leading-relaxed">
                  Module <span className="font-mono text-[#4ec9b0]">{viewGraph.root_module_name}</span>{' '}
                  exceeds the interactive ELK auto-layout threshold (1,500 cells). Explore it
                  smoothly using incremental cones or run the fast Rust layered layout.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={() => startConeFromPorts()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[2px] bg-[#0e639c] hover:bg-[#1177bb] text-white text-xs font-medium cursor-pointer"
              >
                <GitFork className="w-3.5 h-3.5" />
                Incremental Cone from Ports
              </button>
              <button
                onClick={() => setSearchOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[2px] bg-[#3c3c3c] hover:bg-[#4a4a4a] text-[#cccccc] text-xs font-medium cursor-pointer"
              >
                <Search className="w-3.5 h-3.5" />
                Pick Seed via Search (Ctrl+K)
              </button>
              <button
                onClick={() => refreshHierarchyView({ forceFast: true, fitAfter: true })}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[2px] bg-[#382a23] hover:bg-[#4a362c] text-[#ce9178] text-xs font-medium cursor-pointer border border-[#ce9178]/40"
              >
                <Zap className="w-3.5 h-3.5" />
                Fast Rust Full Layout
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Computing layout pill */}
      {layoutStatus === 'computing' && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 flex items-center gap-2 px-3 py-1 rounded-[3px] bg-[#252526] border border-[#007acc] shadow-lg text-xs text-[#9cdcfe]">
          <Loader2 className="w-3.5 h-3.5 animate-spin" />
          Computing orthogonal layout…
        </div>
      )}

      {/* Layout error banner */}
      {layoutStatus === 'error' && layoutError && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-[3px] bg-[#5a1d1d] border border-[#be1100] text-xs text-[#f48771] shadow-lg">
          Layout error: {layoutError}
        </div>
      )}

      {/* Cone truncation notice */}
      {viewGraph?.truncated && (
        <div className="absolute top-3 right-3 px-2.5 py-1 rounded-[3px] bg-[#382a23] border border-[#ce9178]/50 text-[0.7rem] text-[#ce9178]">
          Cone capped at {viewGraph.visible_cell_count} cells
        </div>
      )}

      {/* Floating hover tooltip */}
      {hoverInfo && !contextMenu && (
        <div
          className="pointer-events-none absolute z-20 px-2.5 py-1.5 rounded-[3px] bg-[#252526]/95 border border-[#454545] shadow-xl"
          style={{
            left: Math.min(hoverInfo.x, size.width - 240),
            top: Math.min(hoverInfo.y, size.height - 64),
          }}
        >
          <div className="text-[0.7rem] font-mono font-semibold text-[#d4d4d4]">{hoverInfo.title}</div>
          <div className="text-[0.65rem] font-mono text-[#858585]">{hoverInfo.subtitle}</div>
        </div>
      )}

      {/* Right-click VS Code context menu */}
      {contextMenu && (
        <div
          className="absolute z-30 min-w-[15rem] py-1 rounded-[4px] bg-[#252526] border border-[#454545] shadow-2xl text-xs"
          style={{
            left: Math.min(contextMenu.x, size.width - 280),
            top: Math.min(contextMenu.y, size.height - 320),
          }}
          onMouseLeave={() => setContextMenu(null)}
        >
          {contextNode && contextNode.kind === 'submodule' && (
            <>
              <button
                className="w-full px-3 py-1 text-left hover:bg-[#094771] hover:text-white flex items-center gap-2 text-[#cccccc] cursor-pointer"
                onClick={() => {
                  setContextMenu(null);
                  toggleExpandSubmodule(contextNode.instancePath);
                }}
              >
                {contextNode.isExpanded ? (
                  <Minimize2 className="w-3.5 h-3.5 text-[#4ec9b0]" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5 text-[#4ec9b0]" />
                )}
                {contextNode.isExpanded ? 'Collapse Module In-Place' : 'Expand Module In-Place'}
              </button>
              {contextNode.submoduleId !== null && (
                <>
                  <button
                    className="w-full px-3 py-1 text-left hover:bg-[#094771] hover:text-white flex items-center gap-2 text-[#cccccc] cursor-pointer"
                    onClick={() => {
                      setContextMenu(null);
                      openModule(contextNode.submoduleId!, contextNode.label);
                    }}
                  >
                    <Layers className="w-3.5 h-3.5 text-[#569cd6]" />
                    <span className="flex-1">Push Into Module</span>
                    <span className="text-[0.65rem] font-mono text-[#858585]">E</span>
                  </button>
                  <button
                    className="w-full px-3 py-1 text-left hover:bg-[#094771] hover:text-white flex items-center gap-2 text-[#cccccc] cursor-pointer"
                    onClick={() => {
                      setContextMenu(null);
                      openModuleInNewTab(contextNode.submoduleId!, contextNode.label);
                    }}
                  >
                    <ExternalLink className="w-3.5 h-3.5 text-[#9cdcfe]" />
                    <span className="flex-1">Open in New Tab</span>
                    <span className="text-[0.65rem] font-mono text-[#858585]">T</span>
                  </button>
                </>
              )}
              <div className="my-1 border-t border-[#454545]" />
            </>
          )}

          {contextNode && (
            <>
              <button
                className="w-full px-3 py-1 text-left hover:bg-[#094771] hover:text-white flex items-center gap-2 text-[#cccccc] cursor-pointer"
                onClick={() => {
                  setContextMenu(null);
                  isolateSelectedCone();
                }}
              >
                <GitFork className="w-3.5 h-3.5 text-[#ce9178]" />
                <span className="flex-1">Isolate Cone</span>
                <span className="text-[0.65rem] font-mono text-[#858585]">G</span>
              </button>
              <button
                className="w-full px-3 py-1 text-left hover:bg-[#094771] hover:text-white flex items-center gap-2 text-[#cccccc] cursor-pointer"
                onClick={() => {
                  setContextMenu(null);
                  expandSelectedCone('fan_in', 1, false);
                }}
              >
                <ArrowLeftToLine className="w-3.5 h-3.5 text-[#4ec9b0]" />
                <span className="flex-1">Expand Fan-In (1 hop)</span>
                <span className="text-[0.65rem] font-mono text-[#858585]">[</span>
              </button>
              <button
                className="w-full px-3 py-1 text-left hover:bg-[#094771] hover:text-white flex items-center gap-2 text-[#cccccc] cursor-pointer"
                onClick={() => {
                  setContextMenu(null);
                  expandSelectedCone('fan_in', 64, true);
                }}
              >
                <ArrowLeftToLine className="w-3.5 h-3.5 text-[#ce9178]" />
                <span className="flex-1">Expand Fan-In to FF</span>
                <span className="text-[0.65rem] font-mono text-[#858585]">Shift+[</span>
              </button>
              <button
                className="w-full px-3 py-1 text-left hover:bg-[#094771] hover:text-white flex items-center gap-2 text-[#cccccc] cursor-pointer"
                onClick={() => {
                  setContextMenu(null);
                  expandSelectedCone('fan_out', 1, false);
                }}
              >
                <ArrowRightToLine className="w-3.5 h-3.5 text-[#4ec9b0]" />
                <span className="flex-1">Expand Fan-Out (1 hop)</span>
                <span className="text-[0.65rem] font-mono text-[#858585]">]</span>
              </button>
              <button
                className="w-full px-3 py-1 text-left hover:bg-[#094771] hover:text-white flex items-center gap-2 text-[#cccccc] cursor-pointer"
                onClick={() => {
                  setContextMenu(null);
                  expandSelectedCone('fan_out', 64, true);
                }}
              >
                <ArrowRightToLine className="w-3.5 h-3.5 text-[#ce9178]" />
                <span className="flex-1">Expand Fan-Out to FF</span>
                <span className="text-[0.65rem] font-mono text-[#858585]">Shift+]</span>
              </button>
              {selectedNodeIds.length === 2 && (
                <button
                  className="w-full px-3 py-1 text-left hover:bg-[#094771] hover:text-white flex items-center gap-2 text-[#9cdcfe] cursor-pointer"
                  onClick={() => {
                    setContextMenu(null);
                    findShortestPathSelected();
                  }}
                >
                  <Route className="w-3.5 h-3.5" />
                  Find Shortest Path Between Selected
                </button>
              )}
              <div className="my-1 border-t border-[#454545]" />
              {contextNode.kind !== 'port' && (
                <button
                  className="w-full px-3 py-1 text-left hover:bg-[#094771] hover:text-white flex items-center gap-2 text-[#f48771] cursor-pointer"
                  onClick={() => {
                    setContextMenu(null);
                    hideSelected();
                  }}
                >
                  <EyeOff className="w-3.5 h-3.5" />
                  <span className="flex-1">Hide Selected</span>
                  <span className="text-[0.65rem] font-mono text-[#858585]">H</span>
                </button>
              )}
            </>
          )}

          {(contextEdge || contextPort?.logicalNetId) && (
            <button
              className="w-full px-3 py-1 text-left hover:bg-[#094771] hover:text-white flex items-center gap-2 text-[#ffcc00] cursor-pointer"
              onClick={() => {
                setContextMenu(null);
                if (contextEdge) {
                  selectNet(contextEdge.logicalNetId, contextEdge.moduleId, contextEdge.netId);
                } else if (contextPort?.logicalNetId && contextNode) {
                  selectNet(contextPort.logicalNetId, contextNode.moduleId, contextPort.netId);
                }
              }}
            >
              <Zap className="w-3.5 h-3.5" />
              Highlight Full Logical Net
            </button>
          )}

          {!contextNode && !contextEdge && (
            <>
              {breadcrumbs.length > 1 && (
                <button
                  className="w-full px-3 py-1 text-left hover:bg-[#094771] hover:text-white flex items-center gap-2 text-[#cccccc] cursor-pointer"
                  onClick={() => {
                    setContextMenu(null);
                    pushOutOfModule();
                  }}
                >
                  <CornerLeftUp className="w-3.5 h-3.5 text-[#4ec9b0]" />
                  <span className="flex-1">Push Out to Parent Module</span>
                  <span className="text-[0.65rem] font-mono text-[#858585]">Shift+E</span>
                </button>
              )}
              <button
                className="w-full px-3 py-1 text-left hover:bg-[#094771] hover:text-white flex items-center gap-2 text-[#cccccc] cursor-pointer"
                onClick={() => {
                  setContextMenu(null);
                  if (laidOutGraph) {
                    const fitted = computeFitCamera(laidOutGraph.bounds, size.width, size.height);
                    setCamera(fitted);
                    saveActiveTabCamera(fitted);
                  }
                }}
              >
                <Maximize2 className="w-3.5 h-3.5 text-[#9cdcfe]" />
                <span className="flex-1">Fit Schematic to View</span>
                <span className="text-[0.65rem] font-mono text-[#858585]">F</span>
              </button>
            </>
          )}
        </div>
      )}

      {/* Interactive Minimap */}
      {laidOutGraph && laidOutGraph.nodes.length > 0 && (
        <Minimap
          graph={laidOutGraph}
          camera={camera}
          viewportW={size.width}
          viewportH={size.height}
          highlightedNetId={highlightedNetId}
          onNavigate={handleMinimapNavigate}
        />
      )}
    </div>
  );
};
