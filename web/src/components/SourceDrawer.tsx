import React from 'react';
import { Code2, FolderOpen, Keyboard, X } from 'lucide-react';
import { useNetlistStore } from '../state/useNetlistStore';

const SHORTCUT_GROUPS: { key: string; desc: string }[] = [
  { key: 'E / Shift+E', desc: 'Push into selected module / Push out to parent module' },
  { key: 'T', desc: 'Open selected module in a new tab' },
  { key: 'Ctrl+W / Ctrl+Tab', desc: 'Close active tab / Cycle open tabs' },
  { key: 'G', desc: 'Isolate 1-hop cone around selected cell or net' },
  { key: '[ / ]', desc: 'Expand Fan-In / Fan-Out (1 hop, repeats step outward)' },
  { key: 'Shift+[ / Shift+]', desc: 'Expand Fan-In / Fan-Out to Flip-Flop boundary' },
  { key: 'F / Z', desc: 'Fit schematic to view / Zoom to selection' },
  { key: 'Ctrl+K / Ctrl+P', desc: 'Global fuzzy & regex search palette' },
  { key: 'Ctrl+O', desc: 'Open Yosys JSON netlist' },
  { key: 'Ctrl+B / Ctrl+Alt+B / Ctrl+J', desc: 'Toggle Explorer / Properties / Source Panel' },
  { key: 'Shift+Drag / H / Esc', desc: 'Marquee select / Hide selected / Clear selection' },
];

export const SourceDrawer: React.FC = () => {
  const bottomPanelOpen = useNetlistStore((s) => s.bottomPanelOpen);
  const bottomPanelTab = useNetlistStore((s) => s.bottomPanelTab);
  const snippet = useNetlistStore((s) => s.sourceSnippet);
  const sourceError = useNetlistStore((s) => s.sourceError);
  const srcRoot = useNetlistStore((s) => s.srcRoot);
  const chooseSourceFolder = useNetlistStore((s) => s.chooseSourceFolder);
  const clearSourceFolder = useNetlistStore((s) => s.clearSourceFolder);
  const setBottomPanelTab = useNetlistStore((s) => s.setBottomPanelTab);
  const closeSourceDrawer = useNetlistStore((s) => s.closeSourceDrawer);

  if (!bottomPanelOpen) return null;

  return (
    <div className="h-full border-l border-[#3e3e42] bg-[#1e1e1e] flex flex-col">
      {/* Right-Side Panel Tab Header */}
      <div className="h-9 px-3 bg-[#252526] border-b border-[#2b2b2b] flex items-center gap-4 text-[0.68rem] uppercase tracking-wider select-none shrink-0">
        <button
          onClick={() => setBottomPanelTab('source')}
          className={`h-full inline-flex items-center gap-1.5 border-b-[2px] cursor-pointer ${
            bottomPanelTab === 'source'
              ? 'border-[#007acc] text-white'
              : 'border-transparent text-[#858585] hover:text-[#cccccc]'
          }`}
        >
          <Code2 className="w-3.5 h-3.5" />
          Source
        </button>

        <button
          onClick={() => setBottomPanelTab('shortcuts')}
          className={`h-full inline-flex items-center gap-1.5 border-b-[2px] cursor-pointer ${
            bottomPanelTab === 'shortcuts'
              ? 'border-[#007acc] text-white'
              : 'border-transparent text-[#858585] hover:text-[#cccccc]'
          }`}
        >
          <Keyboard className="w-3.5 h-3.5" />
          Shortcuts
        </button>

        <button
          onClick={() => chooseSourceFolder()}
          className={`ml-auto p-0.5 cursor-pointer ${
            srcRoot ? 'text-[#4ec9b0] hover:text-white' : 'text-[#858585] hover:text-white'
          }`}
          title={
            srcRoot
              ? `Source Folder (recursive): ${srcRoot}`
              : 'Set Source Folder (recursive search)'
          }
        >
          <FolderOpen className="w-3.5 h-3.5" />
        </button>

        <button
          onClick={closeSourceDrawer}
          className="p-0.5 text-[#858585] hover:text-white cursor-pointer"
          title="Close Source Panel (Ctrl+J)"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Active recursive source folder bar */}
      {bottomPanelTab === 'source' && srcRoot && (
        <div
          className="px-3 py-1 bg-[#252526] border-b border-[#2b2b2b] flex items-center gap-1.5 text-[0.63rem] font-mono text-[#858585] shrink-0"
          title={srcRoot}
        >
          <FolderOpen className="w-3 h-3 text-[#4ec9b0] shrink-0" />
          <span className="truncate flex-1">{srcRoot}</span>
          <button
            onClick={() => clearSourceFolder()}
            className="p-0.5 text-[#858585] hover:text-white cursor-pointer shrink-0"
            title="Clear Source Folder"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}

      {/* Compact file/line sub-header */}
      {bottomPanelTab === 'source' && snippet && (
        <div
          className="px-3 py-1 bg-[#252526] border-b border-[#2b2b2b] text-[0.65rem] font-mono text-[#858585] truncate shrink-0"
          title={snippet.resolved_path}
        >
          {snippet.file}:{snippet.start_line}
          {snippet.end_line !== snippet.start_line ? `-${snippet.end_line}` : ''} —{' '}
          {snippet.resolved_path}
        </div>
      )}

      {/* Panel Body */}
      {bottomPanelTab === 'source' ? (
        sourceError ? (
          <div className="p-3 space-y-2">
            <div className="text-xs text-[#f48771] font-mono">{sourceError}</div>
            <button
              onClick={() => chooseSourceFolder()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] bg-[#0e639c] hover:bg-[#1177bb] text-white text-xs cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              Set Source Folder…
            </button>
          </div>
        ) : snippet ? (
          <div className="flex-1 overflow-auto font-mono text-[0.72rem] leading-5 py-1">
            {snippet.lines.map((line) => (
              <div
                key={line.number}
                className={`flex px-3 ${
                  line.highlighted ? 'bg-[#094771]/55 border-l-2 border-[#007acc]' : ''
                }`}
              >
                <span className="w-10 text-right pr-3 select-none text-[#858585] shrink-0">
                  {line.number}
                </span>
                <pre className="m-0 whitespace-pre text-[#d4d4d4]">{line.text}</pre>
              </div>
            ))}
          </div>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 p-4 text-center text-xs text-[#858585]">
            <div>
              Click any <span className="font-mono text-[#4fc1ff] mx-1">Source</span> link in the
              Properties pane or double-click a leaf cell to cross-probe Verilog/SV source lines.
            </div>
            <button
              onClick={() => chooseSourceFolder()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] bg-[#2d2d30] hover:bg-[#3e3e42] border border-[#3e3e42] text-[#cccccc] text-xs cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5 text-[#4ec9b0]" />
              Set Source Folder…
            </button>
          </div>
        )
      ) : (
        <div className="flex-1 overflow-auto p-3 space-y-1.5 text-xs">
          {SHORTCUT_GROUPS.map((s) => (
            <div key={s.key} className="flex items-center justify-between gap-3 py-0.5">
              <span className="text-[#cccccc]">{s.desc}</span>
              <kbd className="px-1.5 py-0.5 rounded-[2px] bg-[#2d2d2d] border border-[#3e3e42] font-mono text-[0.68rem] text-[#9cdcfe] shrink-0">
                {s.key}
              </kbd>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
