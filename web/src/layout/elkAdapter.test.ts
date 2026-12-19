import ELK from 'elkjs/lib/elk.bundled.js';
import { describe, expect, it } from 'vitest';
import { getLodLevel } from '../renderer/canvasRenderer';
import { SchematicSpatialIndex } from '../renderer/spatialIndex';
import type { ViewGraph } from '../types/netlist';
import {
  elkResultToLaidOutGraph,
  precomputedViewToLaidOutGraph,
  viewGraphToElk,
} from './elkAdapter';

const MOCK_VIEW: ViewGraph = {
  mode: 'hierarchy',
  root_module_id: 0,
  root_module_name: 'top',
  nodes: [
    {
      id: 'port:0',
      label: 'in_a [3:0]',
      instance_path: 'in_a',
      module_id: 0,
      cell_id: null,
      port_id: 0,
      submodule_id: null,
      cell_type: 'input',
      display_type: 'input',
      kind: 'port',
      symbol: 'generic_box',
      category: 'generic',
      op_badge: null,
      is_expanded: false,
      hide_name: false,
      src: null,
      ports: [
        {
          id: 'port:0:p',
          name: 'in_a',
          direction: 'input',
          side: 'east',
          width: 4,
          constant_value: null,
          stub_label: null,
          logical_net_id: 'm0:n0',
          net_id: 0,
          is_global: false,
        },
      ],
      children: [],
      precomputed: { x: 20, y: 40, width: 90, height: 24 },
    },
    {
      id: 'n:u_alu',
      label: 'u_alu',
      instance_path: 'u_alu',
      module_id: 0,
      cell_id: 0,
      port_id: null,
      submodule_id: 1,
      cell_type: 'alu',
      display_type: 'alu',
      kind: 'submodule',
      symbol: 'module',
      category: 'module',
      op_badge: null,
      is_expanded: false,
      hide_name: false,
      src: 'top.v:10.1-10.12',
      ports: [
        {
          id: 'n:u_alu:p:0',
          name: 'a',
          direction: 'input',
          side: 'west',
          width: 4,
          constant_value: null,
          stub_label: null,
          logical_net_id: 'm0:n0',
          net_id: 0,
          is_global: false,
        },
        {
          id: 'n:u_alu:p:1',
          name: 'y',
          direction: 'output',
          side: 'east',
          width: 4,
          constant_value: null,
          stub_label: null,
          logical_net_id: 'm0:n1',
          net_id: 1,
          is_global: false,
        },
      ],
      children: [],
      precomputed: { x: 220, y: 20, width: 140, height: 64 },
    },
  ],
  edges: [
    {
      id: 'e:1',
      source_node: 'port:0',
      source_port: 'port:0:p',
      target_node: 'n:u_alu',
      target_port: 'n:u_alu:p:0',
      width: 4,
      label: 'in_a[3:0]',
      net_name: 'in_a',
      module_id: 0,
      net_id: 0,
      logical_net_id: 'm0:n0',
      is_global: false,
      sections: [
        { x: 110, y: 52 },
        { x: 165, y: 52 },
        { x: 165, y: 41 },
        { x: 220, y: 41 },
      ],
    },
  ],
  visible_cell_count: 1,
  visible_edge_count: 1,
  total_module_cells: 1,
  exceeds_auto_layout_limit: false,
  truncated: false,
  precomputed_layout: true,
  visible_cell_ids: [0],
};

describe('elkAdapter & SpatialIndex', () => {
  it('converts ViewGraph to ELK graph with fixed port constraints and orthogonal routing', () => {
    const elk = viewGraphToElk(MOCK_VIEW);
    expect(elk.layoutOptions?.['elk.edgeRouting']).toBe('ORTHOGONAL');
    expect(elk.layoutOptions?.['elk.hierarchyHandling']).toBe('INCLUDE_CHILDREN');
    expect(elk.children?.length).toBe(2);
    expect(elk.edges?.length).toBe(1);
    const alu = elk.children?.find((c) => c.id === 'n:u_alu');
    expect(alu?.ports?.length).toBe(2);
    expect(alu?.ports?.[0].layoutOptions?.['elk.port.side']).toBe('WEST');
  });

  it('converts precomputed Rust layout and supports RBush hit-testing on nodes, toggles, and edges', () => {
    const graph = precomputedViewToLaidOutGraph(MOCK_VIEW, 1.2);
    expect(graph.engine).toBe('rust-fast');
    expect(graph.nodes.length).toBe(2);
    expect(graph.edges.length).toBe(1);

    const index = new SchematicSpatialIndex(graph);
    // Hit wire midpoint
    const edgeHit = index.hitTest(165, 46, 1.0);
    expect(edgeHit?.kind).toBe('edge');
    if (edgeHit?.kind === 'edge') {
      expect(edgeHit.edge.logicalNetId).toBe('m0:n0');
    }

    // Hit submodule expand toggle button in top-right corner of u_alu (x=220, w=140 -> toggle around x=346, y=34)
    const toggleHit = index.hitTest(346, 34, 1.0);
    expect(toggleHit?.kind).toBe('expand_toggle');

    // Hit interior of u_alu
    const nodeHit = index.hitTest(280, 55, 1.0);
    expect(nodeHit?.kind).toBe('node');
  });

  it('computes LOD thresholds and ELK result bounds accurately', () => {
    expect(getLodLevel(0.8)).toBe('high');
    expect(getLodLevel(0.3)).toBe('medium');
    expect(getLodLevel(0.08)).toBe('overview');

    const laidOut = elkResultToLaidOutGraph(
      MOCK_VIEW,
      {
        id: 'root',
        children: [
          { id: 'port:0', x: 10, y: 20, width: 80, height: 24, ports: [{ id: 'port:0:p', x: 80, y: 12 }] },
          {
            id: 'n:u_alu',
            x: 180,
            y: 10,
            width: 130,
            height: 60,
            ports: [
              { id: 'n:u_alu:p:0', x: 0, y: 20 },
              { id: 'n:u_alu:p:1', x: 130, y: 30 },
            ],
          },
        ],
        edges: [
          {
            id: 'e:1',
            sources: ['port:0:p'],
            targets: ['n:u_alu:p:0'],
            sections: [
              {
                id: 's0',
                startPoint: { x: 90, y: 32 },
                bendPoints: [{ x: 135, y: 32 }, { x: 135, y: 30 }],
                endPoint: { x: 180, y: 30 },
              },
            ],
          },
        ],
      },
      5.0,
    );
    expect(laidOut.nodes.length).toBe(2);
    expect(laidOut.edges[0].points.length).toBe(4);
    expect(laidOut.bounds.minX).toBe(10);
    expect(laidOut.bounds.maxX).toBe(310);
  });

  it('executes real ELK hierarchical orthogonal layout cleanly on ViewGraph', async () => {
    const elk = new ELK({ algorithms: ['layered'] });
    const elkInput = viewGraphToElk({ ...MOCK_VIEW, precomputed_layout: false });
    const result = await elk.layout(elkInput);
    const laidOut = elkResultToLaidOutGraph(MOCK_VIEW, result, 10);

    expect(laidOut.nodes.length).toBe(2);
    expect(laidOut.edges.length).toBe(1);
    expect(laidOut.edges[0].points.length).toBeGreaterThanOrEqual(2);
    // Input port should be laid out to the left of u_alu (direction: RIGHT)
    const portNode = laidOut.nodeById['port:0'];
    const aluNode = laidOut.nodeById['n:u_alu'];
    expect(portNode.x).toBeLessThan(aluNode.x);
  });

  it('aligns outer and inner wires of expanded submodules exactly to their port coordinates', async () => {
    const expandedView: ViewGraph = {
      ...MOCK_VIEW,
      precomputed_layout: false,
      nodes: [
        MOCK_VIEW.nodes[0],
        {
          ...MOCK_VIEW.nodes[1],
          is_expanded: true,
          children: [
            {
              id: 'n:u_alu/u_add',
              label: 'u_add',
              instance_path: 'u_alu/u_add',
              module_id: 1,
              cell_id: 0,
              port_id: null,
              submodule_id: null,
              cell_type: '$add',
              display_type: 'add',
              kind: 'cell',
              symbol: 'alu',
              category: 'datapath',
              op_badge: '+',
              is_expanded: false,
              hide_name: false,
              src: null,
              ports: [
                {
                  id: 'n:u_alu/u_add:p:0',
                  name: 'A',
                  direction: 'input',
                  side: 'west',
                  width: 4,
                  constant_value: null,
                  stub_label: null,
                  logical_net_id: 'm0:n0',
                  net_id: 0,
                  is_global: false,
                },
                {
                  id: 'n:u_alu/u_add:p:1',
                  name: 'Y',
                  direction: 'output',
                  side: 'east',
                  width: 4,
                  constant_value: null,
                  stub_label: null,
                  logical_net_id: 'm0:n1',
                  net_id: 1,
                  is_global: false,
                },
              ],
              children: [],
              precomputed: null,
            },
          ],
        },
      ],
      edges: [
        MOCK_VIEW.edges[0],
        {
          id: 'e:inner_in',
          source_node: 'n:u_alu',
          source_port: 'n:u_alu:p:0',
          target_node: 'n:u_alu/u_add',
          target_port: 'n:u_alu/u_add:p:0',
          width: 4,
          label: 'a[3:0]',
          net_name: 'a',
          module_id: 1,
          net_id: 0,
          logical_net_id: 'm0:n0',
          is_global: false,
          sections: null,
        },
        {
          id: 'e:inner_out',
          source_node: 'n:u_alu/u_add',
          source_port: 'n:u_alu/u_add:p:1',
          target_node: 'n:u_alu',
          target_port: 'n:u_alu:p:1',
          width: 4,
          label: 'y[3:0]',
          net_name: 'y',
          module_id: 1,
          net_id: 1,
          logical_net_id: 'm0:n1',
          is_global: false,
          sections: null,
        },
      ],
    };

    const elk = new ELK({ algorithms: ['layered'] });
    const result = await elk.layout(viewGraphToElk(expandedView));
    const laidOut = elkResultToLaidOutGraph(expandedView, result, 10);

    const portById = new Map(laidOut.ports.map((p) => [p.id, p]));
    expect(laidOut.edges.length).toBe(3);

    for (const edge of laidOut.edges) {
      const srcPort = portById.get(edge.sourcePort)!;
      const dstPort = portById.get(edge.targetPort)!;
      const start = edge.points[0];
      const end = edge.points[edge.points.length - 1];
      expect(Math.hypot(start.x - srcPort.x, start.y - srcPort.y)).toBeLessThan(2);
      expect(Math.hypot(end.x - dstPort.x, end.y - dstPort.y)).toBeLessThan(2);
    }
  });
});
