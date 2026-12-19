import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileBarChart2,
  FileCode2,
  Layers,
  Search,
} from 'lucide-react';
import { DARK_PALETTE, formatBitRange } from '../renderer/symbols';
import { useNetlistStore } from '../state/useNetlistStore';
import type { CellCategory, DiagnosticNetItem } from '../types/netlist';

type UtilSortKey = 'display_type' | 'cell_type' | 'category' | 'count' | 'percent';

const FAMILY_LABELS: Record<CellCategory, string> = {
  module: 'Submodule',
  logic: 'Logic',
  sequential: 'Sequential',
  mux: 'Mux',
  datapath: 'Datapath',
  memory: 'Memory',
  fpga_lut: 'FPGA LUT',
  generic: 'Generic',
};

const DiagnosticCard: React.FC<{
  title: string;
  description: string;
  total: number;
  items: DiagnosticNetItem[];
  onTraceNet: (moduleId: number, netId: number) => void;
}> = ({ title, description, total, items, onTraceNet }) => {
  const [expanded, setExpanded] = useState(total > 0);
  const ok = total === 0;

  return (
    <div className="bg-[#252526] border border-[#3c3c3c] rounded-[4px] overflow-hidden">
      <button
        onClick={() => setExpanded((v) => !v)}
        className="w-full px-3 py-2 flex items-center gap-2 hover:bg-[#2a2d2e] cursor-pointer text-left"
      >
        {expanded ? (
          <ChevronDown className="w-3.5 h-3.5 text-[#858585] shrink-0" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 text-[#858585] shrink-0" />
        )}
        {ok ? (
          <CheckCircle2 className="w-3.5 h-3.5 text-[#4ec9b0] shrink-0" />
        ) : (
          <AlertTriangle className="w-3.5 h-3.5 text-[#cca700] shrink-0" />
        )}
        <div className="flex-1 min-w-0">
          <div className="text-xs font-medium text-[#d4d4d4] truncate">{title}</div>
          <div className="text-[0.65rem] text-[#858585] truncate">{description}</div>
        </div>
        <span
          className={`px-1.5 py-0.5 rounded-[3px] font-mono text-[0.68rem] font-semibold shrink-0 ${
            ok
              ? 'bg-[#1f3b36] text-[#4ec9b0] border border-[#4ec9b0]/30'
              : 'bg-[#3d3217] text-[#cca700] border border-[#cca700]/40'
          }`}
        >
          {total}
        </span>
      </button>

      {expanded && (
        <div className="border-t border-[#333333] max-h-56 overflow-y-auto">
          {items.length === 0 ? (
            <div className="px-3 py-2.5 text-[0.68rem] text-[#858585]">No issues detected.</div>
          ) : (
            <table className="w-full text-[0.68rem] font-mono">
              <thead className="bg-[#1e1e1e] text-[#858585] sticky top-0">
                <tr>
                  <th className="text-left px-3 py-1 font-normal">Net</th>
                  <th className="text-right px-2 py-1 font-normal">Drv</th>
                  <th className="text-right px-3 py-1 font-normal">Load</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr
                    key={`${item.module_id}-${item.net_id}`}
                    onClick={() => onTraceNet(item.module_id, item.net_id)}
                    className="border-t border-[#2d2d30] hover:bg-[#094771]/40 cursor-pointer text-[#cccccc]"
                    title="Trace net in cone view"
                  >
                    <td className="px-3 py-1 truncate max-w-[14rem] text-[#9cdcfe]">
                      {item.name}
                      {item.width > 1 && (
                        <span className="text-[#858585] ml-1">{formatBitRange(item.width)}</span>
                      )}
                    </td>
                    <td className="px-2 py-1 text-right text-[#d4d4d4]">{item.drivers}</td>
                    <td className="px-3 py-1 text-right text-[#d4d4d4]">{item.loads}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {total > items.length && (
            <div className="px-3 py-1.5 text-[0.65rem] text-[#858585] border-t border-[#2d2d30]">
              Showing first {items.length} of {total}.
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const DesignReportView: React.FC = () => {
  const report = useNetlistStore((s) => s.designReport);
  const loadingReport = useNetlistStore((s) => s.loadingReport);
  const reportError = useNetlistStore((s) => s.reportError);
  const openModuleInNewTab = useNetlistStore((s) => s.openModuleInNewTab);
  const openNetInCone = useNetlistStore((s) => s.openNetInCone);
  const focusTopPort = useNetlistStore((s) => s.focusTopPort);
  const inspectSrc = useNetlistStore((s) => s.inspectSrc);

  const [utilFilter, setUtilFilter] = useState('');
  const [utilSortKey, setUtilSortKey] = useState<UtilSortKey>('count');
  const [utilSortDesc, setUtilSortDesc] = useState(true);
  const [hoveredCategory, setHoveredCategory] = useState<CellCategory | null>(null);

  const filteredUtil = useMemo(() => {
    if (!report) return [];
    const q = utilFilter.trim().toLowerCase();
    const rows = q
      ? report.cell_utilization.filter(
          (r) =>
            r.display_type.toLowerCase().includes(q) ||
            r.cell_type.toLowerCase().includes(q) ||
            FAMILY_LABELS[r.category].toLowerCase().includes(q),
        )
      : report.cell_utilization;
    return [...rows].sort((a, b) => {
      let cmp = 0;
      switch (utilSortKey) {
        case 'display_type':
          cmp = a.display_type.localeCompare(b.display_type);
          break;
        case 'cell_type':
          cmp = a.cell_type.localeCompare(b.cell_type);
          break;
        case 'category':
          cmp = FAMILY_LABELS[a.category].localeCompare(FAMILY_LABELS[b.category]);
          break;
        case 'count':
          cmp = a.count - b.count;
          break;
        case 'percent':
          cmp = a.percent - b.percent;
          break;
      }
      return utilSortDesc ? -cmp : cmp;
    });
  }, [report, utilFilter, utilSortKey, utilSortDesc]);

  const toggleSort = (key: UtilSortKey) => {
    if (utilSortKey === key) {
      setUtilSortDesc((d) => !d);
    } else {
      setUtilSortKey(key);
      setUtilSortDesc(key === 'count' || key === 'percent');
    }
  };

  if (loadingReport && !report) {
    return (
      <div className="flex-1 flex items-center justify-center bg-[#1e1e1e] text-[#9cdcfe] text-xs font-mono">
        Generating netlist design report…
      </div>
    );
  }

  if (reportError && !report) {
    return (
      <div className="flex-1 flex items-center justify-center bg-[#1e1e1e] text-[#f48771] text-xs p-6">
        Failed to generate design report: {reportError}
      </div>
    );
  }

  if (!report) {
    return (
      <div className="flex-1 flex items-center justify-center bg-[#1e1e1e] text-[#858585] text-xs">
        Open a Yosys JSON netlist to view its design report.
      </div>
    );
  }

  const totalLint =
    report.diagnostics.undriven_total +
    report.diagnostics.floating_total +
    report.diagnostics.multi_driver_total;
  const maxPct = Math.max(1, ...report.cell_utilization.map((c) => c.percent));

  const renderSortIcon = (key: UtilSortKey) => {
    if (utilSortKey !== key) return null;
    return utilSortDesc ? (
      <ArrowDown className="w-2.5 h-2.5 inline ml-0.5 text-[#569cd6]" />
    ) : (
      <ArrowUp className="w-2.5 h-2.5 inline ml-0.5 text-[#569cd6]" />
    );
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-[#1e1e1e] text-[#cccccc]">
      <div className="max-w-6xl mx-auto px-5 py-4 space-y-5">
        {/* Header */}
        <header className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-[#333333]">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <FileBarChart2 className="w-5 h-5 text-[#dcdcaa] shrink-0" />
              <h1 className="text-base font-semibold text-white truncate">
                {report.file_name ?? report.top_module_name}
              </h1>
              <span className="px-1.5 py-0.5 rounded-[3px] bg-[#2d2d30] border border-[#3e3e42] text-[0.65rem] font-mono text-[#4ec9b0]">
                top: {report.top_module_name}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[0.7rem] text-[#858585] font-mono">
              <span>{report.creator || 'Yosys JSON'}</span>
              <span>·</span>
              <span>parsed in {report.parse_time_ms.toFixed(1)} ms</span>
              {report.top_module_src && (
                <>
                  <span>·</span>
                  <button
                    onClick={() => inspectSrc(report.top_module_src!)}
                    className="inline-flex items-center gap-1 text-[#9cdcfe] hover:underline cursor-pointer"
                  >
                    <FileCode2 className="w-3 h-3" />
                    {report.top_module_src.split('|')[0]}
                  </button>
                </>
              )}
            </div>
          </div>
        </header>

        {/* KPI Cards */}
        <section className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2.5">
          <div className="bg-[#252526] border border-[#333333] rounded-[4px] p-3">
            <div className="text-[0.65rem] uppercase tracking-wider text-[#858585]">
              Leaf Cells
            </div>
            <div className="mt-1 text-lg font-mono font-semibold text-white">
              {report.elaborated_leaf_cells.toLocaleString()}
            </div>
            <div className="mt-0.5 text-[0.65rem] text-[#858585] font-mono">
              {report.elaborated_submodule_instances.toLocaleString()} sub inst
            </div>
          </div>

          <div className="bg-[#252526] border border-[#333333] rounded-[4px] p-3">
            <div className="text-[0.65rem] uppercase tracking-wider text-[#858585]">Modules</div>
            <div className="mt-1 text-lg font-mono font-semibold text-[#4ec9b0]">
              {report.unique_module_count}
            </div>
            <div className="mt-0.5 text-[0.65rem] text-[#858585] font-mono">
              max depth {report.max_hierarchy_depth}
            </div>
          </div>

          <div className="bg-[#252526] border border-[#333333] rounded-[4px] p-3">
            <div className="text-[0.65rem] uppercase tracking-wider text-[#858585]">
              Seq / Comb
            </div>
            <div className="mt-1 text-base font-mono font-semibold text-white">
              <span className="text-[#e5a05c]">{report.sequential_cells.toLocaleString()}</span>
              <span className="text-[#666] mx-1">/</span>
              <span className="text-[#569cd6]">{report.combinational_cells.toLocaleString()}</span>
            </div>
            <div className="mt-0.5 text-[0.65rem] text-[#858585] font-mono">
              {report.elaborated_leaf_cells > 0
                ? `${((report.sequential_cells * 100) / report.elaborated_leaf_cells).toFixed(1)}% seq`
                : '0% seq'}
            </div>
          </div>

          <div className="bg-[#252526] border border-[#333333] rounded-[4px] p-3">
            <div className="text-[0.65rem] uppercase tracking-wider text-[#858585]">
              Top I/O Bits
            </div>
            <div className="mt-1 text-lg font-mono font-semibold text-white">
              {report.top_io.input_bits + report.top_io.output_bits + report.top_io.inout_bits}
            </div>
            <div className="mt-0.5 text-[0.65rem] text-[#858585] font-mono">
              IN {report.top_io.input_bits} · OUT {report.top_io.output_bits} · IO{' '}
              {report.top_io.inout_bits}
            </div>
          </div>

          <div className="bg-[#252526] border border-[#333333] rounded-[4px] p-3">
            <div className="text-[0.65rem] uppercase tracking-wider text-[#858585]">
              Comb Depth
            </div>
            <div className="mt-1 text-lg font-mono font-semibold text-[#dcdcaa]">
              {report.top_comb_depth}
            </div>
            <div className="mt-0.5 text-[0.65rem] text-[#858585] font-mono">top est. stages</div>
          </div>

          <div className="bg-[#252526] border border-[#333333] rounded-[4px] p-3">
            <div className="text-[0.65rem] uppercase tracking-wider text-[#858585]">
              Lint Warnings
            </div>
            <div
              className={`mt-1 text-lg font-mono font-semibold ${
                totalLint === 0 ? 'text-[#4ec9b0]' : 'text-[#cca700]'
              }`}
            >
              {totalLint}
            </div>
            <div className="mt-0.5 text-[0.65rem] text-[#858585] font-mono">
              {totalLint === 0 ? 'clean top netlist' : 'see diagnostics'}
            </div>
          </div>
        </section>

        {/* Logic Family Breakdown */}
        <section className="bg-[#252526] border border-[#333333] rounded-[4px] p-3.5">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#cccccc] flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-[#569cd6]" />
              Logic Family Breakdown
            </h2>
            <span className="text-[0.65rem] font-mono text-[#858585]">
              {report.elaborated_leaf_cells.toLocaleString()} elaborated leaf cells
            </span>
          </div>

          {report.family_breakdown.length === 0 ? (
            <div className="text-xs text-[#858585]">No leaf cells in elaborated hierarchy.</div>
          ) : (
            <div className="flex flex-col sm:flex-row items-center gap-6 py-1">
              <svg
                viewBox="0 0 180 180"
                className="w-40 h-40 shrink-0"
                role="img"
                aria-label="Logic family breakdown pie chart"
              >
                {(() => {
                  const cx = 90;
                  const cy = 90;
                  const r = 80;
                  let angle = -Math.PI / 2;
                  return report.family_breakdown.map((f) => {
                    const color = DARK_PALETTE.familyColors[f.category].stroke;
                    const isHovered = hoveredCategory === f.category;
                    const isDimmed = hoveredCategory !== null && !isHovered;
                    const tip = `${f.label}: ${f.count.toLocaleString()} (${f.percent.toFixed(1)}%)`;

                    if (f.percent >= 99.99) {
                      return (
                        <circle
                          key={f.category}
                          cx={cx}
                          cy={cy}
                          r={r}
                          fill={color}
                          stroke="#252526"
                          strokeWidth="1.5"
                          opacity={isDimmed ? 0.4 : 1}
                          className="transition-opacity cursor-pointer"
                          onMouseEnter={() => setHoveredCategory(f.category)}
                          onMouseLeave={() => setHoveredCategory(null)}
                        >
                          <title>{tip}</title>
                        </circle>
                      );
                    }

                    const sweep = (f.percent / 100) * Math.PI * 2;
                    const startAngle = angle;
                    const endAngle = angle + sweep;
                    angle = endAngle;

                    const x1 = cx + r * Math.cos(startAngle);
                    const y1 = cy + r * Math.sin(startAngle);
                    const x2 = cx + r * Math.cos(endAngle);
                    const y2 = cy + r * Math.sin(endAngle);
                    const largeArc = sweep > Math.PI ? 1 : 0;
                    const d = `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2} Z`;

                    return (
                      <path
                        key={f.category}
                        d={d}
                        fill={color}
                        stroke="#252526"
                        strokeWidth="1.5"
                        opacity={isDimmed ? 0.4 : 1}
                        className="transition-opacity cursor-pointer"
                        onMouseEnter={() => setHoveredCategory(f.category)}
                        onMouseLeave={() => setHoveredCategory(null)}
                      >
                        <title>{tip}</title>
                      </path>
                    );
                  });
                })()}
                <circle cx={90} cy={90} r={48} fill="#252526" pointerEvents="none" />
                {(() => {
                  const hovered =
                    hoveredCategory !== null
                      ? report.family_breakdown.find((f) => f.category === hoveredCategory)
                      : undefined;
                  if (hovered) {
                    const color = DARK_PALETTE.familyColors[hovered.category].stroke;
                    return (
                      <g pointerEvents="none" textAnchor="middle">
                        <text
                          x={90}
                          y={88}
                          fill={color}
                          fontSize={18}
                          fontWeight={700}
                          fontFamily="monospace"
                        >
                          {`${hovered.percent.toFixed(1)}%`}
                        </text>
                        <text
                          x={90}
                          y={104}
                          fill="#a6a6a6"
                          fontSize={10}
                          fontFamily="monospace"
                        >
                          {`${hovered.count.toLocaleString()} cells`}
                        </text>
                      </g>
                    );
                  }
                  return (
                    <g pointerEvents="none" textAnchor="middle">
                      <text
                        x={90}
                        y={88}
                        fill="#ffffff"
                        fontSize={18}
                        fontWeight={700}
                        fontFamily="monospace"
                      >
                        {report.elaborated_leaf_cells.toLocaleString()}
                      </text>
                      <text x={90} y={104} fill="#858585" fontSize={10}>
                        leaf cells
                      </text>
                    </g>
                  );
                })()}
              </svg>

              <div className="flex-1 w-full grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5">
                {report.family_breakdown.map((f) => {
                  const color = DARK_PALETTE.familyColors[f.category].stroke;
                  const isHovered = hoveredCategory === f.category;
                  const isDimmed = hoveredCategory !== null && !isHovered;
                  return (
                    <div
                      key={f.category}
                      onMouseEnter={() => setHoveredCategory(f.category)}
                      onMouseLeave={() => setHoveredCategory(null)}
                      className={`flex items-center justify-between gap-3 px-2 py-1 rounded-[3px] text-[0.72rem] transition-colors cursor-default ${
                        isHovered ? 'bg-[#2a2d2e]' : ''
                      } ${isDimmed ? 'opacity-50' : ''}`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-[2px] shrink-0"
                          style={{ backgroundColor: color }}
                        />
                        <span className="text-[#cccccc] truncate">{f.label}</span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 font-mono">
                        <span className="text-[#d4d4d4] font-medium">
                          {f.count.toLocaleString()}
                        </span>
                        <span className="text-[#858585] w-12 text-right">
                          {f.percent.toFixed(1)}%
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* Cell Type Utilization Table */}
        <section className="bg-[#252526] border border-[#333333] rounded-[4px] overflow-hidden">
          <div className="px-3.5 py-2.5 border-b border-[#333333] flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#cccccc]">
              Cell Type Utilization ({report.cell_utilization.length})
            </h2>
            <div className="relative">
              <Search className="w-3 h-3 text-[#858585] absolute left-2 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={utilFilter}
                onChange={(e) => setUtilFilter(e.target.value)}
                placeholder="Filter cell types…"
                className="pl-6 pr-2 py-0.5 text-[0.7rem] bg-[#3c3c3c] border border-[#3e3e42] rounded-[3px] text-[#cccccc] placeholder-[#858585] focus:outline-none focus:border-[#007fd4] w-48"
              />
            </div>
          </div>

          <div className="max-h-72 overflow-y-auto">
            <table className="w-full text-[0.7rem]">
              <thead className="bg-[#1e1e1e] text-[#858585] sticky top-0 select-none">
                <tr>
                  <th
                    onClick={() => toggleSort('display_type')}
                    className="text-left px-3 py-1.5 font-medium cursor-pointer hover:text-[#d4d4d4]"
                  >
                    Short Type{renderSortIcon('display_type')}
                  </th>
                  <th
                    onClick={() => toggleSort('cell_type')}
                    className="text-left px-3 py-1.5 font-medium cursor-pointer hover:text-[#d4d4d4]"
                  >
                    Full Cell Type{renderSortIcon('cell_type')}
                  </th>
                  <th
                    onClick={() => toggleSort('category')}
                    className="text-left px-3 py-1.5 font-medium cursor-pointer hover:text-[#d4d4d4]"
                  >
                    Family{renderSortIcon('category')}
                  </th>
                  <th
                    onClick={() => toggleSort('count')}
                    className="text-right px-3 py-1.5 font-medium cursor-pointer hover:text-[#d4d4d4]"
                  >
                    Count{renderSortIcon('count')}
                  </th>
                  <th
                    onClick={() => toggleSort('percent')}
                    className="text-right px-3 py-1.5 font-medium cursor-pointer hover:text-[#d4d4d4] w-36"
                  >
                    Share{renderSortIcon('percent')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredUtil.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-3 py-3 text-center text-[#858585]">
                      No matching cell types.
                    </td>
                  </tr>
                ) : (
                  filteredUtil.map((row) => {
                    const color = DARK_PALETTE.familyColors[row.category].stroke;
                    return (
                      <tr
                        key={`${row.cell_type}-${row.category}`}
                        className="border-t border-[#2d2d30] hover:bg-[#2a2d2e]"
                      >
                        <td className="px-3 py-1 font-mono text-[#d4d4d4] font-medium">
                          {row.display_type}
                        </td>
                        <td className="px-3 py-1 font-mono text-[#9cdcfe] truncate max-w-[18rem]">
                          {row.cell_type}
                        </td>
                        <td className="px-3 py-1">
                          <span
                            className="inline-flex items-center gap-1 text-[0.65rem] font-mono"
                            style={{ color }}
                          >
                            <span
                              className="w-2 h-2 rounded-[2px]"
                              style={{ backgroundColor: color }}
                            />
                            {FAMILY_LABELS[row.category]}
                          </span>
                        </td>
                        <td className="px-3 py-1 text-right font-mono text-[#d4d4d4]">
                          {row.count.toLocaleString()}
                        </td>
                        <td className="px-3 py-1">
                          <div className="flex items-center justify-end gap-2">
                            <div className="w-16 h-1.5 bg-[#1e1e1e] rounded-full overflow-hidden">
                              <div
                                className="h-full rounded-full"
                                style={{
                                  width: `${Math.max((row.percent / maxPct) * 100, 3)}%`,
                                  backgroundColor: color,
                                }}
                              />
                            </div>
                            <span className="font-mono text-[#858585] w-10 text-right">
                              {row.percent.toFixed(1)}%
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Top Module I/O Ports */}
        <section className="bg-[#252526] border border-[#333333] rounded-[4px] overflow-hidden">
          <div className="px-3.5 py-2 border-b border-[#333333] flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#cccccc]">
              Top Module I/O Ports ({report.top_io.ports.length})
            </h2>
            <span className="text-[0.65rem] font-mono text-[#858585]">
              {report.top_io.input_ports} in · {report.top_io.output_ports} out ·{' '}
              {report.top_io.inout_ports} io
            </span>
          </div>
          <div className="max-h-64 overflow-y-auto">
            <table className="w-full text-[0.7rem] font-mono">
              <thead className="bg-[#1e1e1e] text-[#858585] sticky top-0">
                <tr>
                  <th className="text-left px-3 py-1 font-normal">Port</th>
                  <th className="text-left px-2 py-1 font-normal">Dir</th>
                  <th className="text-right px-2 py-1 font-normal">Bits</th>
                  <th className="text-right px-3 py-1 font-normal">Fanout</th>
                </tr>
              </thead>
              <tbody>
                {report.top_io.ports.map((p) => {
                  const dirColor =
                    p.direction === 'input'
                      ? 'text-[#4ec9b0]'
                      : p.direction === 'output'
                        ? 'text-[#ce9178]'
                        : 'text-[#dcdcaa]';
                  return (
                    <tr
                      key={p.id}
                      onClick={() => focusTopPort(p.id)}
                      className="border-t border-[#2d2d30] hover:bg-[#094771]/40 cursor-pointer"
                      title="Focus port in top module schematic"
                    >
                      <td className="px-3 py-1 text-[#9cdcfe] truncate max-w-[20rem]">
                        {p.name}
                        {p.width > 1 && (
                          <span className="text-[#858585] ml-1">{formatBitRange(p.width)}</span>
                        )}
                        {p.is_global && (
                          <span className="ml-1.5 px-1 rounded-[2px] bg-[#2d2d30] text-[0.6rem] text-[#858585]">
                            GLB
                          </span>
                        )}
                      </td>
                      <td className={`px-2 py-1 uppercase text-[0.65rem] ${dirColor}`}>
                        {p.direction}
                      </td>
                      <td className="px-2 py-1 text-right text-[#cccccc]">{p.width}</td>
                      <td className="px-3 py-1 text-right text-[#d4d4d4]">{p.fanout}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Module Hierarchy Breakdown Table */}
        <section className="bg-[#252526] border border-[#333333] rounded-[4px] overflow-hidden">
          <div className="px-3.5 py-2 border-b border-[#333333] flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#cccccc]">
              Module Hierarchy Breakdown ({report.modules.length})
            </h2>
            <span className="text-[0.65rem] font-mono text-[#858585]">
              {report.total_definition_cells.toLocaleString()} def cells ·{' '}
              {report.total_definition_nets.toLocaleString()} def nets
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[0.7rem]">
              <thead className="bg-[#1e1e1e] text-[#858585]">
                <tr>
                  <th className="text-left px-3 py-1.5 font-medium">Module</th>
                  <th className="text-right px-2 py-1.5 font-medium">Inst</th>
                  <th className="text-right px-2 py-1.5 font-medium">Local</th>
                  <th className="text-right px-2 py-1.5 font-medium">Elaborated</th>
                  <th className="text-right px-2 py-1.5 font-medium">Ports</th>
                  <th className="text-right px-2 py-1.5 font-medium">Submods</th>
                  <th className="text-right px-2 py-1.5 font-medium">Nets</th>
                  <th className="text-left px-2 py-1.5 font-medium">Source</th>
                  <th className="text-right px-3 py-1.5 font-medium">View</th>
                </tr>
              </thead>
              <tbody className="font-mono">
                {report.modules.map((m) => (
                  <tr
                    key={m.id}
                    className="border-t border-[#2d2d30] hover:bg-[#2a2d2e]"
                  >
                    <td className="px-3 py-1.5 text-[#4ec9b0]">
                      <span className="inline-flex items-center gap-1.5">
                        {m.name}
                        {m.is_top && (
                          <span className="px-1 py-0 rounded-[2px] bg-[#1f3b36] border border-[#4ec9b0]/40 text-[0.58rem] text-[#4ec9b0]">
                            TOP
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="px-2 py-1.5 text-right text-[#d4d4d4]">{m.instance_count}</td>
                    <td className="px-2 py-1.5 text-right text-[#858585]">
                      {m.local_leaf_cells.toLocaleString()}
                    </td>
                    <td className="px-2 py-1.5 text-right text-[#d4d4d4] font-medium">
                      {m.elaborated_leaf_cells.toLocaleString()}
                    </td>
                    <td className="px-2 py-1.5 text-right text-[#858585]">{m.port_count}</td>
                    <td className="px-2 py-1.5 text-right text-[#858585]">{m.submodule_count}</td>
                    <td className="px-2 py-1.5 text-right text-[#858585]">
                      {m.net_count.toLocaleString()}
                    </td>
                    <td className="px-2 py-1.5 max-w-[14rem] truncate">
                      {m.src ? (
                        <button
                          onClick={() => inspectSrc(m.src!)}
                          className="text-[#9cdcfe] hover:underline cursor-pointer"
                          title={m.src}
                        >
                          {m.src.split('|')[0]}
                        </button>
                      ) : (
                        <span className="text-[#555]">—</span>
                      )}
                    </td>
                    <td className="px-3 py-1.5 text-right">
                      <button
                        onClick={() => openModuleInNewTab(m.id, m.name)}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[2px] bg-[#2d2d30] hover:bg-[#094771] text-[#cccccc] hover:text-white text-[0.65rem] cursor-pointer"
                        title={`Open ${m.name} in a new schematic tab`}
                      >
                        <ExternalLink className="w-2.5 h-2.5" />
                        Open Tab
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Structural Lint Diagnostics */}
        <section className="space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[#cccccc]">
            Structural Lint Diagnostics (top module)
          </h2>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            <DiagnosticCard
              title="Undriven Nets"
              description="Nets with loads but no driver"
              total={report.diagnostics.undriven_total}
              items={report.diagnostics.undriven_nets}
              onTraceNet={openNetInCone}
            />
            <DiagnosticCard
              title="Floating Nets"
              description="Driven nets with zero loads"
              total={report.diagnostics.floating_total}
              items={report.diagnostics.floating_nets}
              onTraceNet={openNetInCone}
            />
            <DiagnosticCard
              title="Multi-Driver Nets"
              description="Nets driven by >1 non-inout source"
              total={report.diagnostics.multi_driver_total}
              items={report.diagnostics.multi_driver_nets}
              onTraceNet={openNetInCone}
            />
          </div>
        </section>
      </div>
    </div>
  );
};
