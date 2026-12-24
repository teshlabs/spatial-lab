// The engine and its filters, fetched once and shared by everything that renders.
import { fetchFilters, type FilterSet } from './filters.ts';

let loading: Promise<{ wasm: ArrayBuffer; filters: FilterSet }> | null = null;

export function engineAssets() {
  loading ??= Promise.all([
    fetch(new URL('engine.wasm', document.baseURI)).then((r) => {
      if (!r.ok) throw new Error('could not load the engine');
      return r.arrayBuffer();
    }),
    fetchFilters(document.baseURI),
  ]).then(([wasm, filters]) => ({ wasm, filters }));
  loading.catch(() => (loading = null));
  return loading;
}

let shaping: Promise<ArrayBuffer> | null = null;

/** The clip editor's stretch and pitch, which only it needs. */
export function stretchAsset(): Promise<ArrayBuffer> {
  shaping ??= fetch(new URL('stretch.wasm', document.baseURI)).then((r) => {
    if (!r.ok) throw new Error('could not load the engine');
    return r.arrayBuffer();
  });
  shaping.catch(() => (shaping = null));
  return shaping;
}
