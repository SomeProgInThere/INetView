import React from 'react';
import {
  ArrowLeftToLine,
  ArrowRightToLine,
  Box,
  FileBarChart2,
  GitFork,
  Maximize2,
  RotateCcw,
  SquareMinus,
  SquarePlus,
  Tag,
  Waypoints,
  X,
} from 'lucide-react';
import { useNetlistStore } from '../state/useNetlistStore';

export const EditorTabBar: React.FC = () => {
  const design = useNetlistStore((s) => s.design);
  const tabs = useNetlistStore((s) => s.tabs);
  const activeTabId = useNetlistStore((s) => s.activeTabId);
  const activeModuleId = useNetlistStore((s) => s.activeModuleId);
  const viewMode = useNetlistStore((s) => s.viewMode);
  const expandedPaths = useNetlistStore((s) => s.expandedPaths);
  const hiddenPaths = useNetlistStore((s) => s.hiddenPaths);
  const hiddenCellIds = useNetlistStore((s) => s.hiddenCellIds);
  const selectedNodeIds = useNetlistStore((s) => s.selectedNodeIds);
  const inspectedNet = useNetlistStore((s) => s.inspectedNet);
  const laidOutGraph = useNetlistStore((s) => s.laidOutGraph);
  const showGlobalNets = useNetlistStore((s) => s.showGlobalNets);
  const showNetLabels = useNetlistStore((s) => s.showNetLabels);

  const switchTab = useNetlistStore((s) => s.switchTab);
  const closeTab = useNetlistStore((s) => s.closeTab);
  const requestFit = useNetlistStore((s) => s.requestFit);
  const expandSelectedCone = useNetlistStore((s) => s.expandSelectedCone);
  const expandAllSubmodules = useNetlistStore((s) => s.expandAllSubmodules);
  const collapseAllSubmodules = useNetlistStore((s) => s.collapseAllSubmodules);
  const exitConeMode = useNetlistStore((s) => s.exitConeMode);
  const resetHidden = useNetlistStore((s) => s.resetHidden);
  const toggleGlobalNets = useNetlistStore((s) => s.toggleGlobalNets);
  const toggleNetLabels = useNetlistStore((s) => s.toggleNetLabels);

  if (!design) return null;

  const activeTab = tabs.find((t) => t.id === activeTabId);
  const isReportTab = activeTab?.kind === 'report';
  const canExpandCone = selectedNodeIds.length > 0 || inspectedNet !== null;
  const hiddenCount = viewMode === 'hierarchy' ? hiddenPaths.length : hiddenCellIds.length;
  const hasSubmodules = Boolean(
    design.modules.find((m) => m.id === activeModuleId)?.submodule_instance_count,
  );

  return (
    <div className="h-9 bg-[#252526] border-b border-[#2b2b2b] flex items-stretch shrink-0 select-none">
      {/* Scrollable VS Code Tabs */}
      <div className="flex-1 flex items-stretch overflow-x-auto min-w-0">
        {tabs.map((tab) => {
          const isActive = tab.id === activeTabId;
          return (
            <div
              key={tab.id}
              onClick={() => switchTab(tab.id)}
              onMouseDown={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  closeTab(tab.id);
                }
              }}
              className={`group relative flex items-center gap-1.5 px-3 min-w-[7rem] max-w-[14rem] border-r border-[#252526] cursor-pointer text-xs transition-colors ${
                isActive
                  ? 'bg-[#1e1e1e] text-white border-t-[2px] border-t-[#007acc]'
                  : 'bg-[#2d2d2d] text-[#969696] hover:bg-[#2a2d2e] hover:text-[#cccccc] border-t-[2px] border-t-transparent'
              }`}
              title={`${tab.title}${tab.kind === 'report' ? ' (Design Report)' : tab.viewMode === 'cone' ? ' (Cone Mode)' : ''}`}
            >
              {tab.kind === 'report' ? (
                <FileBarChart2 className="w-3.5 h-3.5 text-[#dcdcaa] shrink-0" />
              ) : tab.viewMode === 'cone' ? (
                <GitFork className="w-3.5 h-3.5 text-[#ce9178] shrink-0" />
              ) : (
                <Box className="w-3.5 h-3.5 text-[#4ec9b0] shrink-0" />
              )}
              <span className="font-mono truncate flex-1">{tab.title}</span>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  closeTab(tab.id);
                }}
                className={`p-0.5 rounded-[3px] hover:bg-[#3e3e42] cursor-pointer ${
                  isActive ? 'opacity-80 hover:opacity-100' : 'opacity-0 group-hover:opacity-80'
                }`}
                title="Close Tab (Ctrl+W)"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          );
        })}
      </div>

      {/* VS Code Editor Actions (top-right of editor tab bar) */}
      {!isReportTab && (
      <div className="flex items-center gap-0.5 px-2 bg-[#252526] border-l border-[#2b2b2b] shrink-0">
        {viewMode === 'cone' && (
          <button
            onClick={() => exitConeMode()}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[3px] bg-[#382a23] hover:bg-[#4a362c] border border-[#ce9178]/50 text-[0.68rem] text-[#ce9178] cursor-pointer mr-1"
            title="Exit Cone Mode back to full module hierarchy"
          >
            <GitFork className="w-3 h-3" />
            Exit Cone
          </button>
        )}

        {viewMode === 'hierarchy' && hasSubmodules && (
          <button
            onClick={() => expandAllSubmodules()}
            className="p-1 rounded-[3px] hover:bg-[#37373d] text-[#4ec9b0] cursor-pointer"
            title="Expand all submodules"
          >
            <SquarePlus className="w-3.5 h-3.5" />
          </button>
        )}

        {expandedPaths.length > 0 && viewMode === 'hierarchy' && (
          <button
            onClick={() => collapseAllSubmodules()}
            className="p-1 rounded-[3px] hover:bg-[#37373d] text-[#4ec9b0] cursor-pointer"
            title={`Collapse all expanded submodules (${expandedPaths.length})`}
          >
            <SquareMinus className="w-3.5 h-3.5" />
          </button>
        )}

        {hiddenCount > 0 && (
          <button
            onClick={() => resetHidden()}
            className="p-1 rounded-[3px] hover:bg-[#37373d] text-[#f48771] cursor-pointer"
            title={`Restore hidden cells (${hiddenCount})`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        )}

        <button
          onClick={() => expandSelectedCone('fan_in', 1, false)}
          disabled={!canExpandCone}
          className="p-1 rounded-[3px] hover:bg-[#37373d] disabled:opacity-30 text-[#4ec9b0] cursor-pointer"
          title="Expand Fan-In 1 hop ([) · Shift+[ to FF"
        >
          <ArrowLeftToLine className="w-3.5 h-3.5" />
        </button>

        <button
          onClick={() => expandSelectedCone('fan_out', 1, false)}
          disabled={!canExpandCone}
          className="p-1 rounded-[3px] hover:bg-[#37373d] disabled:opacity-30 text-[#4ec9b0] cursor-pointer"
          title="Expand Fan-Out 1 hop (]) · Shift+] to FF"
        >
          <ArrowRightToLine className="w-3.5 h-3.5" />
        </button>

        <button
          onClick={requestFit}
          disabled={!laidOutGraph}
          className="p-1 rounded-[3px] hover:bg-[#37373d] disabled:opacity-30 text-[#cccccc] cursor-pointer"
          title="Fit Schematic to View (F)"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>

        <div className="h-4 w-px bg-[#3e3e42] mx-0.5" />

        <button
          onClick={() => toggleGlobalNets()}
          className={`p-1 rounded-[3px] cursor-pointer ${
            showGlobalNets
              ? 'bg-[#094771] text-white'
              : 'hover:bg-[#37373d] text-[#858585] hover:text-[#cccccc]'
          }`}
          title="Toggle Global Nets Routing (clk/rst/power)"
        >
          <Waypoints className="w-3.5 h-3.5" />
        </button>

        <button
          onClick={toggleNetLabels}
          className={`p-1 rounded-[3px] cursor-pointer ${
            showNetLabels
              ? 'bg-[#094771] text-white'
              : 'hover:bg-[#37373d] text-[#858585] hover:text-[#cccccc]'
          }`}
          title="Toggle Wire Net Labels"
        >
          <Tag className="w-3.5 h-3.5" />
        </button>
      </div>
      )}
    </div>
  );
};
