import React, { useEffect, useRef, useState } from 'react';
import { Box, Cpu, Radio, Search, Workflow, X } from 'lucide-react';
import { api } from '../api/bridge';
import { useNetlistStore } from '../state/useNetlistStore';
import type { SearchHit, SearchKind } from '../types/netlist';

export const SearchPalette: React.FC = () => {
  const open = useNetlistStore((s) => s.searchOpen);
  const design = useNetlistStore((s) => s.design);
  const setSearchOpen = useNetlistStore((s) => s.setSearchOpen);
  const openModule = useNetlistStore((s) => s.openModule);
  const openModuleInNewTab = useNetlistStore((s) => s.openModuleInNewTab);
  const focusCellId = useNetlistStore((s) => s.focusCellId);
  const openCellInCone = useNetlistStore((s) => s.openCellInCone);
  const openNetInCone = useNetlistStore((s) => s.openNetInCone);

  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<SearchKind>('all');
  const [useRegex, setUseRegex] = useState(false);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [total, setTotal] = useState(0);
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  useEffect(() => {
    if (!open || !design) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      api
        .searchDesign({ query, kind, limit: 60, use_regex: useRegex })
        .then((res) => {
          if (!cancelled) {
            setHits(res.hits);
            setTotal(res.total_matches);
            setActiveIdx(0);
          }
        })
        .catch(() => {});
    }, 60);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, design, query, kind, useRegex]);

  if (!open || !design) return null;

  const activateHit = async (hit: SearchHit, altAction = false) => {
    setSearchOpen(false);
    if (hit.kind === 'module') {
      if (altAction) {
        await openModuleInNewTab(hit.module_id, hit.name);
      } else {
        await openModule(hit.module_id, hit.name, true);
      }
    } else if (hit.kind === 'cell' && hit.cell_id !== null) {
      if (altAction) {
        await openCellInCone(hit.module_id, hit.cell_id, 1);
      } else {
        await focusCellId(hit.module_id, hit.cell_id);
      }
    } else if (hit.kind === 'net' && hit.net_id !== null) {
      await openNetInCone(hit.module_id, hit.net_id);
    } else if (hit.kind === 'port') {
      await openModule(hit.module_id, hit.module_name, true);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-12 bg-black/50"
      onMouseDown={() => setSearchOpen(false)}
    >
      <div
        className="w-full max-w-2xl rounded-[4px] bg-[#252526] border border-[#454545] shadow-2xl overflow-hidden"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 p-2 border-b border-[#3e3e42]">
          <div className="flex-1 flex items-center gap-2 px-2 py-1 bg-[#3c3c3c] border border-[#007fd4] rounded-[2px]">
            <Search className="w-3.5 h-3.5 text-[#9cdcfe] shrink-0" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') setSearchOpen(false);
                else if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setActiveIdx((i) => Math.min(hits.length - 1, i + 1));
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setActiveIdx((i) => Math.max(0, i - 1));
                } else if (e.key === 'Enter' && hits[activeIdx]) {
                  e.preventDefault();
                  activateHit(hits[activeIdx], e.shiftKey);
                }
              }}
              placeholder="Search modules, cells, types, nets, or ports…"
              className="flex-1 bg-transparent text-xs text-[#d4d4d4] placeholder-[#858585] focus:outline-none"
            />
            <button
              onClick={() => setUseRegex((v) => !v)}
              className={`px-1.5 py-0.5 rounded-[2px] font-mono text-[0.65rem] border cursor-pointer ${
                useRegex
                  ? 'bg-[#094771] border-[#007fd4] text-white'
                  : 'border-transparent text-[#858585] hover:text-white'
              }`}
              title="Toggle Regular Expression"
            >
              .*
            </button>
          </div>
          <button
            onClick={() => setSearchOpen(false)}
            className="p-1 text-[#858585] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Kind filter bar */}
        <div className="flex items-center gap-1 px-2.5 py-1.5 bg-[#1e1e1e] border-b border-[#2b2b2b] text-[0.7rem]">
          {(['all', 'cell', 'net', 'module', 'port'] as SearchKind[]).map((k) => (
            <button
              key={k}
              onClick={() => setKind(k)}
              className={`px-2 py-0.5 rounded-[2px] capitalize cursor-pointer ${
                kind === k
                  ? 'bg-[#0e639c] text-white'
                  : 'text-[#858585] hover:bg-[#2a2d2e] hover:text-[#cccccc]'
              }`}
            >
              {k}
            </button>
          ))}
          <span className="ml-auto text-[0.65rem] font-mono text-[#858585]">
            {total.toLocaleString()} match{total === 1 ? '' : 'es'} · Enter: Open · Shift+Enter:
            Cone/Tab
          </span>
        </div>

        {/* Results */}
        <div className="max-h-80 overflow-y-auto divide-y divide-[#2b2b2b]">
          {hits.map((hit, idx) => (
            <div
              key={`${hit.kind}:${hit.module_id}:${hit.cell_id ?? hit.net_id ?? hit.port_id ?? hit.name}:${idx}`}
              onClick={() => activateHit(hit, false)}
              onMouseEnter={() => setActiveIdx(idx)}
              className={`px-3 py-1.5 flex items-center gap-2.5 cursor-pointer text-xs ${
                idx === activeIdx ? 'bg-[#094771] text-white' : 'hover:bg-[#2a2d2e] text-[#cccccc]'
              }`}
            >
              {hit.kind === 'module' && <Box className="w-3.5 h-3.5 text-[#4ec9b0] shrink-0" />}
              {hit.kind === 'cell' && <Cpu className="w-3.5 h-3.5 text-[#569cd6] shrink-0" />}
              {hit.kind === 'net' && <Workflow className="w-3.5 h-3.5 text-[#ffcc00] shrink-0" />}
              {hit.kind === 'port' && <Radio className="w-3.5 h-3.5 text-[#c586c0] shrink-0" />}

              <div className="min-w-0 flex-1">
                <div className="font-mono truncate">{hit.name}</div>
                <div
                  className={`text-[0.65rem] font-mono truncate ${
                    idx === activeIdx ? 'text-[#cccccc]' : 'text-[#858585]'
                  }`}
                >
                  in {hit.module_name} · {hit.detail}
                </div>
              </div>

              <span className="text-[0.6rem] uppercase px-1.5 py-0.5 rounded-[2px] bg-[#1e1e1e]/70 text-[#9cdcfe]">
                {hit.kind}
              </span>
            </div>
          ))}
          {hits.length === 0 && (
            <div className="py-8 text-center text-xs text-[#858585]">No matching items</div>
          )}
        </div>
      </div>
    </div>
  );
};
