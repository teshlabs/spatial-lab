// Reads the filter files: the renderer's 16-channel room filters and the heads.

export interface FieldFilters {
  directLeft: Float32Array;
  directRight: Float32Array;
  ambientLeft: Float32Array;
  ambientRight: Float32Array;
}

/** One head as third_party/sadie holds it. */
export interface HeadFilters {
  /** x (front), y (left), z (up) for each measured direction. */
  directions: Float32Array;
  /** For each direction, 256 samples for the left ear and 256 for the right. */
  taps: Int16Array;
  scale: number;
  /** The filters from the sound field made from the same head: [ear][16 channels][256]. */
  field: Float32Array;
}

export interface FilterSet extends FieldFilters {
  head: HeadFilters;
}

export const HEADS = ['D1', 'H5', 'H6', 'H8'] as const;
export type HeadName = (typeof HEADS)[number];

export const filterFiles: Record<keyof FieldFilters, { name: string; taps: number }> = {
  directLeft: { name: '3oa_direct_l.wav', taps: 256 },
  directRight: { name: '3oa_direct_r.wav', taps: 256 },
  ambientLeft: { name: '3oa_ambient_l.wav', taps: 8192 },
  ambientRight: { name: '3oa_ambient_r.wav', taps: 8192 },
};

/** Returns the 16 channels one after another, the layout the engine takes. */
export function parseFilter(bytes: ArrayBuffer, taps: number): Float32Array {
  const view = new DataView(bytes);
  let at = 12;
  while (at + 8 <= view.byteLength && view.getUint32(at, false) !== 0x64617461) {
    const size = view.getUint32(at + 4, true);
    at += 8 + size + (size & 1);
  }
  at += 8;
  if (at + taps * 32 > view.byteLength) throw new Error('filter file is too short');
  const out = new Float32Array(taps * 16);
  for (let i = 0; i < taps; i++) {
    for (let c = 0; c < 16; c++) out[c * taps + i] = view.getInt16(at + (i * 16 + c) * 2, true) / 32768;
  }
  return out;
}

type Read = (path: string) => Promise<ArrayBuffer>;

export async function readHead(read: Read, name: HeadName = 'D1'): Promise<HeadFilters> {
  const [info, directions, taps, field] = await Promise.all(
    ['heads.json', 'directions.f32', `head-${name}.s16`, `field-${name}.f32`].map((file) => read(`heads/${file}`)),
  );
  const { heads } = JSON.parse(new TextDecoder().decode(info)) as { heads: Record<HeadName, { scale: number }> };
  return {
    directions: new Float32Array(directions!),
    taps: new Int16Array(taps!),
    scale: heads[name].scale,
    field: new Float32Array(field!),
  };
}

/** `read` returns the bytes of a file of the app, named as it is under the app's folder. */
export async function readFilters(read: Read, head: HeadName = 'D1'): Promise<FilterSet> {
  const entries = await Promise.all(
    Object.entries(filterFiles).map(
      async ([key, file]) => [key, parseFilter(await read(`filters/${file.name}`), file.taps)] as const,
    ),
  );
  return { ...(Object.fromEntries(entries) as unknown as FieldFilters), head: await readHead(read, head) };
}

export const fetchFrom = (base: string | URL): Read => async (path) => {
  const response = await fetch(new URL(path, base));
  if (!response.ok) throw new Error(`could not load ${path}`);
  return response.arrayBuffer();
};

export const fetchFilters = (base: string | URL, head?: HeadName): Promise<FilterSet> => readFilters(fetchFrom(base), head);
