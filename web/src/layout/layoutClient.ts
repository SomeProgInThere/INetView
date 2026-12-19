import ELK from 'elkjs/lib/elk-api.js';
import type { ELK as ElkInstance } from 'elkjs/lib/elk-api';
import elkWorkerUrl from 'elkjs/lib/elk-worker.min.js?url';
import type { LaidOutGraph, ViewGraph } from '../types/netlist';
import {
  elkResultToLaidOutGraph,
  precomputedViewToLaidOutGraph,
  viewGraphToElk,
} from './elkAdapter';

type ElkConstructor = new (opts: {
  workerUrl?: string;
  workerFactory?: (url: string) => Worker;
  algorithms?: string[];
}) => ElkInstance;

function resolveElkConstructor(): ElkConstructor {
  const mod = ELK as unknown as { default?: ElkConstructor } | ElkConstructor;
  const ctor = typeof mod === 'function' ? mod : mod.default;
  if (typeof ctor !== 'function') {
    throw new Error('Failed to resolve ELK constructor from elkjs/lib/elk-api.js');
  }
  return ctor;
}

class LayoutClient {
  private elk: ElkInstance | null = null;
  private activeId = 0;

  private ensureElk(): ElkInstance {
    if (!this.elk) {
      const ElkCtor = resolveElkConstructor();
      this.elk = new ElkCtor({
        workerUrl: elkWorkerUrl,
        algorithms: ['layered'],
      });
    }
    return this.elk;
  }

  public async layout(view: ViewGraph): Promise<LaidOutGraph> {
    const requestId = ++this.activeId;
    const start = performance.now();

    if (view.precomputed_layout) {
      return precomputedViewToLaidOutGraph(view, performance.now() - start);
    }

    const elk = this.ensureElk();
    const elkGraph = viewGraphToElk(view);
    const laidOut = await elk.layout(elkGraph);

    if (requestId !== this.activeId) {
      throw new Error('CANCELLED');
    }

    return elkResultToLaidOutGraph(view, laidOut, performance.now() - start);
  }

  public cancel(): void {
    this.activeId++;
  }
}

export const layoutClient = new LayoutClient();
