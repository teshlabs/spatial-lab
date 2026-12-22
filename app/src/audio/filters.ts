// Reads the renderer's 16-channel, 16-bit filter files.

export interface FilterSet {
  directLeft: Float32Array;
  directRight: Float32Array;
  ambientLeft: Float32Array;
  ambientRight: Float32Array;
}

export const filterFiles: Record<keyof FilterSet, { name: string; taps: number }> = {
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

export async function fetchFilters(base: string | URL): Promise<FilterSet> {
  const entries = await Promise.all(
    Object.entries(filterFiles).map(async ([key, file]) => {
      const response = await fetch(new URL(`filters/${file.name}`, base));
      if (!response.ok) throw new Error(`could not load ${file.name}`);
      return [key, parseFilter(await response.arrayBuffer(), file.taps)] as const;
    }),
  );
  return Object.fromEntries(entries) as unknown as FilterSet;
}
