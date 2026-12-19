import React, { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { api } from '../api/bridge';
import { exportGraphToPngBytes, exportGraphToSvgBytes } from '../renderer/export';
import { useNetlistStore } from '../state/useNetlistStore';
import { ActivityBar } from './ActivityBar';
import { DesignReportView } from './DesignReportView';
import { EditorTabBar } from './EditorTabBar';
import { HierarchyPanel } from './HierarchyPanel';
import { InspectorPanel } from './InspectorPanel';
import { MenuBar } from './MenuBar';
import { SchematicViewport } from './SchematicViewport';
import { SearchPalette } from './SearchPalette';
import { SourceDrawer } from './SourceDrawer';
import { StatusBar } from './StatusBar';

export const Workbench: React.FC = () => {
  const design = useNetlistStore((s) => s.design);
  const loadingDesign = useNetlistStore((s) => s.loadingDesign);
  const error = useNetlistStore((s) => s.error);
  const breadcrumbs = useNetlistStore((s) => s.breadcrumbs);
  const tabs = useNetlistStore((s) => s.tabs);
  const activeTabId = useNetlistStore((s) => s.activeTabId);
  const isReportTab = tabs.find((t) => t.id === activeTabId)?.kind === 'report';
  const selectedNodeIds = useNetlistStore((s) => s.selectedNodeIds);
  const laidOutGraph = useNetlistStore((s) => s.laidOutGraph);
  const highlightedNetId = useNetlistStore((s) => s.highlightedNetId);
  const showNetLabels = useNetlistStore((s) => s.showNetLabels);
  const primarySidebarOpen = useNetlistStore((s) => s.primarySidebarOpen);
  const hierarchySectionOpen = useNetlistStore((s) => s.hierarchySectionOpen);
  const secondarySidebarOpen = useNetlistStore((s) => s.secondarySidebarOpen);
  const bottomPanelOpen = useNetlistStore((s) => s.bottomPanelOpen);

  const openFile = useNetlistStore((s) => s.openFile);
  const openFileWithDialog = useNetlistStore((s) => s.openFileWithDialog);
  const loadSrcRoot = useNetlistStore((s) => s.loadSrcRoot);
  const jumpToBreadcrumb = useNetlistStore((s) => s.jumpToBreadcrumb);
  const setSearchOpen = useNetlistStore((s) => s.setSearchOpen);
  const requestFit = useNetlistStore((s) => s.requestFit);
  const requestZoomToSelection = useNetlistStore((s) => s.requestZoomToSelection);
  const expandSelectedCone = useNetlistStore((s) => s.expandSelectedCone);
  const isolateSelectedCone = useNetlistStore((s) => s.isolateSelectedCone);
  const pushIntoSelectedModule = useNetlistStore((s) => s.pushIntoSelectedModule);
  const pushOutOfModule = useNetlistStore((s) => s.pushOutOfModule);
  const openSelectedInNewTab = useNetlistStore((s) => s.openSelectedInNewTab);
  const closeTab = useNetlistStore((s) => s.closeTab);
  const cycleTab = useNetlistStore((s) => s.cycleTab);
  const togglePrimarySidebar = useNetlistStore((s) => s.togglePrimarySidebar);
  const toggleSecondarySidebar = useNetlistStore((s) => s.toggleSecondarySidebar);
  const toggleBottomPanel = useNetlistStore((s) => s.toggleBottomPanel);
  const hideSelected = useNetlistStore((s) => s.hideSelected);
  const clearSelection = useNetlistStore((s) => s.clearSelection);

  // Default sidebar dimensions scaled for the 1.25x UI chrome
  const [leftWidth, setLeftWidth] = useState(310);
  const [propertiesHeight, setPropertiesHeight] = useState(320);
  const [rightPanelWidth, setRightPanelWidth] = useState(380);
  const [exportMsg, setExportMsg] = useState<string | null>(null);

  // Auto-load CLI file, initial src root & subscribe to native Tauri file drag-drop
  useEffect(() => {
    void loadSrcRoot();
    api.getInitialFile().then((initial) => {
      if (initial) {
        openFile(initial);
      }
    });

    let unlisten: (() => void) | undefined;
    api
      .onFileDrop((paths) => {
        const jsonPath = paths.find((p) => p.toLowerCase().endsWith('.json')) ?? paths[0];
        if (jsonPath) {
          openFile(jsonPath);
        }
      })
      .then((fn) => {
        unlisten = fn;
      });

    return () => {
      unlisten?.();
    };
  }, [openFile, loadSrcRoot]);

  // Global VS Code + Vivado keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const inInput = tag === 'INPUT' || tag === 'TEXTAREA';
      const mod = e.ctrlKey || e.metaKey;

      if (mod && (e.key.toLowerCase() === 'k' || e.key.toLowerCase() === 'p')) {
        e.preventDefault();
        setSearchOpen(true);
        return;
      }
      if (mod && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        openFileWithDialog();
        return;
      }
      if (mod && e.altKey && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        toggleSecondarySidebar();
        return;
      }
      if (mod && !e.altKey && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        togglePrimarySidebar();
        return;
      }
      if (mod && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        toggleBottomPanel();
        return;
      }
      if (mod && e.key.toLowerCase() === 'w') {
        if (activeTabId) {
          e.preventDefault();
          closeTab(activeTabId);
        }
        return;
      }
      if (mod && e.key === 'Tab') {
        e.preventDefault();
        cycleTab(e.shiftKey ? -1 : 1);
        return;
      }

      if (inInput) return;

      if (e.key === 'Escape') {
        clearSelection();
        return;
      }
      if (mod || e.altKey || isReportTab) return;

      const lower = e.key.toLowerCase();
      if (lower === 'f') {
        e.preventDefault();
        requestFit();
      } else if (lower === 'z') {
        e.preventDefault();
        requestZoomToSelection();
      } else if (lower === 'e') {
        e.preventDefault();
        if (e.shiftKey) {
          pushOutOfModule();
        } else {
          pushIntoSelectedModule();
        }
      } else if (lower === 't') {
        e.preventDefault();
        openSelectedInNewTab();
      } else if (lower === 'g') {
        e.preventDefault();
        isolateSelectedCone();
      } else if (e.code === 'BracketLeft' || e.key === '[' || e.key === '{') {
        e.preventDefault();
        const toFF = e.shiftKey || e.key === '{';
        expandSelectedCone('fan_in', toFF ? 64 : 1, toFF);
      } else if (e.code === 'BracketRight' || e.key === ']' || e.key === '}') {
        e.preventDefault();
        const toFF = e.shiftKey || e.key === '}';
        expandSelectedCone('fan_out', toFF ? 64 : 1, toFF);
      } else if (lower === 'h') {
        if (selectedNodeIds.length > 0) {
          e.preventDefault();
          hideSelected();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    setSearchOpen,
    openFileWithDialog,
    togglePrimarySidebar,
    toggleSecondarySidebar,
    toggleBottomPanel,
    closeTab,
    cycleTab,
    activeTabId,
    clearSelection,
    requestFit,
    requestZoomToSelection,
    pushIntoSelectedModule,
    pushOutOfModule,
    openSelectedInNewTab,
    isolateSelectedCone,
    expandSelectedCone,
    hideSelected,
    selectedNodeIds.length,
    isReportTab,
  ]);

  const handleExport = async (format: 'svg' | 'png') => {
    if (!laidOutGraph) return;
    const baseName = breadcrumbs[breadcrumbs.length - 1]?.label ?? 'schematic';
    const dest = await api.saveExportDialog(`${baseName}.${format}`, format);
    if (!dest) return;
    try {
      const bytes =
        format === 'svg'
          ? exportGraphToSvgBytes(laidOutGraph, highlightedNetId)
          : await exportGraphToPngBytes(laidOutGraph, highlightedNetId, showNetLabels);
      await api.saveExportedFile(dest, bytes);
      setExportMsg(`Saved ${format.toUpperCase()}`);
      setTimeout(() => setExportMsg(null), 2400);
    } catch (err) {
      setExportMsg(`Export failed: ${err instanceof Error ? err.message : String(err)}`);
      setTimeout(() => setExportMsg(null), 3500);
    }
  };

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = leftWidth;
    const onMove = (ev: MouseEvent) => {
      const dx = ev.clientX - startX;
      setLeftWidth(Math.max(220, Math.min(540, startW + dx)));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startPropertiesResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = propertiesHeight;
    const onMove = (ev: MouseEvent) => {
      const dy = startY - ev.clientY;
      setPropertiesHeight(Math.max(140, Math.min(600, startH + dy)));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startRightPanelResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = rightPanelWidth;
    const onMove = (ev: MouseEvent) => {
      const dx = startX - ev.clientX;
      setRightPanelWidth(Math.max(260, Math.min(760, startW + dx)));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  return (
    <div className="h-screen w-screen flex flex-col bg-[#1e1e1e] text-[#cccccc] overflow-hidden">
      {/* VS Code Top Title & Dropdown Menu Bar */}
      <MenuBar onExport={handleExport} exportMsg={exportMsg} />

      {/* Error / Loading Strip */}
      {error && (
        <div className="px-3 py-1 bg-[#5a1d1d] border-b border-[#be1100] text-xs text-[#f48771] shrink-0">
          Error loading netlist: {error}
        </div>
      )}
      {loadingDesign && (
        <div className="px-3 py-1 bg-[#094771] border-b border-[#007acc] text-xs text-white font-mono shrink-0">
          Parsing and indexing Yosys JSON netlist in Rust…
        </div>
      )}

      {/* Main VS Code Workbench Body */}
      <div className="flex-1 flex min-h-0">
        {/* Far-Left Activity Bar */}
        <ActivityBar />

        {/* Collapsible Primary Sidebar (Explorer + Integrated Properties Pane) */}
        {primarySidebarOpen && (
          <>
            <div style={{ width: leftWidth }} className="h-full shrink-0 flex flex-col bg-[#252526]">
              {hierarchySectionOpen && secondarySidebarOpen ? (
                <>
                  <div className="flex-1 min-h-0 overflow-hidden">
                    <HierarchyPanel />
                  </div>
                  <div
                    onMouseDown={startPropertiesResize}
                    className="h-[3px] cursor-row-resize bg-[#2b2b2b] hover:bg-[#007fd4] transition-colors shrink-0"
                  />
                  <div style={{ height: propertiesHeight }} className="shrink-0 overflow-hidden">
                    <InspectorPanel />
                  </div>
                </>
              ) : hierarchySectionOpen && !secondarySidebarOpen ? (
                <>
                  <div className="flex-1 min-h-0 overflow-hidden">
                    <HierarchyPanel />
                  </div>
                  <div className="shrink-0">
                    <InspectorPanel />
                  </div>
                </>
              ) : !hierarchySectionOpen && secondarySidebarOpen ? (
                <>
                  <div className="shrink-0">
                    <HierarchyPanel />
                  </div>
                  <div className="flex-1 min-h-0 overflow-hidden">
                    <InspectorPanel />
                  </div>
                </>
              ) : (
                <>
                  <div className="shrink-0">
                    <HierarchyPanel />
                  </div>
                  <div className="shrink-0">
                    <InspectorPanel />
                  </div>
                  <div className="flex-1" />
                </>
              )}
            </div>
            <div
              onMouseDown={startResize}
              className="w-[3px] cursor-col-resize bg-[#2b2b2b] hover:bg-[#007fd4] transition-colors shrink-0"
            />
          </>
        )}

        {/* Center Editor Group: Tabs + Breadcrumbs + Schematic Canvas + Bottom Panel */}
        <div className="flex-1 flex flex-col min-w-0 h-full bg-[#1e1e1e]">
          <EditorTabBar />

          {/* VS Code Breadcrumbs Strip */}
          {design && !isReportTab && breadcrumbs.length > 0 && (
            <div className="h-6 px-3 bg-[#1e1e1e] border-b border-[#2b2b2b] flex items-center gap-0.5 text-[0.7rem] shrink-0 select-none">
              <span className="text-[#858585] font-mono mr-1">
                {design.file_name ?? 'design.json'}
              </span>
              {breadcrumbs.map((crumb, idx) => (
                <React.Fragment key={`${crumb.moduleId}-${idx}`}>
                  <ChevronRight className="w-3 h-3 text-[#858585] shrink-0" />
                  <button
                    onClick={() => jumpToBreadcrumb(idx)}
                    className={`font-mono px-1 rounded-[2px] cursor-pointer ${
                      idx === breadcrumbs.length - 1
                        ? 'text-[#d4d4d4] font-medium'
                        : 'text-[#858585] hover:text-white hover:bg-[#2a2d2e]'
                    }`}
                  >
                    {crumb.label}
                  </button>
                </React.Fragment>
              ))}
            </div>
          )}

          {isReportTab ? <DesignReportView /> : <SchematicViewport />}
        </div>

        {/* Right-Side Collapsible Source / Shortcuts Panel */}
        {bottomPanelOpen && (
          <>
            <div
              onMouseDown={startRightPanelResize}
              className="w-[3px] cursor-col-resize bg-[#2b2b2b] hover:bg-[#007fd4] transition-colors shrink-0"
            />
            <div style={{ width: rightPanelWidth }} className="h-full shrink-0 overflow-hidden">
              <SourceDrawer />
            </div>
          </>
        )}
      </div>

      {/* VS Code Bottom Status Bar */}
      <StatusBar />

      <SearchPalette />
    </div>
  );
};
