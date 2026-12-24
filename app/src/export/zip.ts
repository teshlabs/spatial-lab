// A ZIP file with its entries stored as they are, so that several stems can be saved at once.
// Audio packs too little to be worth the phone's time.

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(bytes: Uint8Array, so = 0): number {
  let c = ~so >>> 0;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]!) & 255]! ^ (c >>> 8);
  return ~c >>> 0;
}

/** Writes entries one after another through `write`, then the directory. */
export class Zip {
  private at = 0;
  private readonly entries: { name: Uint8Array; crc: number; size: number; offset: number }[] = [];
  private readonly write: (bytes: Uint8Array<ArrayBuffer>, at: number) => void;

  constructor(write: (bytes: Uint8Array<ArrayBuffer>, at: number) => void) {
    this.write = write;
  }

  /** `parts` is called to give the entry's bytes in order. */
  add(name: string, parts: (give: (bytes: Uint8Array<ArrayBuffer>) => void) => void): void {
    const entry = { name: new TextEncoder().encode(name), crc: 0, size: 0, offset: this.at };
    this.at += 30 + entry.name.length;
    parts((bytes) => {
      this.write(bytes, this.at);
      this.at += bytes.length;
      entry.size += bytes.length;
      entry.crc = crc32(bytes, entry.crc);
    });
    if (this.at > 0xffffffff) throw new Error('the stems are too long for one ZIP file');
    // The header goes in once the sizes are known.
    this.write(header(0x04034b50, entry), entry.offset);
    this.entries.push(entry);
  }

  finish(): void {
    const start = this.at;
    for (const entry of this.entries) {
      const bytes = header(0x02014b50, entry);
      this.write(bytes, this.at);
      this.at += bytes.length;
    }
    const end = new Uint8Array(22);
    const v = new DataView(end.buffer);
    v.setUint32(0, 0x06054b50, true);
    v.setUint16(8, this.entries.length, true);
    v.setUint16(10, this.entries.length, true);
    v.setUint32(12, this.at - start, true);
    v.setUint32(16, start, true);
    this.write(end, this.at);
    this.at += end.length;
  }
}

export function header(signature: number, entry: { name: Uint8Array; crc: number; size: number; offset: number }): Uint8Array<ArrayBuffer> {
  const central = signature === 0x02014b50;
  const out = new Uint8Array((central ? 46 : 30) + entry.name.length);
  const v = new DataView(out.buffer);
  v.setUint32(0, signature, true);
  // Version 2.0, and names in UTF-8. The date is left at 1980, so that the bytes repeat.
  let at = 4;
  if (central) (v.setUint16(at, 20, true), (at += 2));
  v.setUint16(at, 20, true);
  v.setUint16(at + 2, 0x0800, true);
  v.setUint16(at + 8, 0x21, true);
  v.setUint32(at + 10, entry.crc, true);
  v.setUint32(at + 14, entry.size, true);
  v.setUint32(at + 18, entry.size, true);
  v.setUint16(at + 22, entry.name.length, true);
  if (central) v.setUint32(42, entry.offset, true);
  out.set(entry.name, central ? 46 : 30);
  return out;
}
