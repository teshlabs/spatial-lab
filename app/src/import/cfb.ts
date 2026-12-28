// Microsoft's compound file, which AAF is kept in: a small file system of storages and streams
// inside one file. Layout from [MS-CFB]. Streams are given as slices of the file, not copies.

export interface Entry {
  name: string;
  /** The first 16 bits of the third group of the storage's class id, by which AAF names a class. */
  kind: number;
  children: Map<string, Entry>;
  /** A stream's bytes. */
  stream(): Promise<Blob>;
}

const END = 0xfffffffa;

export async function readCfb(file: Blob): Promise<Entry> {
  const bytes = async (from: number, length: number) => new DataView(await file.slice(from, from + length).arrayBuffer());
  const head = await bytes(0, 512);
  if (head.byteLength < 512 || head.getUint32(0, true) !== 0xe011cfd0 || head.getUint32(4, true) !== 0xe11ab1a1) throw new Error('not an AAF file');
  const size = 1 << head.getUint16(30, true);
  const small = 1 << head.getUint16(32, true);
  const cutoff = head.getUint32(56, true);
  const at = (sector: number) => (sector + 1) * size;
  const words = async (sector: number) => {
    const v = await bytes(at(sector), size);
    return Array.from({ length: v.byteLength >> 2 }, (_, i) => v.getUint32(i * 4, true));
  };

  // Where the table of sector chains is kept: 109 places in the header, then in sectors of their own.
  const places: number[] = [];
  for (let i = 0; i < 109; i++) places.push(head.getUint32(76 + i * 4, true));
  for (let sector = head.getUint32(68, true), n = head.getUint32(72, true); sector < END && n > 0; n--) {
    const table = await words(sector);
    sector = table.pop()!;
    places.push(...table);
  }
  const fat: number[] = [];
  for (const sector of places.slice(0, head.getUint32(44, true))) if (sector < END) for (const w of await words(sector)) fat.push(w);

  const chain = (start: number, table: number[]) => {
    const out: number[] = [];
    for (let sector = start; sector < END; sector = table[sector]!) {
      if (sector >= table.length || out.length > table.length) throw new Error('a damaged AAF file');
      out.push(sector);
    }
    return out;
  };
  /** The sectors of a chain as one blob, taking those that lie together in one piece. */
  const whole = (start: number, length: number) => {
    const sectors = chain(start, fat);
    const parts: Blob[] = [];
    for (let i = 0; i < sectors.length; ) {
      let j = i + 1;
      while (j < sectors.length && sectors[j] === sectors[j - 1]! + 1) j++;
      parts.push(file.slice(at(sectors[i]!), at(sectors[j - 1]!) + size));
      i = j;
    }
    return new Blob(parts).slice(0, length);
  };

  const directory = new DataView(await whole(head.getUint32(48, true), Number.MAX_SAFE_INTEGER).arrayBuffer());
  const miniStart = head.getUint32(60, true);
  const miniTable = miniStart < END ? new Uint32Array(await whole(miniStart, Number.MAX_SAFE_INTEGER).arrayBuffer()) : new Uint32Array();
  const miniFat = Array.from(miniTable);
  // The root entry's own stream holds the streams too small to have sectors.
  const mini = directory.byteLength >= 128 ? whole(directory.getUint32(116, true), directory.getUint32(120, true)) : new Blob();

  const count = directory.byteLength / 128;
  const entry = (i: number) => {
    const from = i * 128;
    const length = Math.max(0, directory.getUint16(from + 64, true) / 2 - 1);
    const name = String.fromCharCode(...Array.from({ length }, (_, c) => directory.getUint16(from + c * 2, true)));
    const start = directory.getUint32(from + 116, true);
    const bytesLong = directory.getUint32(from + 120, true) + (size > 512 ? directory.getUint32(from + 124, true) * 2 ** 32 : 0);
    const made: Entry = {
      name,
      kind: directory.getUint16(from + 80 + 6, true),
      children: new Map(),
      stream: async () =>
        bytesLong >= cutoff ? whole(start, bytesLong) : new Blob(chain(start, miniFat).map((s) => mini.slice(s * small, (s + 1) * small))).slice(0, bytesLong),
    };
    return made;
  };

  const seen = new Set<number>();
  const root = entry(0);
  // A storage's members are a tree of siblings. Walked without recursion: the tree may be a list.
  const storages: [Entry, number][] = [[root, directory.getUint32(76, true)]];
  while (storages.length) {
    const [parent, first] = storages.pop()!;
    const siblings = [first];
    while (siblings.length) {
      const i = siblings.pop()!;
      if (i >= count || seen.has(i)) continue;
      seen.add(i);
      const from = i * 128;
      siblings.push(directory.getUint32(from + 68, true), directory.getUint32(from + 72, true));
      const child = entry(i);
      parent.children.set(child.name, child);
      if (directory.getUint8(from + 66) === 1) storages.push([child, directory.getUint32(from + 76, true)]);
    }
  }
  return root;
}
