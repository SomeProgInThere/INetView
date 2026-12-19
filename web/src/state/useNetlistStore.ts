import { create } from 'zustand';
import { api } from '../api/bridge';
import { layoutClient } from '../layout/layoutClient';
import type { Camera } from '../renderer/canvasRenderer';
import type {
  CellDetail,
  ConeDirection,
  DesignReport,
  DesignSummary,
  LaidOutGraph,
  NetDetail,
  SourceSnippet,
  ViewGraph,
  ViewMode,
} from '../types/netlist';

export interface BreadcrumbItem {
  moduleId: number;
  label: string;
}

export type ActivityView = 'hierarchy' | 'nets' | 'modules';
export type BottomPanelTab = 'source' | 'shortcuts';

export interface ViewportStats {
  zoom: number;
  lod: string;
  drawnNodes: number;
  drawnEdges: number;
}

export type TabKind = 'schematic' | 'report';

export interface SchematicTab {
  id: string;
  kind: TabKind;
  title: string;
  activeModuleId: number;
  breadcrumbs: BreadcrumbItem[];
  viewMode: ViewMode;
  expandedPaths: string[];
  hiddenPaths: string[];
  hiddenCellIds: number[];
  coneCellIds: number[];
  viewGraph: ViewGraph | null;
  laidOutGraph: LaidOutGraph | null;
  layoutStatus: 'idle' | 'computing' | 'ready' | 'error';
  layoutError: string | null;
  selectedNodeIds: string[];
  highlightedNetId: string | null;
  inspectedCell: CellDetail | null;
  inspectedNet: NetDetail | null;
  savedCamera: Camera | null;
}

let tabCounter = 1;
function nextTabId(): string {
  return `tab-${tabCounter++}`;
}

interface NetlistStore {
  design: DesignSummary | null;
  designReport: DesignReport | null;
  loadingReport: boolean;
  reportError: string | null;
  filePath: string | null;
  loadingDesign: boolean;
  error: string | null;

  // Multi-tab state
  tabs: SchematicTab[];
  activeTabId: string | null;

  // Active tab mirrored fields
  activeModuleId: number | null;
  breadcrumbs: BreadcrumbItem[];
  viewMode: ViewMode;
  expandedPaths: string[];
  hiddenPaths: string[];
  hiddenCellIds: number[];
  coneCellIds: number[];
  savedCamera: Camera | null;

  showGlobalNets: boolean;
  showNetLabels: boolean;

  viewGraph: ViewGraph | null;
  laidOutGraph: LaidOutGraph | null;
  layoutStatus: 'idle' | 'computing' | 'ready' | 'error';
  layoutError: string | null;

  selectedNodeIds: string[];
  highlightedNetId: string | null;
  inspectedCell: CellDetail | null;
  inspectedNet: NetDetail | null;

  // VS Code workbench layout state
  activeActivity: ActivityView;
  primarySidebarOpen: boolean;
  hierarchySectionOpen: boolean;
  secondarySidebarOpen: boolean;
  bottomPanelOpen: boolean;
  bottomPanelTab: BottomPanelTab;
  viewportStats: ViewportStats;

  sourceSnippet: SourceSnippet | null;
  sourceError: string | null;
  srcRoot: string | null;
  lastInspectedSrc: string | null;
  searchOpen: boolean;

  focusRequest: { nodeId: string; seq: number } | null;
  fitRequestSeq: number;
  zoomSelectionSeq: number;
  tabSwitchSeq: number;

  // Actions
  openFile: (path: string) => Promise<void>;
  openFileWithDialog: () => Promise<void>;
  setSearchOpen: (open: boolean) => void;

  // VS Code workbench layout actions
  setActiveActivity: (activity: ActivityView) => void;
  togglePrimarySidebar: () => void;
  toggleHierarchySection: () => void;
  toggleSecondarySidebar: () => void;
  toggleBottomPanel: (tab?: BottomPanelTab) => void;
  setBottomPanelTab: (tab: BottomPanelTab) => void;
  setViewportStats: (stats: ViewportStats) => void;
  saveActiveTabCamera: (camera: Camera) => void;

  closeSourceDrawer: () => void;
  inspectSrc: (src: string) => Promise<void>;
  loadSrcRoot: () => Promise<void>;
  chooseSourceFolder: () => Promise<void>;
  clearSourceFolder: () => Promise<void>;

  // Tab & module navigation actions
  openReportTab: () => void;
  openModule: (moduleId: number, label?: string, resetBreadcrumbs?: boolean) => Promise<void>;
  openModuleInNewTab: (moduleId: number, label?: string) => Promise<void>;
  openSelectedInNewTab: () => Promise<void>;
  pushIntoSelectedModule: () => Promise<void>;
  pushOutOfModule: () => Promise<void>;
  switchTab: (tabId: string) => void;
  closeTab: (tabId: string) => void;
  closeAllTabs: () => void;
  cycleTab: (delta: 1 | -1) => void;

  jumpToBreadcrumb: (index: number) => Promise<void>;
  refreshHierarchyView: (opts?: { forceFast?: boolean; fitAfter?: boolean }) => Promise<void>;
  toggleExpandSubmodule: (instancePath: string) => Promise<void>;
  expandAllSubmodules: () => Promise<void>;
  collapseAllSubmodules: () => Promise<void>;

  startConeFromPorts: () => Promise<void>;
  isolateSelectedCone: () => Promise<void>;
  openCellInCone: (moduleId: number, cellId: number, depth?: number) => Promise<void>;
  openNetInCone: (moduleId: number, netId: number) => Promise<void>;
  expandSelectedCone: (
    direction: ConeDirection,
    depth: number,
    stopAtSequential: boolean,
  ) => Promise<void>;
  findShortestPathSelected: () => Promise<void>;
  exitConeMode: () => Promise<void>;

  hideSelected: () => Promise<void>;
  resetHidden: () => Promise<void>;

  toggleGlobalNets: () => Promise<void>;
  toggleNetLabels: () => void;

  selectNodes: (nodeIds: string[], additive?: boolean) => Promise<void>;
  selectNet: (
    logicalNetId: string | null,
    moduleId?: number | null,
    netId?: number | null,
  ) => Promise<void>;
  clearSelection: () => void;

  focusNode: (nodeId: string) => void;
  focusCellId: (moduleId: number, cellId: number) => Promise<void>;
  focusTopPort: (portId: number) => Promise<void>;
  requestFit: () => void;
  requestZoomToSelection: () => void;
}

function snapshotActiveTab(s: NetlistStore): SchematicTab[] {
  if (!s.activeTabId || s.activeModuleId === null) return s.tabs;
  const lastCrumb = s.breadcrumbs[s.breadcrumbs.length - 1];
  const fallbackTitle = lastCrumb?.label ?? `mod_${s.activeModuleId}`;
  return s.tabs.map((t) =>
    t.id === s.activeTabId
      ? {
          ...t,
          title: t.kind === 'report' ? 'Report' : fallbackTitle,
          activeModuleId: s.activeModuleId!,
          breadcrumbs: s.breadcrumbs,
          viewMode: s.viewMode,
          expandedPaths: s.expandedPaths,
          hiddenPaths: s.hiddenPaths,
          hiddenCellIds: s.hiddenCellIds,
          coneCellIds: s.coneCellIds,
          viewGraph: s.viewGraph,
          laidOutGraph: s.laidOutGraph,
          layoutStatus: s.layoutStatus,
          layoutError: s.layoutError,
          selectedNodeIds: s.selectedNodeIds,
          highlightedNetId: s.highlightedNetId,
          inspectedCell: s.inspectedCell,
          inspectedNet: s.inspectedNet,
          savedCamera: s.savedCamera,
        }
      : t,
  );
}

function createReportTab(moduleId: number, topName: string): SchematicTab {
  return {
    id: 'tab-report',
    kind: 'report',
    title: 'Report',
    activeModuleId: moduleId,
    breadcrumbs: [{ moduleId, label: topName }],
    viewMode: 'hierarchy',
    expandedPaths: [],
    hiddenPaths: [],
    hiddenCellIds: [],
    coneCellIds: [],
    viewGraph: null,
    laidOutGraph: null,
    layoutStatus: 'idle',
    layoutError: null,
    selectedNodeIds: [],
    highlightedNetId: null,
    inspectedCell: null,
    inspectedNet: null,
    savedCamera: null,
  };
}

function createSchematicTab(moduleId: number, modName: string): SchematicTab {
  return {
    id: nextTabId(),
    kind: 'schematic',
    title: modName,
    activeModuleId: moduleId,
    breadcrumbs: [{ moduleId, label: modName }],
    viewMode: 'hierarchy',
    expandedPaths: [],
    hiddenPaths: [],
    hiddenCellIds: [],
    coneCellIds: [],
    viewGraph: null,
    laidOutGraph: null,
    layoutStatus: 'idle',
    layoutError: null,
    selectedNodeIds: [],
    highlightedNetId: null,
    inspectedCell: null,
    inspectedNet: null,
    savedCamera: null,
  };
}

function hydrateFromTab(tab: SchematicTab): Partial<NetlistStore> {
  return {
    activeTabId: tab.id,
    activeModuleId: tab.activeModuleId,
    breadcrumbs: tab.breadcrumbs,
    viewMode: tab.viewMode,
    expandedPaths: tab.expandedPaths,
    hiddenPaths: tab.hiddenPaths,
    hiddenCellIds: tab.hiddenCellIds,
    coneCellIds: tab.coneCellIds,
    viewGraph: tab.viewGraph,
    laidOutGraph: tab.laidOutGraph,
    layoutStatus: tab.layoutStatus,
    layoutError: tab.layoutError,
    selectedNodeIds: tab.selectedNodeIds,
    highlightedNetId: tab.highlightedNetId,
    inspectedCell: tab.inspectedCell,
    inspectedNet: tab.inspectedNet,
    savedCamera: tab.savedCamera,
  };
}

async function runLayout(
  view: ViewGraph,
  set: (partial: Partial<NetlistStore>) => void,
  fitAfter: boolean,
  get: () => NetlistStore,
): Promise<void> {
  const targetTabId = get().activeTabId;

  if (view.exceeds_auto_layout_limit || view.nodes.length === 0) {
    set({
      viewGraph: view,
      laidOutGraph: null,
      layoutStatus: 'ready',
      layoutError: null,
    });
    set({ tabs: snapshotActiveTab(get()) });
    return;
  }

  set({ viewGraph: view, layoutStatus: 'computing', layoutError: null });
  set({ tabs: snapshotActiveTab(get()) });

  try {
    const laidOut = await layoutClient.layout(view);
    if (get().activeTabId !== targetTabId) return;
    set({
      laidOutGraph: laidOut,
      layoutStatus: 'ready',
      layoutError: null,
      savedCamera: fitAfter ? null : get().savedCamera,
      fitRequestSeq: fitAfter ? get().fitRequestSeq + 1 : get().fitRequestSeq,
    });
    set({ tabs: snapshotActiveTab(get()) });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg === 'CANCELLED') return;
    set({ layoutStatus: 'error', layoutError: msg });
    set({ tabs: snapshotActiveTab(get()) });
  }
}

export const useNetlistStore = create<NetlistStore>((set, get) => ({
  design: null,
  designReport: null,
  loadingReport: false,
  reportError: null,
  filePath: null,
  loadingDesign: false,
  error: null,

  tabs: [],
  activeTabId: null,

  activeModuleId: null,
  breadcrumbs: [],
  viewMode: 'hierarchy',
  expandedPaths: [],
  hiddenPaths: [],
  hiddenCellIds: [],
  coneCellIds: [],
  savedCamera: null,

  showGlobalNets: false,
  showNetLabels: false, // Default OFF per VS Code UI overhaul; labels still show on hover/highlight

  viewGraph: null,
  laidOutGraph: null,
  layoutStatus: 'idle',
  layoutError: null,

  selectedNodeIds: [],
  highlightedNetId: null,
  inspectedCell: null,
  inspectedNet: null,

  activeActivity: 'hierarchy',
  primarySidebarOpen: true,
  hierarchySectionOpen: true,
  secondarySidebarOpen: true,
  bottomPanelOpen: false,
  bottomPanelTab: 'source',
  viewportStats: { zoom: 1, lod: 'high', drawnNodes: 0, drawnEdges: 0 },

  sourceSnippet: null,
  sourceError: null,
  srcRoot: null,
  lastInspectedSrc: null,
  searchOpen: false,

  focusRequest: null,
  fitRequestSeq: 0,
  zoomSelectionSeq: 0,
  tabSwitchSeq: 0,

  openFile: async (path: string) => {
    set({ loadingDesign: true, error: null, reportError: null });
    try {
      const summary = await api.openDesignFile(path);
      const topMod = summary.modules.find((m) => m.id === summary.default_top_module);
      const topName = topMod?.name ?? 'top';
      const reportTab = createReportTab(summary.default_top_module, topName);
      const topTab = createSchematicTab(summary.default_top_module, topName);
      set({
        design: summary,
        designReport: null,
        loadingReport: true,
        reportError: null,
        filePath: path,
        loadingDesign: false,
        tabs: [reportTab, topTab],
        ...hydrateFromTab(reportTab),
        sourceSnippet: null,
        sourceError: null,
      });
      try {
        const report = await api.getDesignReport();
        if (get().filePath === path) {
          set({ designReport: report, loadingReport: false, reportError: null });
        }
      } catch (repErr) {
        if (get().filePath === path) {
          set({
            designReport: null,
            loadingReport: false,
            reportError: repErr instanceof Error ? repErr.message : String(repErr),
          });
        }
      }
    } catch (err) {
      set({
        loadingDesign: false,
        loadingReport: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  },

  openFileWithDialog: async () => {
    const selected = await api.openFileDialog();
    if (selected) {
      await get().openFile(selected);
    }
  },

  setSearchOpen: (open) => set({ searchOpen: open }),

  setActiveActivity: (activity) =>
    set((s) => {
      if (s.activeActivity === activity && s.primarySidebarOpen) {
        return { primarySidebarOpen: false };
      }
      return { activeActivity: activity, primarySidebarOpen: true };
    }),

  togglePrimarySidebar: () => set((s) => ({ primarySidebarOpen: !s.primarySidebarOpen })),
  toggleHierarchySection: () => set((s) => ({ hierarchySectionOpen: !s.hierarchySectionOpen })),
  toggleSecondarySidebar: () => set((s) => ({ secondarySidebarOpen: !s.secondarySidebarOpen })),

  toggleBottomPanel: (tab) =>
    set((s) => {
      if (tab && (!s.bottomPanelOpen || s.bottomPanelTab !== tab)) {
        return { bottomPanelOpen: true, bottomPanelTab: tab };
      }
      return { bottomPanelOpen: !s.bottomPanelOpen };
    }),

  setBottomPanelTab: (tab) => set({ bottomPanelTab: tab, bottomPanelOpen: true }),
  setViewportStats: (stats) => set({ viewportStats: stats }),

  saveActiveTabCamera: (camera) => {
    set({ savedCamera: camera });
    const s = get();
    if (s.activeTabId) {
      set({
        tabs: s.tabs.map((t) => (t.id === s.activeTabId ? { ...t, savedCamera: camera } : t)),
      });
    }
  },

  closeSourceDrawer: () => set({ bottomPanelOpen: false }),

  inspectSrc: async (src: string) => {
    set({
      lastInspectedSrc: src,
      sourceError: null,
      bottomPanelOpen: true,
      bottomPanelTab: 'source',
    });
    try {
      const snippet = await api.readSourceSnippet(src, 18);
      set({ sourceSnippet: snippet, sourceError: null });
    } catch (err) {
      set({
        sourceSnippet: null,
        sourceError: err instanceof Error ? err.message : String(err),
      });
    }
  },

  loadSrcRoot: async () => {
    try {
      const root = await api.getSrcRoot();
      set({ srcRoot: root });
    } catch {
      // ignore on startup
    }
  },

  chooseSourceFolder: async () => {
    const selected = await api.openFolderDialog();
    if (!selected) return;
    try {
      const resolved = await api.setSrcRoot(selected);
      set({ srcRoot: resolved });
      const last = get().lastInspectedSrc;
      if (last) {
        await get().inspectSrc(last);
      }
    } catch (err) {
      set({
        sourceError: err instanceof Error ? err.message : String(err),
        bottomPanelOpen: true,
        bottomPanelTab: 'source',
      });
    }
  },

  clearSourceFolder: async () => {
    try {
      await api.setSrcRoot(null);
      set({ srcRoot: null });
    } catch {
      // ignore
    }
  },

  openReportTab: () => {
    const s = get();
    if (!s.design) return;
    const savedTabs = snapshotActiveTab(s);
    const existing = savedTabs.find((t) => t.kind === 'report');
    if (existing) {
      set({
        tabs: savedTabs,
        ...hydrateFromTab(existing),
        tabSwitchSeq: s.tabSwitchSeq + 1,
      });
    } else {
      const topMod = s.design.modules.find((m) => m.id === s.design!.default_top_module);
      const topName = topMod?.name ?? 'top';
      const reportTab = createReportTab(s.design.default_top_module, topName);
      set({
        tabs: [reportTab, ...savedTabs],
        ...hydrateFromTab(reportTab),
        tabSwitchSeq: s.tabSwitchSeq + 1,
      });
    }
    if (!get().designReport && !get().loadingReport) {
      set({ loadingReport: true, reportError: null });
      const activeFile = get().filePath;
      void api
        .getDesignReport()
        .then((report) => {
          if (get().filePath === activeFile) {
            set({ designReport: report, loadingReport: false, reportError: null });
          }
        })
        .catch((err) => {
          if (get().filePath === activeFile) {
            set({
              loadingReport: false,
              reportError: err instanceof Error ? err.message : String(err),
            });
          }
        });
    }
  },

  openModule: async (moduleId, label, resetBreadcrumbs = false) => {
    const s = get();
    const modName = label ?? s.design?.modules.find((m) => m.id === moduleId)?.name ?? `mod_${moduleId}`;

    // Never overwrite the Report tab; switch to an existing schematic tab or open a new one
    const activeTab = s.tabs.find((t) => t.id === s.activeTabId);
    if (s.tabs.length === 0 || !activeTab || activeTab.kind === 'report') {
      const savedTabs = snapshotActiveTab(s);
      const existingSchematic =
        savedTabs.find((t) => t.kind === 'schematic' && t.activeModuleId === moduleId) ??
        savedTabs.find((t) => t.kind === 'schematic');
      if (!existingSchematic) {
        await get().openModuleInNewTab(moduleId, modName);
        return;
      }
      set({
        tabs: savedTabs,
        ...hydrateFromTab(existingSchematic),
        tabSwitchSeq: s.tabSwitchSeq + 1,
      });
      if (
        existingSchematic.activeModuleId === moduleId &&
        existingSchematic.viewMode === 'hierarchy' &&
        (resetBreadcrumbs || existingSchematic.breadcrumbs.length === 1)
      ) {
        if (existingSchematic.viewGraph === null && existingSchematic.layoutStatus === 'idle') {
          await get().refreshHierarchyView({ fitAfter: true });
        }
        return;
      }
    }

    const cur = get();
    const nextCrumbs = resetBreadcrumbs
      ? [{ moduleId, label: modName }]
      : [...cur.breadcrumbs, { moduleId, label: modName }];

    set({
      activeModuleId: moduleId,
      breadcrumbs: nextCrumbs,
      viewMode: 'hierarchy',
      expandedPaths: [],
      hiddenPaths: [],
      hiddenCellIds: [],
      coneCellIds: [],
      selectedNodeIds: [],
      highlightedNetId: null,
      inspectedCell: null,
      inspectedNet: null,
      savedCamera: null,
    });
    set({ tabs: snapshotActiveTab(get()) });
    await get().refreshHierarchyView({ fitAfter: true });
  },

  openModuleInNewTab: async (moduleId, label) => {
    const s = get();
    const savedTabs = snapshotActiveTab(s);
    const modName = label ?? s.design?.modules.find((m) => m.id === moduleId)?.name ?? `mod_${moduleId}`;

    const newTab = createSchematicTab(moduleId, modName);

    set({
      tabs: [...savedTabs, newTab],
      ...hydrateFromTab(newTab),
      tabSwitchSeq: s.tabSwitchSeq + 1,
    });
    await get().refreshHierarchyView({ fitAfter: true });
  },

  openSelectedInNewTab: async () => {
    const s = get();
    if (!s.laidOutGraph || s.selectedNodeIds.length === 0) return;
    const primaryId = s.selectedNodeIds[s.selectedNodeIds.length - 1];
    const node = s.laidOutGraph.nodeById[primaryId];
    if (node && node.submoduleId !== null) {
      await get().openModuleInNewTab(node.submoduleId, node.label);
    }
  },

  pushIntoSelectedModule: async () => {
    const s = get();
    if (!s.laidOutGraph || s.selectedNodeIds.length === 0) return;
    const primaryId = s.selectedNodeIds[s.selectedNodeIds.length - 1];
    const node = s.laidOutGraph.nodeById[primaryId];
    if (node && node.submoduleId !== null) {
      await get().openModule(node.submoduleId, node.label, false);
    }
  },

  pushOutOfModule: async () => {
    const s = get();
    if (s.breadcrumbs.length > 1) {
      await get().jumpToBreadcrumb(s.breadcrumbs.length - 2);
    } else if (s.viewMode === 'cone') {
      await get().exitConeMode();
    }
  },

  isolateSelectedCone: async () => {
    const s = get();
    if (s.laidOutGraph && s.selectedNodeIds.length > 0) {
      const primaryId = s.selectedNodeIds[s.selectedNodeIds.length - 1];
      const node = s.laidOutGraph.nodeById[primaryId];
      if (node && node.cellId !== null) {
        await get().openCellInCone(node.moduleId, node.cellId, 1);
        return;
      }
    }
    if (s.inspectedNet) {
      await get().openNetInCone(s.inspectedNet.module_id, s.inspectedNet.net_id);
    }
  },

  switchTab: (tabId) => {
    const s = get();
    if (tabId === s.activeTabId) return;
    const savedTabs = snapshotActiveTab(s);
    const target = savedTabs.find((t) => t.id === tabId);
    if (!target) return;
    set({
      tabs: savedTabs,
      ...hydrateFromTab(target),
      tabSwitchSeq: s.tabSwitchSeq + 1,
    });
    if (
      target.kind === 'schematic' &&
      target.viewGraph === null &&
      target.layoutStatus === 'idle'
    ) {
      void get().refreshHierarchyView({ fitAfter: true });
    }
  },

  closeTab: (tabId) => {
    const s = get();
    const savedTabs = snapshotActiveTab(s);
    const idx = savedTabs.findIndex((t) => t.id === tabId);
    if (idx === -1) return;
    const remaining = savedTabs.filter((t) => t.id !== tabId);

    if (remaining.length === 0) {
      set({
        tabs: [],
        activeTabId: null,
        activeModuleId: null,
        breadcrumbs: [],
        viewGraph: null,
        laidOutGraph: null,
        selectedNodeIds: [],
        highlightedNetId: null,
        inspectedCell: null,
        inspectedNet: null,
        savedCamera: null,
      });
      return;
    }

    if (tabId === s.activeTabId) {
      const nextTab = remaining[Math.min(idx, remaining.length - 1)];
      set({
        tabs: remaining,
        ...hydrateFromTab(nextTab),
        tabSwitchSeq: s.tabSwitchSeq + 1,
      });
      if (
        nextTab.kind === 'schematic' &&
        nextTab.viewGraph === null &&
        nextTab.layoutStatus === 'idle'
      ) {
        void get().refreshHierarchyView({ fitAfter: true });
      }
    } else {
      set({ tabs: remaining });
    }
  },

  closeAllTabs: () => {
    set({
      tabs: [],
      activeTabId: null,
      activeModuleId: null,
      breadcrumbs: [],
      viewGraph: null,
      laidOutGraph: null,
      selectedNodeIds: [],
      highlightedNetId: null,
      inspectedCell: null,
      inspectedNet: null,
      savedCamera: null,
    });
  },

  cycleTab: (delta) => {
    const s = get();
    if (s.tabs.length <= 1 || !s.activeTabId) return;
    const idx = s.tabs.findIndex((t) => t.id === s.activeTabId);
    if (idx === -1) return;
    const nextIdx = (idx + delta + s.tabs.length) % s.tabs.length;
    get().switchTab(s.tabs[nextIdx].id);
  },

  jumpToBreadcrumb: async (index) => {
    const { breadcrumbs } = get();
    if (index < 0 || index >= breadcrumbs.length) return;
    const target = breadcrumbs[index];
    set({
      activeModuleId: target.moduleId,
      breadcrumbs: breadcrumbs.slice(0, index + 1),
      viewMode: 'hierarchy',
      expandedPaths: [],
      hiddenPaths: [],
      hiddenCellIds: [],
      coneCellIds: [],
      selectedNodeIds: [],
      highlightedNetId: null,
      inspectedCell: null,
      inspectedNet: null,
      savedCamera: null,
    });
    set({ tabs: snapshotActiveTab(get()) });
    await get().refreshHierarchyView({ fitAfter: true });
  },

  refreshHierarchyView: async (opts) => {
    const s = get();
    if (s.activeModuleId === null) return;
    try {
      const view = await api.buildHierarchyView({
        module_id: s.activeModuleId,
        expanded_paths: s.expandedPaths,
        hidden_paths: s.hiddenPaths,
        show_global_nets: s.showGlobalNets,
        force_full_layout: opts?.forceFast ?? false,
        use_fast_layout: opts?.forceFast ?? false,
      });
      await runLayout(view, set, opts?.fitAfter ?? false, get);
    } catch (err) {
      set({
        layoutStatus: 'error',
        layoutError: err instanceof Error ? err.message : String(err),
      });
      set({ tabs: snapshotActiveTab(get()) });
    }
  },

  toggleExpandSubmodule: async (instancePath) => {
    const { expandedPaths, viewMode } = get();
    if (viewMode !== 'hierarchy') return;
    const exists = expandedPaths.includes(instancePath);
    const next = exists
      ? expandedPaths.filter((p) => p !== instancePath && !p.startsWith(`${instancePath}/`))
      : [...expandedPaths, instancePath];
    set({ expandedPaths: next });
    set({ tabs: snapshotActiveTab(get()) });
    await get().refreshHierarchyView({ fitAfter: false });
  },

  expandAllSubmodules: async () => {
    const s = get();
    if (s.activeModuleId === null || s.viewMode !== 'hierarchy') return;
    try {
      const paths = await api.getAllSubmodulePaths(s.activeModuleId);
      set({ expandedPaths: paths });
      set({ tabs: snapshotActiveTab(get()) });
      await get().refreshHierarchyView({ fitAfter: true });
    } catch (err) {
      set({
        layoutStatus: 'error',
        layoutError: err instanceof Error ? err.message : String(err),
      });
    }
  },

  collapseAllSubmodules: async () => {
    set({ expandedPaths: [] });
    set({ tabs: snapshotActiveTab(get()) });
    await get().refreshHierarchyView({ fitAfter: true });
  },

  startConeFromPorts: async () => {
    const s = get();
    if (s.activeModuleId === null) return;
    try {
      const children = await api.getHierarchyChildren(s.activeModuleId, '', 1, 1);
      const portIds = children.ports.slice(0, 12).map((p) => p.id);
      const view = await api.buildConeView({
        module_id: s.activeModuleId,
        existing_cell_ids: [],
        seed_cell_ids: [],
        seed_port_ids: portIds,
        seed_net_ids: [],
        direction: 'both',
        depth: 1,
        stop_at_sequential: true,
        hidden_cell_ids: [],
        show_global_nets: s.showGlobalNets,
      });
      set({
        viewMode: 'cone',
        coneCellIds: view.visible_cell_ids,
        hiddenCellIds: [],
        selectedNodeIds: [],
        highlightedNetId: null,
      });
      set({ tabs: snapshotActiveTab(get()) });
      await runLayout(view, set, true, get);
    } catch (err) {
      set({
        layoutStatus: 'error',
        layoutError: err instanceof Error ? err.message : String(err),
      });
    }
  },

  openCellInCone: async (moduleId, cellId, depth = 1) => {
    const s = get();
    const activeTab = s.tabs.find((t) => t.id === s.activeTabId);
    if (s.tabs.length === 0 || !activeTab || activeTab.kind === 'report') {
      const savedTabs = snapshotActiveTab(s);
      const existingSchematic =
        savedTabs.find((t) => t.kind === 'schematic' && t.activeModuleId === moduleId) ??
        savedTabs.find((t) => t.kind === 'schematic');
      if (existingSchematic) {
        set({
          tabs: savedTabs,
          ...hydrateFromTab(existingSchematic),
          tabSwitchSeq: s.tabSwitchSeq + 1,
        });
      } else {
        const modName =
          s.design?.modules.find((m) => m.id === moduleId)?.name ?? `mod_${moduleId}`;
        const newTab = createSchematicTab(moduleId, modName);
        set({
          tabs: [...savedTabs, newTab],
          ...hydrateFromTab(newTab),
          tabSwitchSeq: s.tabSwitchSeq + 1,
        });
      }
    }
    const cur = get();
    const modName = cur.design?.modules.find((m) => m.id === moduleId)?.name ?? `mod_${moduleId}`;
    const switchingMod = cur.activeModuleId !== moduleId;
    set({
      activeModuleId: moduleId,
      breadcrumbs: switchingMod ? [{ moduleId, label: modName }] : cur.breadcrumbs,
      viewMode: 'cone',
      hiddenCellIds: [],
    });
    try {
      const view = await api.buildConeView({
        module_id: moduleId,
        existing_cell_ids: [],
        seed_cell_ids: [cellId],
        seed_port_ids: [],
        seed_net_ids: [],
        direction: depth > 0 ? 'both' : 'none',
        depth,
        stop_at_sequential: true,
        hidden_cell_ids: [],
        show_global_nets: cur.showGlobalNets,
      });
      set({ coneCellIds: view.visible_cell_ids });
      set({ tabs: snapshotActiveTab(get()) });
      await runLayout(view, set, true, get);
      const targetNode = get().laidOutGraph?.nodes.find((n) => n.cellId === cellId);
      if (targetNode) {
        await get().selectNodes([targetNode.id], false);
      }
    } catch (err) {
      set({
        layoutStatus: 'error',
        layoutError: err instanceof Error ? err.message : String(err),
      });
    }
  },

  openNetInCone: async (moduleId, netId) => {
    const s = get();
    const activeTab = s.tabs.find((t) => t.id === s.activeTabId);
    if (s.tabs.length === 0 || !activeTab || activeTab.kind === 'report') {
      const savedTabs = snapshotActiveTab(s);
      const existingSchematic =
        savedTabs.find((t) => t.kind === 'schematic' && t.activeModuleId === moduleId) ??
        savedTabs.find((t) => t.kind === 'schematic');
      if (existingSchematic) {
        set({
          tabs: savedTabs,
          ...hydrateFromTab(existingSchematic),
          tabSwitchSeq: s.tabSwitchSeq + 1,
        });
      } else {
        const modName =
          s.design?.modules.find((m) => m.id === moduleId)?.name ?? `mod_${moduleId}`;
        const newTab = createSchematicTab(moduleId, modName);
        set({
          tabs: [...savedTabs, newTab],
          ...hydrateFromTab(newTab),
          tabSwitchSeq: s.tabSwitchSeq + 1,
        });
      }
    }
    const cur = get();
    const modName = cur.design?.modules.find((m) => m.id === moduleId)?.name ?? `mod_${moduleId}`;
    const switchingMod = cur.activeModuleId !== moduleId;
    set({
      activeModuleId: moduleId,
      breadcrumbs: switchingMod ? [{ moduleId, label: modName }] : cur.breadcrumbs,
      viewMode: 'cone',
      hiddenCellIds: [],
    });
    try {
      const view = await api.buildConeView({
        module_id: moduleId,
        existing_cell_ids: [],
        seed_cell_ids: [],
        seed_port_ids: [],
        seed_net_ids: [netId],
        direction: 'none',
        depth: 0,
        stop_at_sequential: true,
        hidden_cell_ids: [],
        show_global_nets: true,
      });
      set({ coneCellIds: view.visible_cell_ids });
      set({ tabs: snapshotActiveTab(get()) });
      await runLayout(view, set, true, get);
      await get().selectNet(`m${moduleId}:n${netId}`, moduleId, netId);
    } catch (err) {
      set({
        layoutStatus: 'error',
        layoutError: err instanceof Error ? err.message : String(err),
      });
    }
  },

  expandSelectedCone: async (direction, depth, stopAtSequential) => {
    const s = get();
    if (s.activeModuleId === null || !s.laidOutGraph) return;

    const selectedNodes = s.selectedNodeIds
      .map((nid) => s.laidOutGraph?.nodeById[nid])
      .filter((n): n is NonNullable<typeof n> => Boolean(n));

    let targetModuleId = s.activeModuleId;
    const seedCellIds: number[] = [];
    const seedPortIds: number[] = [];
    const seedNetIds: number[] = [];

    if (selectedNodes.length > 0) {
      targetModuleId = selectedNodes[selectedNodes.length - 1].moduleId;
      for (const node of selectedNodes) {
        if (node.moduleId !== targetModuleId) continue;
        if (node.cellId !== null) seedCellIds.push(node.cellId);
        if (node.portId !== null) seedPortIds.push(node.portId);
      }
    } else if (s.inspectedNet) {
      targetModuleId = s.inspectedNet.module_id;
      seedNetIds.push(s.inspectedNet.net_id);
    }

    if (seedCellIds.length === 0 && seedPortIds.length === 0 && seedNetIds.length === 0) return;

    const switchingModule = targetModuleId !== s.activeModuleId;
    const existing = s.viewMode === 'cone' && !switchingModule ? s.coneCellIds : [];

    try {
      let view = await api.buildConeView({
        module_id: targetModuleId,
        existing_cell_ids: existing,
        seed_cell_ids: seedCellIds,
        seed_port_ids: seedPortIds,
        seed_net_ids: seedNetIds,
        direction,
        depth,
        stop_at_sequential: stopAtSequential,
        hidden_cell_ids: switchingModule ? [] : s.hiddenCellIds,
        show_global_nets: s.showGlobalNets,
      });

      if (
        s.viewMode === 'cone' &&
        !switchingModule &&
        existing.length > 0 &&
        view.visible_cell_ids.length === existing.length
      ) {
        view = await api.buildConeView({
          module_id: targetModuleId,
          existing_cell_ids: existing,
          seed_cell_ids: existing,
          seed_port_ids: [],
          seed_net_ids: [],
          direction,
          depth: 1,
          stop_at_sequential: stopAtSequential,
          hidden_cell_ids: s.hiddenCellIds,
          show_global_nets: s.showGlobalNets,
        });
      }

      const modName =
        s.design?.modules.find((m) => m.id === targetModuleId)?.name ?? `mod_${targetModuleId}`;
      set({
        activeModuleId: targetModuleId,
        breadcrumbs: switchingModule ? [{ moduleId: targetModuleId, label: modName }] : s.breadcrumbs,
        viewMode: 'cone',
        coneCellIds: view.visible_cell_ids,
        hiddenCellIds: switchingModule ? [] : s.hiddenCellIds,
      });
      set({ tabs: snapshotActiveTab(get()) });
      await runLayout(view, set, true, get);

      if (seedCellIds.length > 0) {
        const primaryCellId = seedCellIds[seedCellIds.length - 1];
        const match = get().laidOutGraph?.nodes.find((n) => n.cellId === primaryCellId);
        if (match) {
          set({ selectedNodeIds: [match.id] });
          set({ tabs: snapshotActiveTab(get()) });
        }
      }
    } catch (err) {
      set({
        layoutStatus: 'error',
        layoutError: err instanceof Error ? err.message : String(err),
      });
    }
  },

  findShortestPathSelected: async () => {
    const s = get();
    if (s.activeModuleId === null || !s.laidOutGraph) return;
    const cellIds = s.selectedNodeIds
      .map((id) => s.laidOutGraph?.nodeById[id]?.cellId)
      .filter((id): id is number => id !== null && id !== undefined);
    if (cellIds.length !== 2) return;

    try {
      const view = await api.buildConeView({
        module_id: s.activeModuleId,
        existing_cell_ids: [],
        seed_cell_ids: [],
        seed_port_ids: [],
        seed_net_ids: [],
        direction: 'none',
        depth: 0,
        stop_at_sequential: false,
        shortest_path: [cellIds[0], cellIds[1]],
        hidden_cell_ids: [],
        show_global_nets: s.showGlobalNets,
      });
      set({
        viewMode: 'cone',
        coneCellIds: view.visible_cell_ids,
      });
      set({ tabs: snapshotActiveTab(get()) });
      await runLayout(view, set, true, get);
    } catch (err) {
      set({
        layoutStatus: 'error',
        layoutError: err instanceof Error ? err.message : String(err),
      });
    }
  },

  exitConeMode: async () => {
    set({
      viewMode: 'hierarchy',
      coneCellIds: [],
      hiddenCellIds: [],
      selectedNodeIds: [],
      highlightedNetId: null,
    });
    set({ tabs: snapshotActiveTab(get()) });
    await get().refreshHierarchyView({ fitAfter: true });
  },

  hideSelected: async () => {
    const s = get();
    if (!s.laidOutGraph || s.selectedNodeIds.length === 0) return;

    if (s.viewMode === 'hierarchy') {
      const toHide = s.selectedNodeIds
        .map((id) => s.laidOutGraph?.nodeById[id])
        .filter((n): n is NonNullable<typeof n> => Boolean(n && n.kind !== 'port'))
        .map((n) => n.instancePath);
      if (toHide.length === 0) return;
      set({
        hiddenPaths: Array.from(new Set([...s.hiddenPaths, ...toHide])),
        selectedNodeIds: [],
        inspectedCell: null,
      });
      set({ tabs: snapshotActiveTab(get()) });
      await get().refreshHierarchyView({ fitAfter: false });
    } else if (s.activeModuleId !== null) {
      const toHideIds = s.selectedNodeIds
        .map((id) => s.laidOutGraph?.nodeById[id]?.cellId)
        .filter((id): id is number => id !== null && id !== undefined);
      if (toHideIds.length === 0) return;
      const nextHidden = Array.from(new Set([...s.hiddenCellIds, ...toHideIds]));
      const nextExisting = s.coneCellIds.filter((id) => !nextHidden.includes(id));
      set({
        hiddenCellIds: nextHidden,
        coneCellIds: nextExisting,
        selectedNodeIds: [],
        inspectedCell: null,
      });
      set({ tabs: snapshotActiveTab(get()) });
      const view = await api.buildConeView({
        module_id: s.activeModuleId,
        existing_cell_ids: nextExisting,
        seed_cell_ids: [],
        seed_port_ids: [],
        seed_net_ids: [],
        direction: 'none',
        depth: 0,
        stop_at_sequential: true,
        hidden_cell_ids: nextHidden,
        show_global_nets: s.showGlobalNets,
      });
      await runLayout(view, set, false, get);
    }
  },

  resetHidden: async () => {
    const s = get();
    set({ hiddenPaths: [], hiddenCellIds: [] });
    set({ tabs: snapshotActiveTab(get()) });
    if (s.viewMode === 'hierarchy') {
      await get().refreshHierarchyView({ fitAfter: true });
    }
  },

  toggleGlobalNets: async () => {
    const s = get();
    const next = !s.showGlobalNets;
    set({ showGlobalNets: next });
    if (s.viewMode === 'hierarchy') {
      await get().refreshHierarchyView({ fitAfter: false });
    } else if (s.activeModuleId !== null) {
      const view = await api.buildConeView({
        module_id: s.activeModuleId,
        existing_cell_ids: s.coneCellIds,
        seed_cell_ids: [],
        seed_port_ids: [],
        seed_net_ids: [],
        direction: 'none',
        depth: 0,
        stop_at_sequential: true,
        hidden_cell_ids: s.hiddenCellIds,
        show_global_nets: next,
      });
      await runLayout(view, set, false, get);
    }
  },

  toggleNetLabels: () => set((s) => ({ showNetLabels: !s.showNetLabels })),

  selectNodes: async (nodeIds, additive = false) => {
    const s = get();
    const nextIds = additive
      ? Array.from(new Set([...s.selectedNodeIds, ...nodeIds]))
      : nodeIds;
    set({ selectedNodeIds: nextIds, inspectedNet: null });

    const primaryId = nextIds[nextIds.length - 1];
    const node = primaryId ? s.laidOutGraph?.nodeById[primaryId] : undefined;
    if (node && node.cellId !== null) {
      try {
        const detail = await api.inspectCell(node.moduleId, node.cellId);
        set({ inspectedCell: detail });
      } catch {
        set({ inspectedCell: null });
      }
    } else if (node && node.portId !== null && node.ports[0]?.netId !== null) {
      const p = node.ports[0];
      set({ inspectedCell: null, highlightedNetId: p.logicalNetId });
      if (p.netId !== null) {
        try {
          const netDetail = await api.inspectNet(node.moduleId, p.netId);
          set({ inspectedNet: netDetail });
        } catch {
          set({ inspectedNet: null });
        }
      }
    } else {
      set({ inspectedCell: null });
    }
    set({ tabs: snapshotActiveTab(get()) });
  },

  selectNet: async (logicalNetId, moduleId, netId) => {
    set({ highlightedNetId: logicalNetId, inspectedCell: null });
    if (
      logicalNetId &&
      moduleId !== null &&
      moduleId !== undefined &&
      netId !== null &&
      netId !== undefined
    ) {
      try {
        const detail = await api.inspectNet(moduleId, netId);
        set({ inspectedNet: detail });
      } catch {
        set({ inspectedNet: null });
      }
    } else {
      set({ inspectedNet: null });
    }
    set({ tabs: snapshotActiveTab(get()) });
  },

  clearSelection: () => {
    set({
      selectedNodeIds: [],
      highlightedNetId: null,
      inspectedCell: null,
      inspectedNet: null,
    });
    set({ tabs: snapshotActiveTab(get()) });
  },

  focusNode: (nodeId) =>
    set((s) => ({ focusRequest: { nodeId, seq: (s.focusRequest?.seq ?? 0) + 1 } })),

  focusCellId: async (moduleId, cellId) => {
    const s = get();
    const activeTab = s.tabs.find((t) => t.id === s.activeTabId);
    if (!activeTab || activeTab.kind === 'report') {
      const modSummary = s.design?.modules.find((m) => m.id === moduleId);
      if (modSummary && modSummary.cell_count > 1500) {
        await get().openCellInCone(moduleId, cellId, 1);
        return;
      }
      await get().openModule(moduleId, modSummary?.name, true);
    }
    const cur = get();
    const existing = cur.laidOutGraph?.nodes.find(
      (n) => n.moduleId === moduleId && n.cellId === cellId,
    );
    if (existing) {
      await get().selectNodes([existing.id], false);
      get().focusNode(existing.id);
      return;
    }
    const modSummary = cur.design?.modules.find((m) => m.id === moduleId);
    if (modSummary && modSummary.cell_count > 1500) {
      await get().openCellInCone(moduleId, cellId, 1);
      return;
    }
    if (cur.activeModuleId !== moduleId || cur.viewMode !== 'hierarchy') {
      await get().openModule(moduleId, modSummary?.name, true);
    }
    const found = get().laidOutGraph?.nodes.find(
      (n) => n.moduleId === moduleId && n.cellId === cellId,
    );
    if (found) {
      await get().selectNodes([found.id], false);
      get().focusNode(found.id);
    }
  },

  focusTopPort: async (portId) => {
    const s = get();
    const topId = s.designReport?.top_module_id ?? s.design?.default_top_module;
    if (topId === undefined || topId === null) return;
    const topName = s.design?.modules.find((m) => m.id === topId)?.name;
    await get().openModule(topId, topName, true);
    const cur = get();
    if (cur.viewGraph === null && cur.layoutStatus === 'idle') {
      await get().refreshHierarchyView({ fitAfter: true });
    }
    const portNode = get().laidOutGraph?.nodes.find(
      (n) => n.moduleId === topId && n.portId === portId,
    );
    if (portNode) {
      await get().selectNodes([portNode.id], false);
      get().focusNode(portNode.id);
    }
  },

  requestFit: () => set((s) => ({ fitRequestSeq: s.fitRequestSeq + 1 })),
  requestZoomToSelection: () => set((s) => ({ zoomSelectionSeq: s.zoomSelectionSeq + 1 })),
}));
