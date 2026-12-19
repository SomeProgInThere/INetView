import React from 'react';
import { Eye, EyeOff, GitFork, Layers, Tag } from 'lucide-react';
import { useNetlistStore } from '../state/useNetlistStore';

export const StatusBar: React.FC = () => {
  const design = useNetlistStore((s) => s.design);
  const viewMode = useNetlistStore((s) => s.viewMode);
  const laidOutGraph = useNetlistStore((s) => s.laidOutGraph);
  const viewportStats = useNetlistStore((s) => s.viewportStats);
  const showGlobalNets = useNetlistStore((s) => s.showGlobalNets);
  const showNetLabels = useNetlistStore((s) => s.showNetLabels);
  const toggleGlobalNets = useNetlistStore((s) => s.toggleGlobalNets);
  const toggleNetLabels = useNetlistStore((s) => s.toggleNetLabels);

  return (
    <footer className="h-6 px-2.5 bg-[#181818] border-t border-[#2b2b2b] text-[#cccccc] flex items-center gap-3 text-[0.68rem] shrink-0 select-none">
      {/* Left side: design & mode */}
      <div className="flex items-center gap-2.5 min-w-0">
        <span className="inline-flex items-center gap-1 font-medium text-[#d4d4d4] truncate">
          {viewMode === 'cone' ? (
            <GitFork className="w-3 h-3 text-[#ce9178] shrink-0" />
          ) : (
            <Layers className="w-3 h-3 text-[#4ec9b0] shrink-0" />
          )}
          {design ? design.file_name ?? 'design.json' : 'No Netlist Open'}
        </span>

        {design && (
          <>
            <span className="text-[#858585] font-mono">
              {design.module_count} modules · {design.total_cells.toLocaleString()} cells
            </span>
            <span className="text-[#858585] font-mono hidden sm:inline">
              Parse {design.parse_time_ms.toFixed(1)}ms
            </span>
          </>
        )}
      </div>

      {/* Right side: zoom & quick toggles */}
      <div className="ml-auto flex items-center gap-2.5 font-mono text-[#a6a6a6]">
        {laidOutGraph && (
          <span className="text-[#d4d4d4]">{Math.round(viewportStats.zoom * 100)}%</span>
        )}

        {design && (
          <>
            <button
              onClick={() => toggleGlobalNets()}
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[2px] hover:bg-[#2a2d2e] cursor-pointer ${
                showGlobalNets ? 'text-[#4fc1ff]' : 'text-[#858585] hover:text-[#cccccc]'
              }`}
              title="Toggle routing of global nets"
            >
              {showGlobalNets ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
              <span>{showGlobalNets ? 'Globals: On' : 'Globals: Stub'}</span>
            </button>

            <button
              onClick={toggleNetLabels}
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[2px] hover:bg-[#2a2d2e] cursor-pointer ${
                showNetLabels ? 'text-[#4fc1ff]' : 'text-[#858585] hover:text-[#cccccc]'
              }`}
              title="Toggle wire net labels"
            >
              <Tag className="w-3 h-3" />
              <span>{showNetLabels ? 'Labels: On' : 'Labels: Off'}</span>
            </button>
          </>
        )}
      </div>
    </footer>
  );
};
