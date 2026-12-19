import { invoke } from '@tauri-apps/api/core';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { open, save } from '@tauri-apps/plugin-dialog';
import type {
  CellDetail,
  ConeViewRequest,
  DesignReport,
  DesignSummary,
  HierarchyChildrenResponse,
  HierarchyViewRequest,
  NetDetail,
  SearchRequest,
  SearchResponse,
  SourceSnippet,
  ViewGraph,
} from '../types/netlist';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export const api = {
  async getInitialFile(): Promise<string | null> {
    if (!isTauriRuntime()) return null;
    return invoke<string | null>('get_initial_file');
  },

  async openFileDialog(): Promise<string | null> {
    const selected = await open({
      multiple: false,
      title: 'Open Yosys JSON Netlist',
      filters: [
        { name: 'Yosys JSON Netlist', extensions: ['json'] },
        { name: 'All Files', extensions: ['*'] },
      ],
    });
    if (typeof selected === 'string') return selected;
    return null;
  },

  async openFolderDialog(): Promise<string | null> {
    const selected = await open({
      directory: true,
      multiple: false,
      title: 'Select Source Root Folder',
    });
    if (typeof selected === 'string') return selected;
    return null;
  },

  async getSrcRoot(): Promise<string | null> {
    if (!isTauriRuntime()) return null;
    return invoke<string | null>('get_src_root');
  },

  async setSrcRoot(path: string | null): Promise<string | null> {
    return invoke<string | null>('set_src_root', { path });
  },

  async saveExportDialog(
    defaultName: string,
    extension: 'svg' | 'png' | 'md' | 'json',
  ): Promise<string | null> {
    const selected = await save({
      defaultPath: defaultName,
      title: `Export as ${extension.toUpperCase()}`,
      filters: [{ name: extension.toUpperCase(), extensions: [extension] }],
    });
    return selected ?? null;
  },

  async openDesignFile(path: string, globalFanoutThreshold?: number): Promise<DesignSummary> {
    return invoke<DesignSummary>('open_design_file', {
      path,
      globalFanoutThreshold: globalFanoutThreshold ?? null,
    });
  },

  async getDesignSummary(): Promise<DesignSummary | null> {
    return invoke<DesignSummary | null>('get_design_summary');
  },

  async getDesignReport(moduleId?: number): Promise<DesignReport> {
    return invoke<DesignReport>('get_design_report', {
      moduleId: moduleId ?? null,
    });
  },

  async getHierarchyChildren(
    moduleId: number,
    path: string,
    leafLimit = 200,
    netLimit = 200,
  ): Promise<HierarchyChildrenResponse> {
    return invoke<HierarchyChildrenResponse>('get_hierarchy_children', {
      moduleId,
      path,
      leafLimit,
      netLimit,
    });
  },

  async getAllSubmodulePaths(moduleId: number): Promise<string[]> {
    return invoke<string[]>('get_all_submodule_paths', { moduleId });
  },

  async buildHierarchyView(req: HierarchyViewRequest): Promise<ViewGraph> {
    return invoke<ViewGraph>('build_hierarchy_view', { req });
  },

  async buildConeView(req: ConeViewRequest): Promise<ViewGraph> {
    return invoke<ViewGraph>('build_cone_view', { req });
  },

  async inspectCell(moduleId: number, cellId: number): Promise<CellDetail> {
    return invoke<CellDetail>('inspect_cell', { moduleId, cellId });
  },

  async inspectNet(moduleId: number, netId: number): Promise<NetDetail> {
    return invoke<NetDetail>('inspect_net', { moduleId, netId });
  },

  async searchDesign(req: SearchRequest): Promise<SearchResponse> {
    return invoke<SearchResponse>('search_design', { req });
  },

  async readSourceSnippet(src: string, context = 18): Promise<SourceSnippet> {
    return invoke<SourceSnippet>('read_source_snippet', { src, context });
  },

  async saveExportedFile(path: string, bytes: Uint8Array): Promise<void> {
    return invoke<void>('save_exported_file', { path, bytes: Array.from(bytes) });
  },

  async onFileDrop(callback: (paths: string[]) => void): Promise<() => void> {
    if (!isTauriRuntime()) return () => {};
    const unlisten = await getCurrentWebview().onDragDropEvent((event) => {
      if (event.payload.type === 'drop' && event.payload.paths.length > 0) {
        callback(event.payload.paths);
      }
    });
    return unlisten;
  },
};
