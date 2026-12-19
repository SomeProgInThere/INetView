import React from 'react';
import { FolderOpen, GitBranch, Layers, Search, Workflow } from 'lucide-react';
import { useNetlistStore, type ActivityView } from '../state/useNetlistStore';

export const ActivityBar: React.FC = () => {
  const design = useNetlistStore((s) => s.design);
  const activeActivity = useNetlistStore((s) => s.activeActivity);
  const primarySidebarOpen = useNetlistStore((s) => s.primarySidebarOpen);
  const setActiveActivity = useNetlistStore((s) => s.setActiveActivity);
  const setSearchOpen = useNetlistStore((s) => s.setSearchOpen);
  const openFileWithDialog = useNetlistStore((s) => s.openFileWithDialog);

  const items: { id: ActivityView; label: string; icon: React.ReactNode }[] = [
    { id: 'hierarchy', label: 'Hierarchy Explorer', icon: <GitBranch className="w-5 h-5" /> },
    { id: 'nets', label: 'Nets & Ports', icon: <Workflow className="w-5 h-5" /> },
    { id: 'modules', label: 'All Modules', icon: <Layers className="w-5 h-5" /> },
  ];

  return (
    <aside className="w-11 bg-[#333333] border-r border-[#2b2b2b] flex flex-col items-center py-1 shrink-0 select-none">
      {items.map((item) => {
        const isActive = primarySidebarOpen && activeActivity === item.id;
        return (
          <button
            key={item.id}
            onClick={() => setActiveActivity(item.id)}
            title={item.label}
            className={`relative w-full h-11 flex items-center justify-center cursor-pointer transition-colors ${
              isActive ? 'text-white' : 'text-[#858585] hover:text-[#cccccc]'
            }`}
          >
            {isActive && (
              <span className="absolute left-0 top-1.5 bottom-1.5 w-[2px] bg-white" />
            )}
            {item.icon}
          </button>
        );
      })}

      <button
        onClick={() => design && setSearchOpen(true)}
        disabled={!design}
        title="Search Design (Ctrl+K)"
        className="w-full h-11 flex items-center justify-center text-[#858585] hover:text-[#cccccc] disabled:opacity-35 cursor-pointer transition-colors"
      >
        <Search className="w-5 h-5" />
      </button>

      <div className="mt-auto w-full flex flex-col items-center pb-1">
        <button
          onClick={() => openFileWithDialog()}
          title="Open Yosys JSON Netlist (Ctrl+O)"
          className="w-full h-11 flex items-center justify-center text-[#858585] hover:text-[#cccccc] cursor-pointer transition-colors"
        >
          <FolderOpen className="w-5 h-5" />
        </button>
      </div>
    </aside>
  );
};
