import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownAZ,
  ArrowUpDown,
  Box,
  Calculator,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  Clock,
  Cpu,
  Database,
  ExternalLink,
  GitMerge,
  Grid2x2,
  Layers,
  Radio,
  Square,
} from 'lucide-react';
import { api } from '../api/bridge';
import { DARK_PALETTE, formatBitRange } from '../renderer/symbols';
import { useNetlistStore } from '../state/useNetlistStore';
import type { CellCategory, HierarchyChildrenResponse, HierarchyItem } from '../types/netlist';

type OutlineSortMode = 'category' | 'name' | 'type';

interface FlatOutlineRow {
  key: string;
  kind: 'submodule' | 'cell';
  item: HierarchyItem;
  parentKey: string | null;
  isOpen: boolean;
}

const SORT_LABELS: Record<OutlineSortMode, string> = {
  category: 'Category (Submodules → Cells)',
  name: 'Name (A–Z)',
  type: 'Type',
};

const SORT_ORDER: OutlineSortMode[] = ['category', 'name', 'type'];

function renderCategoryIcon(category: CellCategory, sizeClass = 'w-3.5 h-3.5'): React.ReactNode {
  const color = DARK_PALETTE.familyColors[category]?.stroke ?? DARK_PALETTE.familyColors.generic.stroke;
  const props = { className: `${sizeClass} shrink-0`, style: { color } };
  switch (category) {
    case 'module':
      return <Box {...props} />;
    case 'sequential':
      return <Clock {...props} />;
    case 'mux':
      return <GitMerge {...props} />;
    case 'datapath':
      return <Calculator {...props} />;
    case 'memory':
      return <Database {...props} />;
    case 'fpga_lut':
      return <Grid2x2 {...props} />;
    case 'logic':
      return <Cpu {...props} />;
    default:
      return <Square {...props} />;
  }
}

function sortItems(items: HierarchyItem[], sortMode: OutlineSortMode): HierarchyItem[] {
  if (sortMode === 'category') return items;
  const copy = [...items];
  if (sortMode === 'name') {
    copy.sort((a, b) => a.display_name.localeCompare(b.display_name));
  } else {
    copy.sort(
      (a, b) =>
        a.display_type.localeCompare(b.display_type) ||
        a.display_name.localeCompare(b.display_name),
    );
  }
  return copy;
}

export const HierarchyPanel: React.FC = () => {
  const design = useNetlistStore((s) => s.design);
  const activeModuleId = useNetlistStore((s) => s.activeModuleId);
  const activeActivity = useNetlistStore((s) => s.activeActivity);
  const hierarchySectionOpen = useNetlistStore((s) => s.hierarchySectionOpen);
  const toggleHierarchySection = useNetlistStore((s) => s.toggleHierarchySection);
  const selectedNodeIds = useNetlistStore((s) => s.selectedNodeIds);
  const laidOutGraph = useNetlistStore((s) => s.laidOutGraph);
  const inspectedCell = useNetlistStore((s) => s.inspectedCell);
  const highlightedNetId = useNetlistStore((s) => s.highlightedNetId);

  const openModule = useNetlistStore((s) => s.openModule);
  const openModuleInNewTab = useNetlistStore((s) => s.openModuleInNewTab);
  const focusCellId = useNetlistStore((s) => s.focusCellId);
  const selectNet = useNetlistStore((s) => s.selectNet);
  const openNetInCone = useNetlistStore((s) => s.openNetInCone);
  const openCellInCone = useNetlistStore((s) => s.openCellInCone);

  const [filter, setFilter] = useState('');
  const [sortMode, setSortMode] = useState<OutlineSortMode>('category');
  const [rootChildren, setRootChildren] = useState<HierarchyChildrenResponse | null>(null);
  const [activeModuleChildren, setActiveModuleChildren] =
    useState<HierarchyChildrenResponse | null>(null);
  const [expandedNodes, setExpandedNodes] = useState<Record<string, HierarchyChildrenResponse>>({});
  const [loadingKeys, setLoadingKeys] = useState<Record<string, boolean>>({});
  const [activeRowKey, setActiveRowKey] = useState<string | null>(null);

  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  // Always anchor the Hierarchy tree at the top module; only reset when a new design loads
  useEffect(() => {
    if (!design) {
      setRootChildren(null);
      setExpandedNodes({});
      return;
    }
    let cancelled = false;
    api
      .getHierarchyChildren(design.default_top_module, '', 250, 250)
      .then((res) => {
        if (!cancelled) {
          setRootChildren(res);
          setExpandedNodes({});
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [design]);

  // Separate children fetch strictly for the Nets & Ports view
  useEffect(() => {
    if (!design || activeModuleId === null) {
      setActiveModuleChildren(null);
      return;
    }
    let cancelled = false;
    api
      .getHierarchyChildren(activeModuleId, '', 250, 250)
      .then((res) => {
        if (!cancelled) {
          setActiveModuleChildren(res);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [design, activeModuleId]);

  const primarySelectedNode = useMemo(() => {
    if (!laidOutGraph || selectedNodeIds.length === 0) return null;
    const primaryId = selectedNodeIds[selectedNodeIds.length - 1];
    return laidOutGraph.nodeById[primaryId] ?? null;
  }, [laidOutGraph, selectedNodeIds]);

  const selectedKey = useMemo(() => {
    if (primarySelectedNode && primarySelectedNode.cellId !== null) {
      return `${primarySelectedNode.moduleId}:${primarySelectedNode.cellId}`;
    }
    if (inspectedCell) {
      return `${inspectedCell.module_id}:${inspectedCell.cell_id}`;
    }
    return null;
  }, [primarySelectedNode, inspectedCell]);

  const toggleSubmoduleTree = async (item: HierarchyItem) => {
    if (!design) return;
    if (expandedNodes[item.path]) {
      setExpandedNodes((prev) => {
        const next = { ...prev };
        delete next[item.path];
        return next;
      });
      return;
    }
    setLoadingKeys((p) => ({ ...p, [item.path]: true }));
    try {
      const res = await api.getHierarchyChildren(design.default_top_module, item.path, 120, 60);
      setExpandedNodes((prev) => ({ ...prev, [item.path]: res }));
    } finally {
      setLoadingKeys((p) => ({ ...p, [item.path]: false }));
    }
  };

  const cycleSortMode = () => {
    setSortMode((prev) => {
      const idx = SORT_ORDER.indexOf(prev);
      return SORT_ORDER[(idx + 1) % SORT_ORDER.length];
    });
  };

  const topTitle =
    activeActivity === 'hierarchy'
      ? 'EXPLORER'
      : activeActivity === 'nets'
        ? 'NETS & PORTS'
        : 'ALL MODULES';

  const sectionTitle =
    activeActivity === 'hierarchy'
      ? 'HIERARCHY'
      : activeActivity === 'nets'
        ? 'NETS & PORTS'
        : 'MODULES';

  const q = filter.trim().toLowerCase();

  const visibleRows = useMemo<FlatOutlineRow[]>(() => {
    if (activeActivity !== 'hierarchy' || !rootChildren) return [];
    const rows: FlatOutlineRow[] = [];
    const collect = (data: HierarchyChildrenResponse, parentKey: string | null) => {
      const subs = sortItems(data.submodules, sortMode);
      const leaves = sortItems(data.leaf_cells, sortMode);
      for (const sub of subs) {
        const key = `${sub.module_id}:${sub.cell_id}`;
        const isOpen = Boolean(expandedNodes[sub.path]);
        rows.push({ key, kind: 'submodule', item: sub, parentKey, isOpen });
        if (isOpen && expandedNodes[sub.path]) {
          collect(expandedNodes[sub.path], key);
        }
      }
      for (const leaf of leaves) {
        const key = `${leaf.module_id}:${leaf.cell_id}`;
        rows.push({ key, kind: 'cell', item: leaf, parentKey, isOpen: false });
      }
    };
    collect(rootChildren, null);
    return rows;
  }, [activeActivity, rootChildren, expandedNodes, sortMode]);

  const setRowRef = (key: string) => (el: HTMLDivElement | null) => {
    if (el) {
      rowRefs.current.set(key, el);
    } else {
      rowRefs.current.delete(key);
    }
  };

  const focusRow = (row: FlatOutlineRow) => {
    setActiveRowKey(row.key);
    void focusCellId(row.item.module_id, row.item.cell_id);
    requestAnimationFrame(() => {
      rowRefs.current.get(row.key)?.scrollIntoView({ block: 'nearest' });
    });
  };

  const handleTreeKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (activeActivity !== 'hierarchy' || visibleRows.length === 0) return;

    const currentKey = activeRowKey ?? selectedKey;
    const currentIdx = currentKey ? visibleRows.findIndex((r) => r.key === currentKey) : -1;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      const nextIdx = currentIdx < visibleRows.length - 1 ? currentIdx + 1 : 0;
      focusRow(visibleRows[nextIdx]);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      const prevIdx = currentIdx > 0 ? currentIdx - 1 : visibleRows.length - 1;
      focusRow(visibleRows[prevIdx]);
    } else if (e.key === 'ArrowRight') {
      if (currentIdx === -1) return;
      const row = visibleRows[currentIdx];
      if (row.kind !== 'submodule') return;
      e.preventDefault();
      e.stopPropagation();
      if (!row.isOpen) {
        void toggleSubmoduleTree(row.item);
      } else if (visibleRows[currentIdx + 1]?.parentKey === row.key) {
        focusRow(visibleRows[currentIdx + 1]);
      }
    } else if (e.key === 'ArrowLeft') {
      if (currentIdx === -1) return;
      const row = visibleRows[currentIdx];
      e.preventDefault();
      e.stopPropagation();
      if (row.kind === 'submodule' && row.isOpen) {
        void toggleSubmoduleTree(row.item);
      } else if (row.parentKey) {
        const parentRow = visibleRows.find((r) => r.key === row.parentKey);
        if (parentRow) focusRow(parentRow);
      }
    } else if (e.key === 'Enter') {
      if (currentIdx === -1) return;
      const row = visibleRows[currentIdx];
      e.preventDefault();
      e.stopPropagation();
      if (row.kind === 'submodule' && row.item.submodule_id !== null) {
        void openModule(row.item.submodule_id, row.item.name);
      } else {
        void focusCellId(row.item.module_id, row.item.cell_id);
      }
    }
  };

  const renderTreeLevel = (data: HierarchyChildrenResponse, depth: number) => {
    const subs = sortItems(data.submodules, sortMode);
    const leaves = sortItems(data.leaf_cells, sortMode);

    return (
      <div>
        {subs.map((sub) => {
          const rowKey = `${sub.module_id}:${sub.cell_id}`;
          const isOpen = Boolean(expandedNodes[sub.path]);
          const isLoading = Boolean(loadingKeys[sub.path]);
          const isSelected = selectedKey === rowKey;
          return (
            <div key={sub.path}>
              <div
                ref={setRowRef(rowKey)}
                className={`group flex items-center gap-1 py-1 px-2 cursor-pointer text-xs ${
                  isSelected
                    ? 'bg-[#094771] text-white'
                    : 'hover:bg-[#2a2d2e] text-[#cccccc]'
                }`}
                style={{ paddingLeft: `${depth === 0 ? 0.35 : 0.3}rem` }}
                onClick={() => {
                  setActiveRowKey(rowKey);
                  void focusCellId(sub.module_id, sub.cell_id);
                }}
                onDoubleClick={() => {
                  if (sub.submodule_id !== null) {
                    void openModule(sub.submodule_id, sub.name);
                  }
                }}
              >
                <button
                  className={`p-0.5 cursor-pointer ${
                    isSelected ? 'text-white' : 'text-[#858585] hover:text-white'
                  }`}
                  onClick={(e) => {
                    e.stopPropagation();
                    void toggleSubmoduleTree(sub);
                  }}
                  title="Expand hierarchy"
                >
                  {isOpen ? (
                    <ChevronDown className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5" />
                  )}
                </button>
                {renderCategoryIcon(sub.category, 'w-3.5 h-3.5')}
                <span className="truncate font-mono" title={sub.name}>
                  {sub.display_name}
                </span>
                <span
                  className={`ml-auto text-[0.65rem] font-mono truncate max-w-[6rem] ${
                    isSelected ? 'text-[#d4d4d4]' : 'text-[#858585]'
                  }`}
                  title={sub.cell_type}
                >
                  {isLoading ? '…' : `${sub.display_type} (${sub.child_cell_count})`}
                </span>
                {sub.submodule_id !== null && (
                  <button
                    className={`opacity-0 group-hover:opacity-100 p-0.5 cursor-pointer ${
                      isSelected ? 'text-white' : 'text-[#858585] hover:text-white'
                    }`}
                    title="Open module in new tab (T)"
                    onClick={(e) => {
                      e.stopPropagation();
                      void openModuleInNewTab(sub.submodule_id!, sub.name);
                    }}
                  >
                    <ExternalLink className="w-3 h-3" />
                  </button>
                )}
              </div>
              {isOpen && expandedNodes[sub.path] && (
                <div className="ml-3.5 pl-1 border-l border-[#3e3e42]/70">
                  {renderTreeLevel(expandedNodes[sub.path], depth + 1)}
                </div>
              )}
            </div>
          );
        })}

        {leaves.map((cell) => {
          const rowKey = `${cell.module_id}:${cell.cell_id}`;
          const isSelected = selectedKey === rowKey;
          return (
            <div
              key={rowKey}
              ref={setRowRef(rowKey)}
              className={`group flex items-center gap-1.5 py-0.5 px-2 cursor-pointer text-xs ${
                isSelected
                  ? 'bg-[#094771] text-white'
                  : 'hover:bg-[#2a2d2e] text-[#cccccc]'
              }`}
              style={{ paddingLeft: `${depth === 0 ? 1.45 : 1.35}rem` }}
              onClick={() => {
                setActiveRowKey(rowKey);
                void focusCellId(cell.module_id, cell.cell_id);
              }}
              onDoubleClick={() => void openCellInCone(cell.module_id, cell.cell_id, 1)}
              title={`${cell.name} (${cell.cell_type})\nClick to focus · Double-click to open cone`}
            >
              {renderCategoryIcon(cell.category, 'w-3 h-3')}
              <span className="truncate font-mono">{cell.display_name}</span>
              <span
                className={`ml-auto text-[0.65rem] font-mono shrink-0 ${
                  isSelected ? 'text-[#d4d4d4]' : 'text-[#858585]'
                }`}
                title={cell.cell_type}
              >
                {cell.display_type}
              </span>
            </div>
          );
        })}

        {data.total_leaf_cells > data.leaf_cells.length && (
          <div
            className="text-[0.65rem] text-[#858585] italic py-1"
            style={{ paddingLeft: `${depth === 0 ? 1.45 : 1.35}rem` }}
          >
            Showing {data.leaf_cells.length} of {data.total_leaf_cells.toLocaleString()} leaf cells
            (use Ctrl+K to search all)
          </div>
        )}
      </div>
    );
  };

  return (
    <div className={`${hierarchySectionOpen ? 'h-full' : ''} flex flex-col bg-[#252526]`}>
      {/* VS Code Top Sidebar Title */}
      <div className="h-8 px-3 flex items-center text-[0.68rem] font-semibold tracking-wider text-[#bbbbbb] shrink-0 select-none">
        {topTitle}
      </div>

      {/* Collapsible VS Code Outline-style Section Header */}
      <div className="h-8 px-2 bg-[#252526] border-t border-b border-[#2b2b2b] hover:bg-[#2a2d2e] flex items-center gap-1 shrink-0 select-none">
        <button
          onClick={toggleHierarchySection}
          className="flex-1 min-w-0 h-full flex items-center gap-1 text-[0.68rem] font-semibold tracking-wider text-[#bbbbbb] cursor-pointer text-left"
          title={`Toggle ${sectionTitle}`}
        >
          {hierarchySectionOpen ? (
            <ChevronDown className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 shrink-0" />
          )}
          <span className="truncate">{sectionTitle}</span>
        </button>

        {design && activeActivity === 'hierarchy' && (
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              onClick={(e) => {
                e.stopPropagation();
                cycleSortMode();
              }}
              className={`p-1 rounded-[3px] cursor-pointer ${
                sortMode !== 'category'
                  ? 'text-[#4fc1ff] bg-[#094771]/40 hover:bg-[#094771]/60'
                  : 'text-[#858585] hover:bg-[#37373d] hover:text-white'
              }`}
              title={`Sort: ${SORT_LABELS[sortMode]} (click to cycle)`}
            >
              {sortMode === 'name' ? (
                <ArrowDownAZ className="w-3.5 h-3.5" />
              ) : (
                <ArrowUpDown className="w-3.5 h-3.5" />
              )}
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                setExpandedNodes({});
              }}
              className="p-1 rounded-[3px] text-[#858585] hover:bg-[#37373d] hover:text-white cursor-pointer"
              title="Collapse All"
            >
              <ChevronsDownUp className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Collapsible Body */}
      {hierarchySectionOpen && (
        !design ? (
          <div className="flex-1 flex flex-col items-center justify-center p-4 text-center text-[#858585]">
            <Layers className="w-7 h-7 mb-2 opacity-40" />
            <p className="text-xs">Open a Yosys JSON netlist to browse hierarchy and nets.</p>
          </div>
        ) : (
          <>
            {activeActivity !== 'hierarchy' && (
              <div className="p-2 border-b border-[#2b2b2b] shrink-0">
                <input
                  type="text"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  placeholder={`Filter ${activeActivity}…`}
                  className="w-full px-2 py-1 text-xs bg-[#3c3c3c] border border-transparent focus:border-[#007fd4] rounded-[2px] text-[#cccccc] placeholder-[#858585] focus:outline-none"
                />
              </div>
            )}

            {/* Scrollable Outline Tree */}
            <div
              tabIndex={0}
              onKeyDown={handleTreeKeyDown}
              className="flex-1 overflow-y-auto py-1 focus:outline-none"
            >
              {activeActivity === 'hierarchy' && rootChildren && (
                <div>
                  <div
                    onClick={() =>
                      void openModule(rootChildren.module_id, rootChildren.module_name, true)
                    }
                    title="Click to open top module schematic"
                    className="group px-2.5 py-1 text-xs font-semibold text-[#4ec9b0] hover:bg-[#2a2d2e] cursor-pointer flex items-center gap-1.5"
                  >
                    <Box className="w-3.5 h-3.5 shrink-0" />
                    <span className="font-mono truncate">{rootChildren.module_name}</span>
                    <span className="ml-auto text-[0.65rem] font-mono text-[#858585] shrink-0">
                      {rootChildren.ports.length}p · {rootChildren.submodules.length}m ·{' '}
                      {rootChildren.total_leaf_cells}c
                    </span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        void openModuleInNewTab(rootChildren.module_id, rootChildren.module_name);
                      }}
                      title="Open top module in new tab"
                      className="opacity-0 group-hover:opacity-100 p-0.5 text-[#858585] hover:text-white cursor-pointer"
                    >
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  </div>
                  {renderTreeLevel(rootChildren, 0)}
                </div>
              )}

              {activeActivity === 'nets' && activeModuleChildren && (
                <div className="space-y-0.5">
                  {activeModuleChildren.ports.length > 0 && (
                    <div className="px-3 pt-1 pb-0.5 text-[0.65rem] font-semibold uppercase tracking-wider text-[#858585]">
                      Ports ({activeModuleChildren.ports.length})
                    </div>
                  )}
                  {activeModuleChildren.ports
                    .filter((p) => !q || p.name.toLowerCase().includes(q))
                    .map((p) => (
                      <div
                        key={`p:${p.id}`}
                        className="flex items-center gap-1.5 px-3 py-1 text-xs hover:bg-[#2a2d2e] cursor-pointer"
                        onClick={() => {
                          const node = useNetlistStore
                            .getState()
                            .laidOutGraph?.nodes.find((n) => n.portId === p.id);
                          if (node) {
                            void useNetlistStore.getState().selectNodes([node.id]);
                            useNetlistStore.getState().focusNode(node.id);
                          }
                        }}
                      >
                        <Radio
                          className={`w-3 h-3 shrink-0 ${
                            p.direction === 'input'
                              ? 'text-[#4ec9b0]'
                              : p.direction === 'output'
                                ? 'text-[#ce9178]'
                                : 'text-[#c586c0]'
                          }`}
                        />
                        <span className="font-mono truncate text-[#cccccc]">{p.name}</span>
                        <span className="ml-auto text-[0.65rem] font-mono text-[#858585] shrink-0">
                          {p.direction === 'input' ? 'IN' : p.direction === 'output' ? 'OUT' : 'IO'}
                          {formatBitRange(p.width)}
                        </span>
                      </div>
                    ))}

                  <div className="px-3 pt-2 pb-0.5 text-[0.65rem] font-semibold uppercase tracking-wider text-[#858585]">
                    Nets ({activeModuleChildren.total_nets.toLocaleString()})
                  </div>
                  {activeModuleChildren.nets
                    .filter((n) => !q || n.name.toLowerCase().includes(q))
                    .map((n) => {
                      const logicalId = `m${activeModuleChildren.module_id}:n${n.id}`;
                      const isNetSelected = highlightedNetId === logicalId;
                      return (
                        <div
                          key={`n:${n.id}`}
                          className={`flex items-center gap-1.5 px-3 py-1 text-xs cursor-pointer ${
                            isNetSelected
                              ? 'bg-[#094771] text-white'
                              : 'hover:bg-[#2a2d2e] text-[#cccccc]'
                          }`}
                          onClick={() =>
                            void selectNet(logicalId, activeModuleChildren.module_id, n.id)
                          }
                          onDoubleClick={() =>
                            void openNetInCone(activeModuleChildren.module_id, n.id)
                          }
                          title="Click to highlight net · Double-click to trace net in Cone View"
                        >
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              n.is_global
                                ? 'bg-[#569cd6]'
                                : n.width > 1
                                  ? 'bg-[#9cdcfe]'
                                  : 'bg-[#858585]'
                            }`}
                          />
                          <span className="font-mono truncate">{n.name}</span>
                          <span
                            className={`ml-auto text-[0.65rem] font-mono shrink-0 ${
                              isNetSelected ? 'text-[#d4d4d4]' : 'text-[#858585]'
                            }`}
                          >
                            {n.width > 1 ? `${formatBitRange(n.width)} ` : ''}fo:{n.fanout}
                          </span>
                        </div>
                      );
                    })}
                </div>
              )}

              {activeActivity === 'modules' && (
                <div className="space-y-0.5">
                  {design.modules
                    .filter((m) => !q || m.name.toLowerCase().includes(q))
                    .map((m) => {
                      const isActive = m.id === activeModuleId;
                      return (
                        <div
                          key={m.id}
                          onClick={() => void openModule(m.id, m.name, true)}
                          className={`group flex items-center gap-1.5 px-3 py-1.5 cursor-pointer text-xs ${
                            isActive
                              ? 'bg-[#094771] text-white'
                              : 'hover:bg-[#2a2d2e] text-[#cccccc]'
                          }`}
                        >
                          <Box className="w-3.5 h-3.5 text-[#4ec9b0] shrink-0" />
                          <span className="font-mono truncate">{m.name}</span>
                          {m.is_top && (
                            <span className="px-1 text-[0.6rem] uppercase rounded-[2px] bg-[#4ec9b0]/20 text-[#4ec9b0]">
                              top
                            </span>
                          )}
                          <span className="ml-auto text-[0.65rem] font-mono text-[#858585] shrink-0">
                            {m.cell_count.toLocaleString()}c
                          </span>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              void openModuleInNewTab(m.id, m.name);
                            }}
                            className="opacity-0 group-hover:opacity-100 p-0.5 text-[#cccccc] hover:text-white cursor-pointer"
                            title="Open module in new tab"
                          >
                            <ExternalLink className="w-3 h-3" />
                          </button>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          </>
        )
      )}
    </div>
  );
};
