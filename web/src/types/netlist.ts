export type PortDirection = 'input' | 'output' | 'inout';

export type SymbolKind =
  | 'module'
  | 'and'
  | 'nand'
  | 'or'
  | 'nor'
  | 'xor'
  | 'xnor'
  | 'not'
  | 'buf'
  | 'mux'
  | 'dff'
  | 'latch'
  | 'alu'
  | 'comparator'
  | 'memory'
  | 'lut'
  | 'generic_box'
  | 'split_join';

export type CellCategory =
  | 'module'
  | 'logic'
  | 'datapath'
  | 'mux'
  | 'sequential'
  | 'memory'
  | 'fpga_lut'
  | 'generic';

export type ViewMode = 'hierarchy' | 'cone';
export type ViewNodeKind = 'port' | 'cell' | 'submodule';
export type PortSide = 'west' | 'east' | 'south' | 'north';
export type ConeDirection = 'none' | 'fan_in' | 'fan_out' | 'both';
export type SearchKind = 'all' | 'module' | 'cell' | 'net' | 'port';

export interface DecodedAttr {
  key: string;
  display: string;
  raw: string;
}

export interface ModuleSummary {
  id: number;
  name: string;
  port_count: number;
  cell_count: number;
  submodule_instance_count: number;
  net_count: number;
  is_top: boolean;
  src: string | null;
  cell_type_counts: [string, number][];
}

export interface DesignSummary {
  creator: string;
  file_name: string | null;
  module_count: number;
  total_cells: number;
  total_nets: number;
  top_modules: number[];
  default_top_module: number;
  parse_time_ms: number;
  global_fanout_threshold: number;
  modules: ModuleSummary[];
}

export interface ViewPort {
  id: string;
  name: string;
  direction: PortDirection;
  side: PortSide;
  width: number;
  constant_value: string | null;
  stub_label: string | null;
  logical_net_id: string | null;
  net_id: number | null;
  is_global: boolean;
}

export interface PrecomputedRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface ViewNode {
  id: string;
  label: string;
  instance_path: string;
  module_id: number;
  cell_id: number | null;
  port_id: number | null;
  submodule_id: number | null;
  cell_type: string;
  display_type: string;
  kind: ViewNodeKind;
  symbol: SymbolKind;
  category: CellCategory;
  op_badge: string | null;
  is_expanded: boolean;
  hide_name: boolean;
  src: string | null;
  ports: ViewPort[];
  children: ViewNode[];
  precomputed: PrecomputedRect | null;
}

export interface ViewEdge {
  id: string;
  source_node: string;
  source_port: string;
  target_node: string;
  target_port: string;
  width: number;
  label: string;
  net_name: string;
  module_id: number;
  net_id: number | null;
  logical_net_id: string;
  is_global: boolean;
  sections: Point[] | null;
}

export interface ViewGraph {
  mode: ViewMode;
  root_module_id: number;
  root_module_name: string;
  nodes: ViewNode[];
  edges: ViewEdge[];
  visible_cell_count: number;
  visible_edge_count: number;
  total_module_cells: number;
  exceeds_auto_layout_limit: boolean;
  truncated: boolean;
  precomputed_layout: boolean;
  visible_cell_ids: number[];
}

export interface HierarchyViewRequest {
  module_id: number;
  expanded_paths: string[];
  hidden_paths: string[];
  show_global_nets: boolean;
  force_full_layout?: boolean;
  use_fast_layout?: boolean;
  auto_layout_limit?: number;
}

export interface ConeViewRequest {
  module_id: number;
  existing_cell_ids: number[];
  seed_cell_ids: number[];
  seed_port_ids: number[];
  seed_net_ids: number[];
  direction: ConeDirection;
  depth: number;
  stop_at_sequential: boolean;
  bit_filter?: number[] | null;
  shortest_path?: [number, number] | null;
  hidden_cell_ids: number[];
  show_global_nets: boolean;
  max_nodes?: number;
}

export interface HierarchyItem {
  name: string;
  display_name: string;
  path: string;
  module_id: number;
  cell_id: number;
  cell_type: string;
  display_type: string;
  submodule_id: number | null;
  has_children: boolean;
  child_cell_count: number;
  symbol: SymbolKind;
  category: CellCategory;
  hide_name: boolean;
}

export interface ModulePortItem {
  id: number;
  name: string;
  direction: PortDirection;
  width: number;
}

export interface ModuleNetItem {
  id: number;
  name: string;
  width: number;
  fanout: number;
  is_global: boolean;
  hide_name: boolean;
}

export interface HierarchyChildrenResponse {
  module_id: number;
  module_name: string;
  path: string;
  submodules: HierarchyItem[];
  leaf_cells: HierarchyItem[];
  total_leaf_cells: number;
  ports: ModulePortItem[];
  nets: ModuleNetItem[];
  total_nets: number;
}

export interface PinConnectionSummary {
  pin_name: string;
  direction: PortDirection;
  width: number;
  constant_value: string | null;
  net_id: number | null;
  net_name: string | null;
  bit_range: string | null;
  is_global: boolean;
}

export interface CellDetail {
  module_id: number;
  module_name: string;
  cell_id: number;
  name: string;
  cell_type: string;
  submodule_id: number | null;
  symbol: SymbolKind;
  category: CellCategory;
  op_badge: string | null;
  src: string | null;
  params: DecodedAttr[];
  attrs: DecodedAttr[];
  pins: PinConnectionSummary[];
}

export interface EndpointSummary {
  kind: 'port' | 'cell';
  port_id: number | null;
  cell_id: number | null;
  name: string;
  cell_type: string | null;
  pin_name: string;
  direction: PortDirection;
  bit_count: number;
}

export interface NetDetail {
  module_id: number;
  module_name: string;
  net_id: number;
  name: string;
  width: number;
  offset: number;
  upto: boolean;
  signed: boolean;
  is_global: boolean;
  fanout: number;
  src: string | null;
  drivers: EndpointSummary[];
  loads: EndpointSummary[];
}

export interface SearchRequest {
  query: string;
  kind: SearchKind;
  module_id?: number | null;
  limit?: number;
  use_regex?: boolean;
}

export interface SearchHit {
  kind: 'module' | 'cell' | 'net' | 'port';
  name: string;
  detail: string;
  module_id: number;
  module_name: string;
  cell_id: number | null;
  net_id: number | null;
  port_id: number | null;
  submodule_id: number | null;
  score: number;
}

export interface SearchResponse {
  query: string;
  total_matches: number;
  hits: SearchHit[];
}

export interface SourceLine {
  number: number;
  text: string;
  highlighted: boolean;
}

export interface SourceSnippet {
  file: string;
  resolved_path: string;
  start_line: number;
  end_line: number;
  lines: SourceLine[];
}

// Post-layout geometry structures for high-FPS Canvas2D + RBush rendering
export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface LaidOutPort {
  id: string;
  nodeId: string;
  name: string;
  direction: PortDirection;
  side: PortSide;
  width: number;
  x: number; // absolute world X
  y: number; // absolute world Y
  constantValue: string | null;
  stubLabel: string | null;
  logicalNetId: string | null;
  netId: number | null;
  isGlobal: boolean;
}

export interface LaidOutNode {
  id: string;
  label: string;
  instancePath: string;
  moduleId: number;
  cellId: number | null;
  portId: number | null;
  submoduleId: number | null;
  cellType: string;
  displayType: string;
  kind: ViewNodeKind;
  symbol: SymbolKind;
  category: CellCategory;
  opBadge: string | null;
  isExpanded: boolean;
  hideName: boolean;
  src: string | null;
  depth: number;
  x: number;
  y: number;
  width: number;
  height: number;
  ports: LaidOutPort[];
}

export interface LaidOutEdge {
  id: string;
  sourceNode: string;
  sourcePort: string;
  targetNode: string;
  targetPort: string;
  width: number;
  label: string;
  netName: string;
  moduleId: number;
  netId: number | null;
  logicalNetId: string;
  isGlobal: boolean;
  points: Point[];
  bounds: Bounds;
}

export interface JunctionDot {
  x: number;
  y: number;
  logicalNetId: string;
  width: number;
}

export interface LaidOutGraph {
  nodes: LaidOutNode[];
  nodeById: Record<string, LaidOutNode>;
  ports: LaidOutPort[];
  edges: LaidOutEdge[];
  junctions: JunctionDot[];
  bounds: Bounds;
  layoutTimeMs: number;
  engine: 'elk' | 'rust-fast';
}

export interface FamilyCount {
  category: CellCategory;
  label: string;
  count: number;
  percent: number;
}

export interface CellTypeStat {
  cell_type: string;
  display_type: string;
  category: CellCategory;
  count: number;
  percent: number;
}

export interface ReportPortItem {
  id: number;
  name: string;
  direction: PortDirection;
  width: number;
  signed: boolean;
  fanout: number;
  is_global: boolean;
}

export interface TopIoSummary {
  input_ports: number;
  output_ports: number;
  inout_ports: number;
  input_bits: number;
  output_bits: number;
  inout_bits: number;
  ports: ReportPortItem[];
}

export interface ModuleReportRow {
  id: number;
  name: string;
  is_top: boolean;
  instance_count: number;
  port_count: number;
  submodule_count: number;
  local_leaf_cells: number;
  elaborated_leaf_cells: number;
  net_count: number;
  src: string | null;
}

export interface HighFanoutNetItem {
  module_id: number;
  net_id: number;
  name: string;
  width: number;
  fanout: number;
  is_global: boolean;
}

export interface DiagnosticNetItem {
  module_id: number;
  net_id: number;
  name: string;
  width: number;
  drivers: number;
  loads: number;
}

export interface DesignDiagnostics {
  undriven_total: number;
  floating_total: number;
  multi_driver_total: number;
  undriven_nets: DiagnosticNetItem[];
  floating_nets: DiagnosticNetItem[];
  multi_driver_nets: DiagnosticNetItem[];
}

export interface DesignReport {
  file_name: string | null;
  creator: string;
  parse_time_ms: number;
  top_module_id: number;
  top_module_name: string;
  top_module_src: string | null;
  unique_module_count: number;
  max_hierarchy_depth: number;
  elaborated_leaf_cells: number;
  elaborated_submodule_instances: number;
  sequential_cells: number;
  combinational_cells: number;
  total_definition_cells: number;
  total_definition_nets: number;
  top_comb_depth: number;
  family_breakdown: FamilyCount[];
  cell_utilization: CellTypeStat[];
  top_io: TopIoSummary;
  modules: ModuleReportRow[];
  high_fanout_nets: HighFanoutNetItem[];
  diagnostics: DesignDiagnostics;
}
