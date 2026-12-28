// Reads a ZIP from its central directory: stored and deflated entries, ZIP64 sizes too.

export interface ZipEntry {
  name: string;
  read(): Promise<Blob>;
}

export async function readZip(file: Blob): Promise<Map<string, ZipEntry>> {
  const view = async (from: number, length: number) => new DataView(await file.slice(from, from + length).arrayBuffer());
  const long = (v: DataView, at: number) => Number(v.getBigUint64(at, true));
  // The end record is last, behind a comment of at most 64 KiB.
  const tailAt = Math.max(0, file.size - 65557);
  const tail = await view(tailAt, file.size - tailAt);
  let end = tail.byteLength - 22;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('not a ZIP file');
  let count = tail.getUint16(end + 10, true);
  let size = tail.getUint32(end + 12, true);
  let start = tail.getUint32(end + 16, true);
  if (end >= 20 && tail.getUint32(end - 20, true) === 0x07064b50) {
    const record = await view(long(tail, end - 12), 56);
    count = long(record, 32);
    size = long(record, 40);
    start = long(record, 48);
  }
  const directory = await view(start, size);
  const out = new Map<string, ZipEntry>();
  for (let at = 0, n = 0; n < count && at + 46 <= directory.byteLength; n++) {
    if (directory.getUint32(at, true) !== 0x02014b50) throw new Error('a damaged ZIP file');
    const method = directory.getUint16(at + 10, true);
    let packed = directory.getUint32(at + 20, true);
    let whole = directory.getUint32(at + 24, true);
    const nameLength = directory.getUint16(at + 28, true);
    const extraLength = directory.getUint16(at + 30, true);
    let offset = directory.getUint32(at + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(directory.buffer, at + 46, nameLength));
    for (let e = at + 46 + nameLength; e + 4 <= at + 46 + nameLength + extraLength; e += 4 + directory.getUint16(e + 2, true)) {
      if (directory.getUint16(e, true) !== 1) continue;
      let field = e + 4;
      const next = () => long(directory, (field += 8) - 8);
      if (whole === 0xffffffff) whole = next();
      if (packed === 0xffffffff) packed = next();
      if (offset === 0xffffffff) offset = next();
    }
    out.set(name, {
      name,
      read: async () => {
        const head = await view(offset, 30);
        const from = offset + 30 + head.getUint16(26, true) + head.getUint16(28, true);
        const data = file.slice(from, from + packed);
        if (method === 0) return data;
        if (method !== 8) throw new Error(`${name} is packed in a way that cannot be read`);
        return new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
      },
    });
    at += 46 + nameLength + extraLength + directory.getUint16(at + 32, true);
  }
  return out;
}
