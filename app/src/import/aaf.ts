// AAF, as editing programs hand a mix to one another: a composition of tracks whose clips point,
// through a master object, at audio held in the file or beside it. Object and property numbers are
// those of the AAF object specification (AMWA). Clips, crossfades and track names come over.
import { readCfb, type Entry } from './cfb.ts';
import type { Foreign, ForeignClip, ForeignTrack } from './foreign.ts';

const CLASS = {
  filler: 0x0900,
  operation: 0x0a00,
  sequence: 0x0f00,
  sourceClip: 0x1100,
  transition: 0x1700,
  selector: 0x0e00,
  compositionMob: 0x3500,
  masterMob: 0x3600,
  eventSlot: 0x3900,
};
const PID = {
  header: 0x0002,
  content: 0x3b03,
  mobs: 0x1901,
  essence: 0x1902,
  mobName: 0x4402,
  mobId: 0x4401,
  slots: 0x4403,
  usage: 0x4408,
  slotId: 0x4801,
  slotName: 0x4802,
  segment: 0x4803,
  editRate: 0x4b01,
  origin: 0x4b02,
  dataDefinition: 0x0201,
  length: 0x0202,
  components: 0x1001,
  sourceId: 0x1101,
  sourceSlot: 0x1102,
  startTime: 0x1201,
  inputs: 0x0b02,
  selected: 0x0f01,
  descriptor: 0x4701,
  channels: 0x3d07,
  bits: 0x3d01,
  sampling: 0x3d03,
  locators: 0x2f01,
  url: 0x4001,
  dataMob: 0x2701,
  data: 0x2702,
};

interface Thing {
  kind: number;
  dir: Entry;
  props: Map<number, Uint8Array>;
}

const view = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const utf16 = (b: Uint8Array | undefined) => (b ? new TextDecoder('utf-16le').decode(b).replace(/\0.*$/s, '') : '');
const hex = (b: Uint8Array | undefined) => (b ? Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('') : '');
const integer = (b: Uint8Array | undefined) => {
  if (!b) return 0;
  const v = view(b);
  return b.length === 8 ? Number(v.getBigInt64(0, true)) : b.length === 4 ? v.getUint32(0, true) : b.length === 2 ? v.getUint16(0, true) : (b[0] ?? 0);
};
const rational = (b: Uint8Array | undefined) => (b && b.length === 8 && view(b).getInt32(4, true) ? view(b).getInt32(0, true) / view(b).getInt32(4, true) : 0);

async function thing(dir: Entry): Promise<Thing> {
  const stream = dir.children.get('properties');
  const props = new Map<number, Uint8Array>();
  if (stream) {
    const bytes = new Uint8Array(await (await stream.stream()).arrayBuffer());
    const v = view(bytes);
    if (bytes[0] !== 0x4c) throw new Error('an AAF file written big-endian, which cannot be read');
    const count = v.getUint16(2, true);
    let value = 4 + count * 6;
    for (let i = 0; i < count; i++) {
      const length = v.getUint16(4 + i * 6 + 4, true);
      props.set(v.getUint16(4 + i * 6, true), bytes.subarray(value, value + length));
      value += length;
    }
  }
  return { kind: dir.kind, dir, props };
}

/** The object a property holds. */
async function child(of: Thing, pid: number): Promise<Thing | null> {
  const dir = of.dir.children.get(utf16(of.props.get(pid)));
  return dir ? thing(dir) : null;
}

/** The objects of a property that holds a list or a set, in its order. */
async function children(of: Thing, pid: number): Promise<Thing[]> {
  const name = utf16(of.props.get(pid));
  const index = of.dir.children.get(`${name} index`);
  if (!name || !index) return [];
  const v = view(new Uint8Array(await (await index.stream()).arrayBuffer()));
  const count = v.getUint32(0, true);
  // A list's index is its members' numbers. A set's also gives each member's count and key.
  const set = v.byteLength > 12 + count * 4;
  const each = set ? 8 + v.getUint8(14) : 4;
  const from = set ? 15 : 12;
  const out: Thing[] = [];
  for (let i = 0; i < count; i++) {
    const dir = of.dir.children.get(`${name}{${v.getUint32(from + i * each, true).toString(16)}}`);
    if (dir) out.push(await thing(dir));
  }
  return out;
}

/** A weak reference ends in the key of what it points at; the sound definitions, old and new. */
const isSound = (t: Thing) => {
  const key = hex(t.props.get(PID.dataDefinition)).slice(10);
  return key.startsWith('0202030100020000') || key.startsWith('e1ebe178ef6cd211');
};

function wavOf(data: Blob, channels: number, bits: number, rate: number): Blob {
  const h = new DataView(new ArrayBuffer(44));
  const text = (at: number, s: string) => [...s].forEach((c, i) => h.setUint8(at + i, c.charCodeAt(0)));
  const align = channels * Math.ceil(bits / 8);
  text(0, 'RIFF');
  h.setUint32(4, 36 + data.size, true);
  text(8, 'WAVEfmt ');
  h.setUint32(16, 16, true);
  h.setUint16(20, 1, true);
  h.setUint16(22, channels, true);
  h.setUint32(24, rate, true);
  h.setUint32(28, rate * align, true);
  h.setUint16(32, align, true);
  h.setUint16(34, bits, true);
  text(36, 'data');
  h.setUint32(40, data.size, true);
  return new Blob([h.buffer, data]);
}

/** `beside` are the other files chosen with it, where audio kept outside may be found. */
export async function readAaf(file: Blob, name: string, beside: File[] = []): Promise<Foreign> {
  const root = await thing(await readCfb(file));
  const header = await child(root, PID.header);
  const content = header && (await child(header, PID.content));
  if (!content) throw new Error('not an AAF file');
  const mobs = await children(content, PID.mobs);
  const byId = new Map(mobs.map((m) => [hex(m.props.get(PID.mobId)), m]));
  const essence = new Map((await children(content, PID.essence)).map((e) => [hex(e.props.get(PID.dataMob)), e]));
  const left = new Set<string>();

  // The mix is the composition marked as the top one, or else the first.
  const compositions = mobs.filter((m) => m.kind === CLASS.compositionMob);
  const top = compositions.find((m) => hex(m.props.get(PID.usage)).includes('0d01010100070')) ?? compositions[0];
  if (!top) throw new Error('it holds no composition');

  const files = new Map<string, Blob>();
  /** The audio a master object's track stands for, and where in it the track starts. */
  async function audio(mobId: string, slotId: number, depth = 0): Promise<{ file: string; skip: number } | null> {
    const mob = byId.get(mobId);
    if (!mob || depth > 4) return null;
    if (mob.kind === CLASS.compositionMob) {
      left.add('Compositions placed inside the composition were not carried over.');
      return null;
    }
    const descriptor = await child(mob, PID.descriptor);
    if (descriptor) {
      const title = utf16(mob.props.get(PID.mobName)) || 'audio';
      const held = essence.get(mobId);
      const data = held?.dir.children.get(utf16(held.props.get(PID.data)?.subarray(1)));
      if (data) {
        if (!files.has(mobId)) {
          const bytes = await data.stream();
          const start = String.fromCharCode(...new Uint8Array(await bytes.slice(0, 4).arrayBuffer()));
          const channels = integer(descriptor.props.get(PID.channels));
          if (start === 'RIFF' || start === 'RF64') files.set(mobId, bytes);
          else if (start !== 'FORM' && channels) {
            files.set(mobId, wavOf(bytes, channels, integer(descriptor.props.get(PID.bits)), Math.round(rational(descriptor.props.get(PID.sampling)))));
          } else {
            left.add(`Audio in a form that cannot be read was not carried over: ${title}.`);
            return null;
          }
        }
        return { file: mobId, skip: 0 };
      }
      for (const locator of await children(descriptor, PID.locators)) {
        const path = utf16(locator.props.get(PID.url));
        const wanted = decodeURIComponent(path.split(/[/\\]/).at(-1) ?? '').toLowerCase();
        const found = beside.find((f) => f.name.toLowerCase() === wanted);
        if (found) {
          files.set(found.name, found);
          return { file: found.name, skip: 0 };
        }
        if (wanted) {
          left.add(`Audio kept outside the file was not carried over: ${wanted}. Choose it together with the AAF file.`);
          return null;
        }
      }
    }
    // No audio here: the object points on to another.
    for (const slot of await children(mob, PID.slots)) {
      if (integer(slot.props.get(PID.slotId)) !== slotId) continue;
      let segment = await child(slot, PID.segment);
      if (segment?.kind === CLASS.sequence) segment = (await children(segment, PID.components)).find((c) => c.kind === CLASS.sourceClip) ?? null;
      if (segment?.kind !== CLASS.sourceClip) return null;
      const rate = rational(slot.props.get(PID.editRate)) || 48000;
      const skip = (integer(segment.props.get(PID.startTime)) + integer(slot.props.get(PID.origin))) / rate;
      const found = await audio(hex(segment.props.get(PID.sourceId)), integer(segment.props.get(PID.sourceSlot)), depth + 1);
      return found && { file: found.file, skip: found.skip + skip };
    }
    return null;
  }

  const tracks: ForeignTrack[] = [];
  for (const slot of await children(top, PID.slots)) {
    if (slot.kind === CLASS.eventSlot) {
      left.add('Markers were not carried over.');
      continue;
    }
    const segment = await child(slot, PID.segment);
    const rate = rational(slot.props.get(PID.editRate));
    if (!segment || !rate) continue;
    if (!isSound(segment)) {
      left.add('Picture, timecode and other tracks that are not sound were not carried over.');
      continue;
    }
    const clips: ForeignClip[] = [];
    let fadeNext = 0;
    /** Puts what a segment plays at `at` (edit units), and returns how far it runs. */
    async function place(part: Thing, at: number): Promise<number> {
      const length = integer(part.props.get(PID.length));
      if (part.kind === CLASS.sequence) {
        let next = at;
        for (const piece of await children(part, PID.components)) {
          if (piece.kind === CLASS.transition) {
            // The two sides of a transition play over one another for its length.
            const over = integer(piece.props.get(PID.length));
            const last = clips.at(-1);
            if (last) last.fadeOut = over / rate;
            fadeNext = over / rate;
            next -= over;
          } else next += await place(piece, next);
        }
        return next - at;
      }
      if (part.kind === CLASS.operation) {
        left.add('Effects, level changes and automation were not carried over.');
        const [first] = await children(part, PID.inputs);
        if (first) await place(first, at);
      } else if (part.kind === CLASS.selector) {
        const chosen = await child(part, PID.selected);
        if (chosen) await place(chosen, at);
      } else if (part.kind === CLASS.sourceClip) {
        const found = await audio(hex(part.props.get(PID.sourceId)), integer(part.props.get(PID.sourceSlot)));
        if (found && length > 0) {
          clips.push({
            file: found.file,
            start: at / rate,
            offset: found.skip + integer(part.props.get(PID.startTime)) / rate,
            length: length / rate,
            gainDb: 0,
            fadeIn: fadeNext,
            fadeOut: 0,
          });
        }
        fadeNext = 0;
      } else if (part.kind !== CLASS.filler) left.add('Some parts of the composition are of a kind that cannot be read.');
      return length;
    }
    await place(segment, 0);
    tracks.push({ name: utf16(slot.props.get(PID.slotName)) || `Track ${tracks.length + 1}`, gainDb: 0, mute: false, pan: 0, clips });
  }

  return {
    name: utf16(top.props.get(PID.mobName)) || name,
    bpm: null,
    beats: 4,
    unit: 4,
    tracks: tracks.filter((t) => t.clips.length),
    markers: [],
    files,
    left: [...left],
  };
}
