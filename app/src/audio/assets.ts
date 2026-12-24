// The engine and its filters, fetched once and shared by everything that renders.
import { fetchFilters, fetchFrom, readHead, type FilterSet, type HeadFilters, type HeadName } from './filters.ts';
import { loadEars } from '../ears/store.ts';

let loading: Promise<{ wasm: ArrayBuffer; filters: FilterSet }> | null = null;

export function engineAssets() {
  loading ??= Promise.all([
    fetch(new URL('engine.wasm', document.baseURI)).then((r) => {
      if (!r.ok) throw new Error('could not load the engine');
      return r.arrayBuffer();
    }),
    fetchFilters(document.baseURI, loadEars().head),
  ]).then(([wasm, filters]) => ({ wasm, filters }));
  loading.catch(() => (loading = null));
  return loading;
}

const heads = new Map<HeadName, Promise<HeadFilters>>();

export function headAsset(name: HeadName): Promise<HeadFilters> {
  let read = heads.get(name);
  if (!read) {
    read = readHead(fetchFrom(document.baseURI), name);
    heads.set(name, read);
    read.catch(() => heads.delete(name));
  }
  return read;
}

/** Makes `name` the head that playing, freezing, matching and export hear with. */
export async function useHead(name: HeadName): Promise<HeadFilters> {
  const [assets, head] = await Promise.all([engineAssets(), headAsset(name)]);
  assets.filters.head = head;
  return head;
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
