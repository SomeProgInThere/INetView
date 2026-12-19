import { describe, expect, it } from 'vitest';
import { formatBitRange } from '../renderer/symbols';
import { useNetlistStore } from './useNetlistStore';

describe('UI Overhaul defaults, bit formatting & multi-tab store', () => {
  it('formats bit ranges using [x:0] notation', () => {
    expect(formatBitRange(1)).toBe('');
    expect(formatBitRange(4)).toBe('[3:0]');
    expect(formatBitRange(8)).toBe('[7:0]');
    expect(formatBitRange(32)).toBe('[31:0]');
  });

  it('defaults wire net labels to OFF and manages VS Code panel toggles', () => {
    const s = useNetlistStore.getState();
    expect(s.showNetLabels).toBe(false);
    expect(s.primarySidebarOpen).toBe(true);
    expect(s.hierarchySectionOpen).toBe(true);
    expect(s.secondarySidebarOpen).toBe(true);
    expect(s.bottomPanelOpen).toBe(false);

    s.toggleHierarchySection();
    expect(useNetlistStore.getState().hierarchySectionOpen).toBe(false);
    s.toggleHierarchySection();
    expect(useNetlistStore.getState().hierarchySectionOpen).toBe(true);

    s.toggleNetLabels();
    expect(useNetlistStore.getState().showNetLabels).toBe(true);
    s.toggleNetLabels();
    expect(useNetlistStore.getState().showNetLabels).toBe(false);

    // Clicking active activity collapses primary sidebar (VS Code behavior)
    s.setActiveActivity('hierarchy');
    expect(useNetlistStore.getState().primarySidebarOpen).toBe(false);
    s.setActiveActivity('modules');
    expect(useNetlistStore.getState().primarySidebarOpen).toBe(true);
    expect(useNetlistStore.getState().activeActivity).toBe('modules');
  });

  it('switches, cycles, and closes tabs preserving per-tab cameras', () => {
    useNetlistStore.setState({
      tabs: [
        {
          id: 't1',
          kind: 'schematic',
          title: 'top',
          activeModuleId: 0,
          breadcrumbs: [{ moduleId: 0, label: 'top' }],
          viewMode: 'hierarchy',
          expandedPaths: [],
          hiddenPaths: [],
          hiddenCellIds: [],
          coneCellIds: [],
          viewGraph: null,
          laidOutGraph: null,
          layoutStatus: 'ready',
          layoutError: null,
          selectedNodeIds: [],
          highlightedNetId: null,
          inspectedCell: null,
          inspectedNet: null,
          savedCamera: { x: 10, y: 20, zoom: 1.5 },
        },
        {
          id: 't2',
          kind: 'schematic',
          title: 'u_alu',
          activeModuleId: 1,
          breadcrumbs: [{ moduleId: 1, label: 'u_alu' }],
          viewMode: 'hierarchy',
          expandedPaths: [],
          hiddenPaths: [],
          hiddenCellIds: [],
          coneCellIds: [],
          viewGraph: null,
          laidOutGraph: null,
          layoutStatus: 'ready',
          layoutError: null,
          selectedNodeIds: [],
          highlightedNetId: null,
          inspectedCell: null,
          inspectedNet: null,
          savedCamera: { x: 100, y: 200, zoom: 0.8 },
        },
      ],
      activeTabId: 't1',
      activeModuleId: 0,
      breadcrumbs: [{ moduleId: 0, label: 'top' }],
      savedCamera: { x: 10, y: 20, zoom: 1.5 },
    });

    useNetlistStore.getState().cycleTab(1);
    expect(useNetlistStore.getState().activeTabId).toBe('t2');
    expect(useNetlistStore.getState().savedCamera).toEqual({ x: 100, y: 200, zoom: 0.8 });

    useNetlistStore.getState().closeTab('t2');
    expect(useNetlistStore.getState().tabs.length).toBe(1);
    expect(useNetlistStore.getState().activeTabId).toBe('t1');
    expect(useNetlistStore.getState().savedCamera).toEqual({ x: 10, y: 20, zoom: 1.5 });
  });

  it('opens and preserves Report tab title across tab switches', () => {
    useNetlistStore.setState({
      design: {
        creator: 'Yosys',
        file_name: 'demo.json',
        module_count: 1,
        total_cells: 4,
        total_nets: 5,
        top_modules: [0],
        default_top_module: 0,
        parse_time_ms: 1.2,
        global_fanout_threshold: 24,
        modules: [
          {
            id: 0,
            name: 'top',
            port_count: 2,
            cell_count: 4,
            submodule_instance_count: 0,
            net_count: 5,
            is_top: true,
            src: null,
            cell_type_counts: [],
          },
        ],
      },
      designReport: {
        file_name: 'demo.json',
        creator: 'Yosys',
        parse_time_ms: 1.2,
        top_module_id: 0,
        top_module_name: 'top',
        top_module_src: null,
        unique_module_count: 1,
        max_hierarchy_depth: 0,
        elaborated_leaf_cells: 4,
        elaborated_submodule_instances: 0,
        sequential_cells: 1,
        combinational_cells: 3,
        total_definition_cells: 4,
        total_definition_nets: 5,
        top_comb_depth: 2,
        family_breakdown: [],
        cell_utilization: [],
        top_io: {
          input_ports: 1,
          output_ports: 1,
          inout_ports: 0,
          input_bits: 1,
          output_bits: 1,
          inout_bits: 0,
          ports: [],
        },
        modules: [],
        high_fanout_nets: [],
        diagnostics: {
          undriven_total: 0,
          floating_total: 0,
          multi_driver_total: 0,
          undriven_nets: [],
          floating_nets: [],
          multi_driver_nets: [],
        },
      },
      loadingReport: false,
      tabs: [
        {
          id: 't-top',
          kind: 'schematic',
          title: 'top',
          activeModuleId: 0,
          breadcrumbs: [{ moduleId: 0, label: 'top' }],
          viewMode: 'hierarchy',
          expandedPaths: [],
          hiddenPaths: [],
          hiddenCellIds: [],
          coneCellIds: [],
          viewGraph: null,
          laidOutGraph: null,
          layoutStatus: 'ready',
          layoutError: null,
          selectedNodeIds: [],
          highlightedNetId: null,
          inspectedCell: null,
          inspectedNet: null,
          savedCamera: null,
        },
      ],
      activeTabId: 't-top',
      activeModuleId: 0,
      breadcrumbs: [{ moduleId: 0, label: 'top' }],
    });

    useNetlistStore.getState().openReportTab();
    expect(useNetlistStore.getState().activeTabId).toBe('tab-report');
    expect(useNetlistStore.getState().tabs[0].kind).toBe('report');
    expect(useNetlistStore.getState().tabs[0].title).toBe('Report');

    // Switching away and back must preserve title 'Report'
    useNetlistStore.getState().switchTab('t-top');
    const reportTabAfter = useNetlistStore.getState().tabs.find((t) => t.id === 'tab-report');
    expect(reportTabAfter?.title).toBe('Report');

    useNetlistStore.getState().openReportTab();
    expect(useNetlistStore.getState().activeTabId).toBe('tab-report');
    expect(useNetlistStore.getState().tabs.filter((t) => t.kind === 'report').length).toBe(1);
  });
});
