import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  PanelLeft,
  PanelRight,
} from 'lucide-react';
import { useNetlistStore } from '../state/useNetlistStore';

interface MenuBarProps {
  onExport: (format: 'svg' | 'png') => void;
  exportMsg: string | null;
}

interface MenuEntry {
  kind?: 'item' | 'separator';
  label?: string;
  shortcut?: string;
  checked?: boolean;
  disabled?: boolean;
  onClick?: () => void;
}

type MenuId = 'file' | 'edit' | 'selection' | 'view' | 'go' | 'help';

export const MenuBar: React.FC<MenuBarProps> = ({ onExport, exportMsg }) => {
  const design = useNetlistStore((s) => s.design);
  const activeModuleId = useNetlistStore((s) => s.activeModuleId);
  const laidOutGraph = useNetlistStore((s) => s.laidOutGraph);
  const activeTabId = useNetlistStore((s) => s.activeTabId);
  const tabs = useNetlistStore((s) => s.tabs);
  const breadcrumbs = useNetlistStore((s) => s.breadcrumbs);
  const viewMode = useNetlistStore((s) => s.viewMode);
  const selectedNodeIds = useNetlistStore((s) => s.selectedNodeIds);
  const inspectedNet = useNetlistStore((s) => s.inspectedNet);
  const expandedPaths = useNetlistStore((s) => s.expandedPaths);
  const hiddenPaths = useNetlistStore((s) => s.hiddenPaths);
  const hiddenCellIds = useNetlistStore((s) => s.hiddenCellIds);
  const showGlobalNets = useNetlistStore((s) => s.showGlobalNets);
  const showNetLabels = useNetlistStore((s) => s.showNetLabels);
  const primarySidebarOpen = useNetlistStore((s) => s.primarySidebarOpen);
  const secondarySidebarOpen = useNetlistStore((s) => s.secondarySidebarOpen);
  const bottomPanelOpen = useNetlistStore((s) => s.bottomPanelOpen);

  const openFileWithDialog = useNetlistStore((s) => s.openFileWithDialog);
  const srcRoot = useNetlistStore((s) => s.srcRoot);
  const chooseSourceFolder = useNetlistStore((s) => s.chooseSourceFolder);
  const clearSourceFolder = useNetlistStore((s) => s.clearSourceFolder);
  const closeTab = useNetlistStore((s) => s.closeTab);
  const closeAllTabs = useNetlistStore((s) => s.closeAllTabs);
  const clearSelection = useNetlistStore((s) => s.clearSelection);
  const hideSelected = useNetlistStore((s) => s.hideSelected);
  const resetHidden = useNetlistStore((s) => s.resetHidden);
  const expandSelectedCone = useNetlistStore((s) => s.expandSelectedCone);
  const isolateSelectedCone = useNetlistStore((s) => s.isolateSelectedCone);
  const findShortestPathSelected = useNetlistStore((s) => s.findShortestPathSelected);
  const setSearchOpen = useNetlistStore((s) => s.setSearchOpen);
  const togglePrimarySidebar = useNetlistStore((s) => s.togglePrimarySidebar);
  const toggleSecondarySidebar = useNetlistStore((s) => s.toggleSecondarySidebar);
  const toggleBottomPanel = useNetlistStore((s) => s.toggleBottomPanel);
  const requestFit = useNetlistStore((s) => s.requestFit);
  const requestZoomToSelection = useNetlistStore((s) => s.requestZoomToSelection);
  const toggleGlobalNets = useNetlistStore((s) => s.toggleGlobalNets);
  const toggleNetLabels = useNetlistStore((s) => s.toggleNetLabels);
  const expandAllSubmodules = useNetlistStore((s) => s.expandAllSubmodules);
  const collapseAllSubmodules = useNetlistStore((s) => s.collapseAllSubmodules);
  const pushIntoSelectedModule = useNetlistStore((s) => s.pushIntoSelectedModule);
  const pushOutOfModule = useNetlistStore((s) => s.pushOutOfModule);
  const openSelectedInNewTab = useNetlistStore((s) => s.openSelectedInNewTab);
  const openReportTab = useNetlistStore((s) => s.openReportTab);
  const exitConeMode = useNetlistStore((s) => s.exitConeMode);

  const [openMenu, setOpenMenu] = useState<MenuId | null>(null);
  const barRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!openMenu) return;
    const onDocDown = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    window.addEventListener('mousedown', onDocDown);
    window.addEventListener('keydown', onEsc);
    return () => {
      window.removeEventListener('mousedown', onDocDown);
      window.removeEventListener('keydown', onEsc);
    };
  }, [openMenu]);

  const primarySelectedNode =
    selectedNodeIds.length > 0 && laidOutGraph
      ? laidOutGraph.nodeById[selectedNodeIds[selectedNodeIds.length - 1]]
      : null;
  const hasSelectedSubmodule = Boolean(primarySelectedNode && primarySelectedNode.submoduleId !== null);
  const canExpandCone = selectedNodeIds.length > 0 || inspectedNet !== null;
  const hiddenCount = viewMode === 'hierarchy' ? hiddenPaths.length : hiddenCellIds.length;
  const hasSubmodules = Boolean(
    design?.modules.find((m) => m.id === activeModuleId)?.submodule_instance_count,
  );

  const menus: { id: MenuId; label: string; items: MenuEntry[] }[] = [
    {
      id: 'file',
      label: 'File',
      items: [
        { label: 'Open Yosys JSON…', shortcut: 'Ctrl+O', onClick: () => openFileWithDialog() },
        { label: 'Set Source Folder…', onClick: () => chooseSourceFolder() },
        ...(srcRoot
          ? [{ label: 'Clear Source Folder', onClick: () => clearSourceFolder() }]
          : []),
        { kind: 'separator' },
        {
          label: 'Export Schematic as SVG…',
          disabled: !laidOutGraph,
          onClick: () => onExport('svg'),
        },
        {
          label: 'Export Schematic as PNG…',
          disabled: !laidOutGraph,
          onClick: () => onExport('png'),
        },
        { kind: 'separator' },
        {
          label: 'Close Active Tab',
          shortcut: 'Ctrl+W',
          disabled: !activeTabId,
          onClick: () => activeTabId && closeTab(activeTabId),
        },
        {
          label: 'Close All Tabs',
          disabled: tabs.length === 0,
          onClick: () => closeAllTabs(),
        },
      ],
    },
    {
      id: 'edit',
      label: 'Edit',
      items: [
        {
          label: 'Clear Selection',
          shortcut: 'Esc',
          disabled: selectedNodeIds.length === 0 && !inspectedNet,
          onClick: () => clearSelection(),
        },
        { kind: 'separator' },
        {
          label: 'Hide Selected Cells',
          shortcut: 'H',
          disabled: selectedNodeIds.length === 0,
          onClick: () => hideSelected(),
        },
        {
          label: `Restore Hidden Cells${hiddenCount > 0 ? ` (${hiddenCount})` : ''}`,
          disabled: hiddenCount === 0,
          onClick: () => resetHidden(),
        },
      ],
    },
    {
      id: 'selection',
      label: 'Selection',
      items: [
        {
          label: 'Isolate Cone',
          shortcut: 'G',
          disabled: !canExpandCone,
          onClick: () => isolateSelectedCone(),
        },
        { kind: 'separator' },
        {
          label: 'Expand Fan-In (1 Hop)',
          shortcut: '[',
          disabled: !canExpandCone,
          onClick: () => expandSelectedCone('fan_in', 1, false),
        },
        {
          label: 'Expand Fan-In to FF Boundary',
          shortcut: 'Shift+[',
          disabled: !canExpandCone,
          onClick: () => expandSelectedCone('fan_in', 64, true),
        },
        { kind: 'separator' },
        {
          label: 'Expand Fan-Out (1 Hop)',
          shortcut: ']',
          disabled: !canExpandCone,
          onClick: () => expandSelectedCone('fan_out', 1, false),
        },
        {
          label: 'Expand Fan-Out to FF Boundary',
          shortcut: 'Shift+]',
          disabled: !canExpandCone,
          onClick: () => expandSelectedCone('fan_out', 64, true),
        },
        { kind: 'separator' },
        {
          label: 'Find Shortest Path Between 2 Cells',
          disabled: selectedNodeIds.length !== 2,
          onClick: () => findShortestPathSelected(),
        },
      ],
    },
    {
      id: 'view',
      label: 'View',
      items: [
        {
          label: 'Search Design…',
          shortcut: 'Ctrl+K',
          disabled: !design,
          onClick: () => setSearchOpen(true),
        },
        {
          label: 'Design Report',
          disabled: !design,
          onClick: () => openReportTab(),
        },
        { kind: 'separator' },
        {
          label: 'Primary Sidebar (Explorer)',
          shortcut: 'Ctrl+B',
          checked: primarySidebarOpen,
          onClick: () => togglePrimarySidebar(),
        },
        {
          label: 'Properties Pane',
          shortcut: 'Ctrl+Alt+B',
          checked: secondarySidebarOpen,
          onClick: () => toggleSecondarySidebar(),
        },
        {
          label: 'Source Panel (Right)',
          shortcut: 'Ctrl+J',
          checked: bottomPanelOpen,
          onClick: () => toggleBottomPanel(),
        },
        { kind: 'separator' },
        {
          label: 'Fit Schematic to View',
          shortcut: 'F',
          disabled: !laidOutGraph,
          onClick: () => requestFit(),
        },
        {
          label: 'Zoom to Selection',
          shortcut: 'Z',
          disabled: selectedNodeIds.length === 0,
          onClick: () => requestZoomToSelection(),
        },
        { kind: 'separator' },
        {
          label: 'Show Wire Net Labels',
          checked: showNetLabels,
          disabled: !design,
          onClick: () => toggleNetLabels(),
        },
        {
          label: 'Route Global Nets (clk / rst / power)',
          checked: showGlobalNets,
          disabled: !design,
          onClick: () => toggleGlobalNets(),
        },
        {
          label: 'Expand All Submodules',
          disabled: !hasSubmodules || viewMode !== 'hierarchy',
          onClick: () => expandAllSubmodules(),
        },
        {
          label: `Collapse All Submodules${expandedPaths.length > 0 ? ` (${expandedPaths.length})` : ''}`,
          disabled: expandedPaths.length === 0 || viewMode !== 'hierarchy',
          onClick: () => collapseAllSubmodules(),
        },
      ],
    },
    {
      id: 'go',
      label: 'Go',
      items: [
        {
          label: 'Push Into Selected Module',
          shortcut: 'E',
          disabled: !hasSelectedSubmodule,
          onClick: () => pushIntoSelectedModule(),
        },
        {
          label: 'Push Out of Module',
          shortcut: 'Shift+E',
          disabled: breadcrumbs.length <= 1 && viewMode !== 'cone',
          onClick: () => pushOutOfModule(),
        },
        {
          label: 'Open Selected Module in New Tab',
          shortcut: 'T',
          disabled: !hasSelectedSubmodule,
          onClick: () => openSelectedInNewTab(),
        },
        { kind: 'separator' },
        {
          label: 'Exit Cone Mode',
          disabled: viewMode !== 'cone',
          onClick: () => exitConeMode(),
        },
      ],
    },
    {
      id: 'help',
      label: 'Help',
      items: [
        {
          label: 'Keyboard Shortcuts Reference',
          onClick: () => toggleBottomPanel('shortcuts'),
        },
      ],
    },
  ];

  return (
    <header
      ref={barRef}
      className="h-8 px-2 bg-[#3c3c3c] border-b border-[#2b2b2b] flex items-center gap-1 shrink-0 text-xs text-[#cccccc] select-none z-40"
    >
      {/* Classic VS Code Menu Bar */}
      <nav className="flex items-center gap-0.5">
        {menus.map((menu) => {
          const isOpen = openMenu === menu.id;
          return (
            <div key={menu.id} className="relative">
              <button
                onClick={() => setOpenMenu(isOpen ? null : menu.id)}
                onMouseEnter={() => {
                  if (openMenu && openMenu !== menu.id) setOpenMenu(menu.id);
                }}
                className={`px-2 py-0.5 rounded-[3px] cursor-pointer transition-colors ${
                  isOpen ? 'bg-[#505050] text-white' : 'hover:bg-[#505050]/70 text-[#cccccc]'
                }`}
              >
                {menu.label}
              </button>

              {isOpen && (
                <div className="absolute left-0 top-full mt-0.5 min-w-[16rem] py-1 rounded-[4px] bg-[#252526] border border-[#454545] shadow-2xl z-50">
                  {menu.items.map((item, idx) => {
                    if (item.kind === 'separator') {
                      return <div key={idx} className="my-1 border-t border-[#454545]" />;
                    }
                    return (
                      <button
                        key={idx}
                        disabled={item.disabled}
                        onClick={() => {
                          setOpenMenu(null);
                          item.onClick?.();
                        }}
                        className="w-full px-3 py-1 text-left flex items-center gap-2 text-xs text-[#cccccc] hover:bg-[#094771] hover:text-white disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-[#cccccc] cursor-pointer"
                      >
                        <span className="w-3.5 shrink-0 flex items-center justify-center">
                          {item.checked && <Check className="w-3 h-3 text-[#cccccc]" />}
                        </span>
                        <span className="flex-1 truncate">{item.label}</span>
                        {item.shortcut && (
                          <span className="ml-4 text-[0.65rem] font-mono text-[#858585]">
                            {item.shortcut}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      <div className="flex-1" />

      {/* Right-aligned VS Code Layout Toggles */}
      <div className="flex items-center gap-1">
        {exportMsg && (
          <span className="text-[0.65rem] font-mono text-[#4ec9b0] mr-1">{exportMsg}</span>
        )}
        <button
          onClick={togglePrimarySidebar}
          className={`p-1 rounded-[3px] cursor-pointer ${
            primarySidebarOpen
              ? 'text-white hover:bg-[#505050]'
              : 'text-[#858585] hover:bg-[#505050] hover:text-white'
          }`}
          title="Toggle Primary Sidebar (Ctrl+B)"
        >
          <PanelLeft className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => toggleBottomPanel()}
          className={`p-1 rounded-[3px] cursor-pointer ${
            bottomPanelOpen
              ? 'text-white hover:bg-[#505050]'
              : 'text-[#858585] hover:bg-[#505050] hover:text-white'
          }`}
          title="Toggle Source Panel (Ctrl+J)"
        >
          <PanelRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </header>
  );
};
