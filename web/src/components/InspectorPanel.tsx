import React, { useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Code2,
  Cpu,
  ExternalLink,
  Layers,
  Workflow,
} from 'lucide-react';
import { formatBitRange } from '../renderer/symbols';
import { useNetlistStore } from '../state/useNetlistStore';

const Section: React.FC<{
  title: string;
  count?: number;
  defaultOpen?: boolean;
  children: React.ReactNode;
}> = ({ title, count, defaultOpen = true, children }) => {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-b border-[#2b2b2b]">
      <button
        onClick={() => setOpen((o) => !o)}
        className="w-full px-2.5 py-1.5 flex items-center gap-1 text-[0.68rem] font-semibold uppercase tracking-wider text-[#bbbbbb] hover:bg-[#2a2d2e] cursor-pointer"
      >
        {open ? (
          <ChevronDown className="w-3.5 h-3.5 shrink-0" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 shrink-0" />
        )}
        <span>{title}</span>
        {count !== undefined && (
          <span className="ml-auto text-[0.65rem] font-mono text-[#858585]">{count}</span>
        )}
      </button>
      {open && <div className="px-3 pb-2.5 pt-1">{children}</div>}
    </div>
  );
};

export const InspectorPanel: React.FC = () => {
  const design = useNetlistStore((s) => s.design);
  const activeModuleId = useNetlistStore((s) => s.activeModuleId);
  const laidOutGraph = useNetlistStore((s) => s.laidOutGraph);
  const inspectedCell = useNetlistStore((s) => s.inspectedCell);
  const inspectedNet = useNetlistStore((s) => s.inspectedNet);
  const secondarySidebarOpen = useNetlistStore((s) => s.secondarySidebarOpen);
  const toggleSecondarySidebar = useNetlistStore((s) => s.toggleSecondarySidebar);
  const selectNet = useNetlistStore((s) => s.selectNet);
  const focusCellId = useNetlistStore((s) => s.focusCellId);
  const openModule = useNetlistStore((s) => s.openModule);
  const openModuleInNewTab = useNetlistStore((s) => s.openModuleInNewTab);
  const openCellInCone = useNetlistStore((s) => s.openCellInCone);
  const inspectSrc = useNetlistStore((s) => s.inspectSrc);

  const activeMod = design?.modules.find((m) => m.id === activeModuleId) ?? null;
  const selectionLabel = inspectedCell
    ? laidOutGraph?.nodes.find(
        (n) => n.moduleId === inspectedCell.module_id && n.cellId === inspectedCell.cell_id,
      )?.label ?? inspectedCell.name
    : inspectedNet?.name ?? null;

  return (
    <div className={`${secondarySidebarOpen ? 'h-full' : ''} flex flex-col bg-[#252526]`}>
      <button
        onClick={toggleSecondarySidebar}
        className="w-full h-8 px-2.5 bg-[#252526] border-t border-b border-[#2b2b2b] hover:bg-[#2a2d2e] flex items-center gap-1 text-[0.68rem] font-semibold tracking-wider text-[#bbbbbb] cursor-pointer shrink-0"
        title="Toggle Properties Pane (Ctrl+Alt+B)"
      >
        {secondarySidebarOpen ? (
          <ChevronDown className="w-3.5 h-3.5 shrink-0" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 shrink-0" />
        )}
        <span>PROPERTIES</span>
        {selectionLabel && (
          <span className="ml-auto text-[0.62rem] font-mono font-normal tracking-normal text-[#858585] truncate max-w-[9rem]">
            {selectionLabel}
          </span>
        )}
      </button>

      {secondarySidebarOpen && (
      <div className="flex-1 overflow-y-auto text-xs">
        {!design && (
          <div className="text-[#858585] text-center py-8 px-4">
            Select a cell, net, or port to inspect its properties and connections.
          </div>
        )}

        {/* Selected Cell Details (preserves FULL raw instance name & cell_type) */}
        {inspectedCell && (
          <div>
            <Section title="Cell Properties">
              <div className="flex items-center gap-1.5 text-[#4ec9b0] font-semibold mb-2">
                <Cpu className="w-3.5 h-3.5 shrink-0" />
                <span className="font-mono break-all text-xs">{inspectedCell.name}</span>
              </div>

              <div className="grid grid-cols-[4.5rem_1fr] gap-y-1 text-[0.72rem] bg-[#1e1e1e] p-2 rounded-[3px] border border-[#3e3e42]">
                <span className="text-[#858585]">Type</span>
                <span className="font-mono text-[#dcdcaa] break-all">
                  {inspectedCell.cell_type}
                </span>
                <span className="text-[#858585]">Symbol</span>
                <span className="font-mono text-[#cccccc]">
                  {inspectedCell.symbol} ({inspectedCell.category})
                </span>
                <span className="text-[#858585]">Module</span>
                <span className="font-mono text-[#9cdcfe]">{inspectedCell.module_name}</span>
                {inspectedCell.src && (
                  <>
                    <span className="text-[#858585]">Source</span>
                    <button
                      onClick={() => inspectSrc(inspectedCell.src!)}
                      title={inspectedCell.src}
                      className="text-left font-mono text-[#4fc1ff] hover:underline flex items-center gap-1 truncate cursor-pointer"
                    >
                      <Code2 className="w-3 h-3 shrink-0" />
                      <span className="truncate">{inspectedCell.src}</span>
                    </button>
                  </>
                )}
              </div>

              <div className="flex flex-wrap gap-1.5 mt-2">
                {inspectedCell.submodule_id !== null && (
                  <>
                    <button
                      onClick={() => openModule(inspectedCell.submodule_id!, inspectedCell.name)}
                      className="flex-1 py-1 px-2 rounded-[2px] bg-[#0e639c] hover:bg-[#1177bb] text-white text-[0.7rem] cursor-pointer"
                      title="Push into module (E)"
                    >
                      Push In (E)
                    </button>
                    <button
                      onClick={() =>
                        openModuleInNewTab(inspectedCell.submodule_id!, inspectedCell.name)
                      }
                      className="inline-flex items-center justify-center gap-1 py-1 px-2 rounded-[2px] bg-[#3c3c3c] hover:bg-[#4a4a4a] text-[#cccccc] text-[0.7rem] cursor-pointer"
                      title="Open module in new tab (T)"
                    >
                      <ExternalLink className="w-3 h-3" />
                      Tab (T)
                    </button>
                  </>
                )}
                <button
                  onClick={() => openCellInCone(inspectedCell.module_id, inspectedCell.cell_id, 1)}
                  className="flex-1 py-1 px-2 rounded-[2px] bg-[#3c3c3c] hover:bg-[#4a4a4a] text-[#cccccc] text-[0.7rem] cursor-pointer"
                  title="Isolate 1-hop cone around this cell (G)"
                >
                  Isolate Cone (G)
                </button>
              </div>
            </Section>

            <Section title="Pins" count={inspectedCell.pins.length}>
              <div className="border border-[#3e3e42] rounded-[3px] bg-[#1e1e1e] overflow-hidden divide-y divide-[#2b2b2b]">
                {inspectedCell.pins.map((pin) => (
                  <div
                    key={pin.pin_name}
                    onClick={() => {
                      if (pin.net_id !== null) {
                        selectNet(
                          `m${inspectedCell.module_id}:n${pin.net_id}`,
                          inspectedCell.module_id,
                          pin.net_id,
                        );
                      }
                    }}
                    className={`px-2 py-1 flex items-center gap-1.5 text-[0.72rem] ${
                      pin.net_id !== null ? 'hover:bg-[#2a2d2e] cursor-pointer' : ''
                    }`}
                  >
                    <span
                      className={`text-[0.6rem] font-mono uppercase px-1 rounded-[2px] ${
                        pin.direction === 'input'
                          ? 'bg-[#4ec9b0]/15 text-[#4ec9b0]'
                          : pin.direction === 'output'
                            ? 'bg-[#ce9178]/15 text-[#ce9178]'
                            : 'bg-[#c586c0]/15 text-[#c586c0]'
                      }`}
                    >
                      {pin.direction === 'input' ? 'IN' : pin.direction === 'output' ? 'OUT' : 'IO'}
                    </span>
                    <span className="font-mono text-[#d4d4d4] shrink-0">
                      {pin.pin_name}
                      {formatBitRange(pin.width)}
                    </span>
                    <span className="ml-auto font-mono truncate text-right text-[#9cdcfe]">
                      {pin.constant_value
                        ? `const ${pin.constant_value}`
                        : pin.net_name
                          ? `${pin.net_name}${pin.bit_range ?? ''}`
                          : 'unconnected'}
                    </span>
                  </div>
                ))}
              </div>
            </Section>

            {inspectedCell.params.length > 0 && (
              <Section title="Parameters" count={inspectedCell.params.length}>
                <div className="border border-[#3e3e42] rounded-[3px] bg-[#1e1e1e] divide-y divide-[#2b2b2b] text-[0.72rem]">
                  {inspectedCell.params.map((p) => (
                    <div key={p.key} className="px-2 py-1 flex justify-between gap-2">
                      <span className="font-mono text-[#858585]">{p.key}</span>
                      <span className="font-mono text-[#b5cea8] text-right break-all">
                        {p.display}
                      </span>
                    </div>
                  ))}
                </div>
              </Section>
            )}

            {inspectedCell.attrs.length > 0 && (
              <Section title="Attributes" count={inspectedCell.attrs.length} defaultOpen={false}>
                <div className="border border-[#3e3e42] rounded-[3px] bg-[#1e1e1e] divide-y divide-[#2b2b2b] text-[0.72rem]">
                  {inspectedCell.attrs.map((a) => (
                    <div key={a.key} className="px-2 py-1 flex justify-between gap-2">
                      <span className="font-mono text-[#858585]">{a.key}</span>
                      <span className="font-mono text-[#ce9178] text-right break-all">
                        {a.display}
                      </span>
                    </div>
                  ))}
                </div>
              </Section>
            )}
          </div>
        )}

        {/* Selected Net Details */}
        {!inspectedCell && inspectedNet && (
          <div>
            <Section title="Net Properties">
              <div className="flex items-center gap-1.5 text-[#ffcc00] font-semibold mb-2">
                <Workflow className="w-3.5 h-3.5 shrink-0" />
                <span className="font-mono break-all text-xs">{inspectedNet.name}</span>
              </div>
              <div className="grid grid-cols-[4.5rem_1fr] gap-y-1 text-[0.72rem] bg-[#1e1e1e] p-2 rounded-[3px] border border-[#3e3e42]">
                <span className="text-[#858585]">Width</span>
                <span className="font-mono text-[#b5cea8]">
                  {inspectedNet.width > 1
                    ? `${formatBitRange(inspectedNet.width)} (${inspectedNet.width}b)`
                    : '1 bit'}
                  {inspectedNet.signed ? ' signed' : ''}
                </span>
                <span className="text-[#858585]">Fanout</span>
                <span className="font-mono text-[#d4d4d4]">
                  {inspectedNet.fanout}
                  {inspectedNet.is_global ? ' (global stub)' : ''}
                </span>
                <span className="text-[#858585]">Module</span>
                <span className="font-mono text-[#9cdcfe]">{inspectedNet.module_name}</span>
                {inspectedNet.src && (
                  <>
                    <span className="text-[#858585]">Source</span>
                    <button
                      onClick={() => inspectSrc(inspectedNet.src!)}
                      title={inspectedNet.src}
                      className="text-left font-mono text-[#4fc1ff] hover:underline flex items-center gap-1 truncate cursor-pointer"
                    >
                      <Code2 className="w-3 h-3 shrink-0" />
                      <span className="truncate">{inspectedNet.src}</span>
                    </button>
                  </>
                )}
              </div>
            </Section>

            <Section title="Drivers" count={inspectedNet.drivers.length}>
              <div className="border border-[#3e3e42] rounded-[3px] bg-[#1e1e1e] divide-y divide-[#2b2b2b]">
                {inspectedNet.drivers.map((ep, idx) => (
                  <div
                    key={idx}
                    onClick={() => {
                      if (ep.cell_id !== null) {
                        focusCellId(inspectedNet.module_id, ep.cell_id);
                      }
                    }}
                    className="px-2 py-1.5 hover:bg-[#2a2d2e] cursor-pointer text-[0.72rem]"
                  >
                    <div className="font-mono text-[#d4d4d4] flex items-center gap-1">
                      <ArrowUpRight className="w-3 h-3 text-[#4ec9b0] shrink-0" />
                      <span className="truncate">
                        {ep.name}.{ep.pin_name}
                      </span>
                      <span className="ml-auto text-[0.65rem] text-[#858585]">
                        {ep.bit_count > 1 ? formatBitRange(ep.bit_count) : '1b'}
                      </span>
                    </div>
                    {ep.cell_type && (
                      <div className="text-[0.65rem] font-mono text-[#858585] pl-4 truncate">
                        {ep.cell_type}
                      </div>
                    )}
                  </div>
                ))}
                {inspectedNet.drivers.length === 0 && (
                  <div className="px-2 py-1.5 text-[0.72rem] text-[#858585]">No drivers found</div>
                )}
              </div>
            </Section>

            <Section title="Loads" count={inspectedNet.loads.length}>
              <div className="border border-[#3e3e42] rounded-[3px] bg-[#1e1e1e] divide-y divide-[#2b2b2b] max-h-72 overflow-y-auto">
                {inspectedNet.loads.map((ep, idx) => (
                  <div
                    key={idx}
                    onClick={() => {
                      if (ep.cell_id !== null) {
                        focusCellId(inspectedNet.module_id, ep.cell_id);
                      }
                    }}
                    className="px-2 py-1.5 hover:bg-[#2a2d2e] cursor-pointer text-[0.72rem]"
                  >
                    <div className="font-mono text-[#d4d4d4] flex items-center gap-1">
                      <ArrowDownLeft className="w-3 h-3 text-[#9cdcfe] shrink-0" />
                      <span className="truncate">
                        {ep.name}.{ep.pin_name}
                      </span>
                      <span className="ml-auto text-[0.65rem] text-[#858585]">
                        {ep.bit_count > 1 ? formatBitRange(ep.bit_count) : '1b'}
                      </span>
                    </div>
                    {ep.cell_type && (
                      <div className="text-[0.65rem] font-mono text-[#858585] pl-4 truncate">
                        {ep.cell_type}
                      </div>
                    )}
                  </div>
                ))}
                {inspectedNet.loads.length === 0 && (
                  <div className="px-2 py-1.5 text-[0.72rem] text-[#858585]">No loads found</div>
                )}
              </div>
            </Section>
          </div>
        )}

        {/* Active Module Summary */}
        {!inspectedCell && !inspectedNet && activeMod && (
          <div>
            <Section title="Module Summary">
              <div className="flex items-center gap-1.5 text-[#4ec9b0] font-semibold mb-2">
                <Layers className="w-3.5 h-3.5 shrink-0" />
                <span className="font-mono">{activeMod.name}</span>
              </div>
              <div className="grid grid-cols-[5.5rem_1fr] gap-y-1 text-[0.72rem] bg-[#1e1e1e] p-2 rounded-[3px] border border-[#3e3e42]">
                <span className="text-[#858585]">Ports</span>
                <span className="font-mono text-[#b5cea8]">
                  {activeMod.port_count.toLocaleString()}
                </span>
                <span className="text-[#858585]">Cells</span>
                <span className="font-mono text-[#b5cea8]">
                  {activeMod.cell_count.toLocaleString()}
                </span>
                <span className="text-[#858585]">Submodules</span>
                <span className="font-mono text-[#b5cea8]">
                  {activeMod.submodule_instance_count.toLocaleString()}
                </span>
                <span className="text-[#858585]">Nets</span>
                <span className="font-mono text-[#b5cea8]">
                  {activeMod.net_count.toLocaleString()}
                </span>
                {activeMod.src && (
                  <>
                    <span className="text-[#858585]">Source</span>
                    <button
                      onClick={() => inspectSrc(activeMod.src!)}
                      title={activeMod.src}
                      className="text-left font-mono text-[#4fc1ff] hover:underline flex items-center gap-1 truncate cursor-pointer"
                    >
                      <Code2 className="w-3 h-3 shrink-0" />
                      <span className="truncate">{activeMod.src}</span>
                    </button>
                  </>
                )}
              </div>
            </Section>

            {activeMod.cell_type_counts.length > 0 && (
              <Section title="Top Cell Types" count={activeMod.cell_type_counts.length}>
                <div className="border border-[#3e3e42] rounded-[3px] bg-[#1e1e1e] divide-y divide-[#2b2b2b] text-[0.72rem]">
                  {activeMod.cell_type_counts.map(([ctype, count]) => (
                    <div key={ctype} className="px-2 py-1 flex justify-between gap-2">
                      <span className="font-mono text-[#dcdcaa] truncate" title={ctype}>
                        {ctype}
                      </span>
                      <span className="font-mono text-[#b5cea8] shrink-0">
                        {count.toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              </Section>
            )}
          </div>
        )}
      </div>
      )}
    </div>
  );
};
