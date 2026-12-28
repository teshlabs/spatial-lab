// A ZIP for tests, stored or deflated. The app's own writer only stores.
import { deflateRawSync } from 'node:zlib';
import { crc32 } from '../src/export/zip.ts';

export function zipped(entries: Record<string, Uint8Array>, deflate: boolean): Blob {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const directory: Uint8Array<ArrayBuffer>[] = [];
  let at = 0;
  for (const [name, bytes] of Object.entries(entries)) {
    const called = new TextEncoder().encode(name);
    const data = new Uint8Array(deflate ? deflateRawSync(bytes) : bytes);
    const header = (signature: number, length: number, shift: number) => {
      const out = new Uint8Array(length + called.length);
      const v = new DataView(out.buffer);
      v.setUint32(0, signature, true);
      v.setUint16(8 + shift, deflate ? 8 : 0, true);
      v.setUint32(14 + shift, crc32(bytes), true);
      v.setUint32(18 + shift, data.length, true);
      v.setUint32(22 + shift, bytes.length, true);
      v.setUint16(26 + shift, called.length, true);
      if (shift) v.setUint32(42, at, true);
      out.set(called, length);
      return out;
    };
    parts.push(header(0x04034b50, 30, 0), data);
    directory.push(header(0x02014b50, 46, 2));
    at += 30 + called.length + data.length;
  }
  const end = new Uint8Array(22);
  const v = new DataView(end.buffer);
  v.setUint32(0, 0x06054b50, true);
  v.setUint16(10, directory.length, true);
  v.setUint32(12, directory.reduce((n, d) => n + d.length, 0), true);
  v.setUint32(16, at, true);
  return new Blob([...parts, ...directory, end]);
}
