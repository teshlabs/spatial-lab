// Open Sound Control 1.0: the messages of a packet, bundles opened in the order they hold them.

export interface OscMessage {
  address: string;
  args: (number | string | boolean)[];
}

export function parseOsc(bytes: Uint8Array): OscMessage[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: OscMessage[] = [];
  // Strings end in a zero and are padded to four bytes.
  function text(at: number, end: number): [string, number] | null {
    let stop = at;
    while (stop < end && bytes[stop]) stop++;
    if (stop >= end) return null;
    return [new TextDecoder().decode(bytes.subarray(at, stop)), at + (Math.floor((stop - at) / 4) + 1) * 4];
  }
  function read(from: number, end: number, depth: number): void {
    const head = text(from, end);
    if (!head) return;
    if (head[0] === '#bundle') {
      // Eight bytes of time, then each element behind its length.
      for (let at = head[1] + 8; depth < 4 && at + 4 <= end; ) {
        const size = view.getInt32(at);
        if (size <= 0 || at + 4 + size > end) return;
        read(at + 4, at + 4 + size, depth + 1);
        at += 4 + size;
      }
      return;
    }
    if (!head[0].startsWith('/')) return;
    const tags = head[1] < end ? text(head[1], end) : null;
    const args: OscMessage['args'] = [];
    let at = tags?.[1] ?? end;
    for (const tag of tags?.[0].slice(1) ?? '') {
      if (tag === 'T' || tag === 'F') args.push(tag === 'T');
      else if ((tag === 'i' || tag === 'f') && at + 4 <= end) {
        args.push(tag === 'i' ? view.getInt32(at) : view.getFloat32(at));
        at += 4;
      } else if (tag === 'd' && at + 8 <= end) {
        args.push(view.getFloat64(at));
        at += 8;
      } else if (tag === 's') {
        const s = text(at, end);
        if (!s) return;
        args.push(s[0]);
        at = s[1];
      } else return;   // a type whose length is not known ends the message
    }
    out.push({ address: head[0], args });
  }
  read(0, bytes.length, 0);
  return out;
}

/** Which way a head is turned, in degrees: yaw to the left, pitch up, roll right ear down. */
export interface Orientation {
  yaw: number;
  pitch: number;
  roll: number;
}

const DEGREES = 180 / Math.PI;

/**
 * The orientation a tracker's message gives, or null if it gives none. Taken: /ypr, /yaw, /pitch
 * and /roll in degrees; any address ending in one of those (/SceneRotator/ypr); and four numbers
 * on an address ending in quaternions or quaternion, as w x y z with x ahead, y left and z up.
 */
export function orientationOf({ address, args }: OscMessage, now: Orientation): Orientation | null {
  const n = args.filter((a): a is number => typeof a === 'number' && Number.isFinite(a));
  const name = address.slice(address.lastIndexOf('/') + 1).toLowerCase();
  if (name === 'ypr' && n.length >= 3) return { yaw: n[0]!, pitch: n[1]!, roll: n[2]! };
  if ((name === 'yaw' || name === 'pitch' || name === 'roll') && n.length >= 1) return { ...now, [name]: n[0]! };
  if ((name === 'quaternions' || name === 'quaternion') && n.length >= 4) {
    const [w, x, y, z] = n as [number, number, number, number];
    const length = Math.hypot(w, x, y, z);
    if (length < 1e-6) return null;
    const [a, b, c, d] = [w / length, x / length, y / length, z / length];
    // About z, then y, then x. Turning about y (left) by a positive angle looks down.
    return {
      yaw: DEGREES * Math.atan2(2 * (a * d + b * c), 1 - 2 * (c * c + d * d)),
      pitch: -DEGREES * Math.asin(Math.max(-1, Math.min(1, 2 * (a * c - d * b)))),
      roll: DEGREES * Math.atan2(2 * (a * b + c * d), 1 - 2 * (b * b + c * c)),
    };
  }
  return null;
}
