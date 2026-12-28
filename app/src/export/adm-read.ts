// Opens an ADM BWF master (ITU-R BS.2076 in a WAV, BS.2088): every channel that holds sound comes
// back as a mono recording with the place, and the movement, the file gives it.
import { DELIVERY_SETTINGS, timecode, type Delivery } from '../delivery.ts';
import { readDbmd, type HeadphoneMode } from './dbmd.ts';
import { readWavHeader, type WavInfo } from '../audio/wav.ts';
import { fromXyz, toXyz, type MotionPoint, type Spot } from '../motion.ts';
import { polar } from './adm.ts';
import { waveParts } from './wave.ts';

export interface AdmTrack {
  /** Its channel in the file, from 0. */
  channel: number;
  name: string;
  /** A channel of a bed, fixed where its speaker is. */
  bed: boolean;
  lfe: boolean;
  gainDb: number;
  spot: Spot;
  /** Times in seconds; null for a sound that stays put. */
  path: MotionPoint[] | null;
  /** How it is heard on headphones, where the file says. */
  headphones?: HeadphoneMode;
}

export interface AdmFile {
  name: string;
  wav: WavInfo;
  tracks: AdmTrack[];
  /** What else the file told its renderer, and where it starts, where it says either. */
  delivery?: Delivery;
}

export interface Node {
  tag: string;
  at: Record<string, string>;
  inside: Node[];
  text: string;
}

const unescape = (s: string) =>
  s.replace(/&(#x?[0-9a-fA-F]+|amp|lt|gt|quot|apos);/g, (all, code: string) => {
    if (code[0] === '#') return String.fromCodePoint(code[1] === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1)));
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[code] ?? all;
  });

/** As much of XML as ADM and DAWproject use: elements, attributes and text. */
export function parse(xml: string): Node {
  const root: Node = { tag: '', at: {}, inside: [], text: '' };
  const open = [root];
  const token = /<!--[\s\S]*?-->|<[?!][^>]*>|<(\/?)([\w.:-]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
  for (const [, closing, tag, attributes, empty, text] of xml.matchAll(token)) {
    if (text !== undefined) open.at(-1)!.text += unescape(text.trim());
    if (tag === undefined) continue;
    if (closing) {
      if (open.length > 1) open.pop();
      continue;
    }
    const node: Node = { tag: tag.slice(tag.indexOf(':') + 1), at: {}, inside: [], text: '' };
    for (const [, key, a, b] of attributes!.matchAll(/([\w.:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) node.at[key!] = unescape(a ?? b ?? '');
    open.at(-1)!.inside.push(node);
    if (!empty) open.push(node);
  }
  return root;
}

function all(node: Node, tag: string, into: Node[] = []): Node[] {
  for (const child of node.inside) {
    if (child.tag === tag) into.push(child);
    all(child, tag, into);
  }
  return into;
}

const one = (node: Node, tag: string) => node.inside.find((c) => c.tag === tag);

/** hh:mm:ss.sssss, or with the fraction as samples of a rate, as in 00:00:01.24000S48000. */
export function seconds(time: string | undefined): number {
  const m = /^(\d+):(\d+):(\d+)(?:\.(\d+)(?:S(\d+))?)?$/.exec(time ?? '');
  if (!m) return 0;
  const [, h, min, s, fraction, rate] = m;
  const part = !fraction ? 0 : rate ? Number(fraction) / Number(rate) : Number(`0.${fraction}`);
  return Number(h) * 3600 + Number(min) * 60 + Number(s) + part;
}

/** The speakers of the common definitions (BS.2094), which a file may use without writing them out. */
const COMMON: Record<number, [number, number]> = {
  1: [30, 0], 2: [-30, 0], 3: [0, 0], 4: [0, 0], 5: [110, 0], 6: [-110, 0], 10: [90, 0], 11: [-90, 0],
};

/** Where a block has its channel. */
function spotOf(block: Node): Spot {
  const value: Record<string, number> = {};
  for (const p of block.inside) if (p.tag === 'position') value[p.at.coordinate!] = Number(p.text);
  if ('X' in value || 'Y' in value) return polar(value.X ?? 0, value.Y ?? 0, value.Z ?? 0);
  return { azimuth: value.azimuth ?? 0, elevation: value.elevation ?? 0, distance: value.distance ?? 1 };
}

/** The chunks of a WAV file but for its samples, whose size the header already told. */
async function chunks(file: Blob, wav: WavInfo): Promise<Map<string, Uint8Array>> {
  const found = new Map<string, Uint8Array>();
  for (let at = 12; at + 8 <= file.size; ) {
    const head = new DataView(await file.slice(at, at + 8).arrayBuffer());
    const id = String.fromCharCode(...new Uint8Array(head.buffer, 0, 4));
    let size = head.getUint32(4, true);
    if (id === 'data') size = wav.frames * wav.align;
    else if (id === 'chna' || id === 'axml' || id === 'dbmd' || id === 'bext') found.set(id, new Uint8Array(await file.slice(at + 8, at + 8 + size).arrayBuffer()));
    at += 8 + size + (size & 1);
  }
  return found;
}

/** Null for a WAV file that carries no ADM. */
export async function readAdm(file: Blob): Promise<AdmFile | null> {
  const wav = await readWavHeader(file);
  const found = await chunks(file, wav);
  const chna = found.get('chna');
  const axml = found.get('axml');
  if (!chna || !axml) return null;
  const xml = parse(new TextDecoder().decode(axml));

  const formats = new Map(all(xml, 'audioChannelFormat').map((c) => [c.at.audioChannelFormatID, c]));
  // What each track is called and when its sound starts, from the object that holds it.
  const objects = new Map<string, { name: string; start: number }>();
  for (const object of all(xml, 'audioObject')) {
    for (const ref of all(object, 'audioTrackUIDRef')) {
      objects.set(ref.text, { name: object.at.audioObjectName ?? '', start: seconds(object.at.start) });
    }
  }

  const table = new DataView(chna.buffer, chna.byteOffset, chna.byteLength);
  const text = (at: number, n: number) => String.fromCharCode(...chna.subarray(at, at + n)).replace(/\0+$/, '');
  const tracks: AdmTrack[] = [];
  for (let at = 4; at + 40 <= chna.length; at += 40) {
    const channel = table.getUint16(at, true) - 1;
    if (channel < 0 || channel >= wav.channels) continue;
    // AT_yyyyxxxx_zz, or AC_yyyyxxxx where the track names its channel format itself.
    const code = text(at + 14, 14).slice(3, 11);
    const format = formats.get(`AC_${code}`);
    const object = objects.get(text(at + 2, 12));
    const bed = code.startsWith('0001');
    const blocks = format ? all(format, 'audioBlockFormat') : [];
    const common = bed && !blocks.length ? COMMON[parseInt(code.slice(4), 16) - 0x1000] ?? COMMON[parseInt(code.slice(4), 16)] : undefined;
    const label = blocks[0] && one(blocks[0], 'speakerLabel')?.text;
    const own = format?.at.audioChannelFormatName ?? `Track ${channel + 1}`;
    const spots = blocks.map(spotOf);
    const spot = spots[0] ?? { azimuth: common?.[0] ?? 0, elevation: common?.[1] ?? 0, distance: 1 };

    const points: MotionPoint[] = [];
    let moves = false;
    blocks.forEach((block, i) => {
      const t = (object?.start ?? 0) + seconds(block.at.rtime);
      const [x, y, z] = toXyz(spots[i]!);
      const last = points.at(-1);
      if (last && Math.hypot(x - last.x, y - last.y, z - last.z) > 0.002) {
        moves = true;
        // A block that jumps holds the last place until it starts.
        const jump = one(block, 'jumpPosition');
        if (jump?.text === '1' && t - last.t > 0.05) points.push({ ...last, t: t - Number(jump.at.interpolationLength ?? 0) - 0.001 });
      }
      if (!last || t > last.t) points.push({ t, x, y, z });
    });

    const gain = Number((blocks[0] && one(blocks[0], 'gain')?.text) ?? 1);
    tracks.push({
      channel,
      name: (bed ? own : object?.name || own).trim(),
      bed,
      lfe: /LFE/i.test(label ?? own) || (bed && code.endsWith('0004')),
      gainDb: gain > 0 ? 20 * Math.log10(gain) : -96,
      spot: fromXyz(...toXyz(spot)),
      path: moves ? points : null,
    });
  }
  const programme = all(xml, 'audioProgramme')[0]?.at.audioProgrammeName;
  const told = found.get('dbmd') && readDbmd(found.get('dbmd')!);
  if (told) for (const track of tracks) track.headphones = told.channels[track.channel];
  const bext = found.get('bext');
  const start = bext && bext.length >= 346 ? Number(new DataView(bext.buffer, bext.byteOffset).getBigUint64(338, true)) : 0;
  let delivery: Delivery | undefined;
  if (told || start) {
    const rate = told?.frameRate ?? '24';
    const { channels: _, ...programme } = told ?? { ...DELIVERY_SETTINGS, channels: [] };
    delivery = { ...programme, start: timecode(start, rate) };
  }
  return { name: programme ?? '', wav, tracks: tracks.sort((a, b) => a.channel - b.channel), delivery };
}

/** Frames read at a time while the channels are pulled apart. */
const PIECE = 48000;

/**
 * A mono 24-bit WAV for each track that is not silent from end to end, with the track it is of.
 * The master must be 48 kHz and 24-bit, as immersive masters are.
 */
export async function split(file: Blob, adm: AdmFile, progress: (done: number) => void = () => {}): Promise<{ track: AdmTrack; wav: Blob }[]> {
  const { wav, tracks } = adm;
  if (wav.rate !== 48000 || wav.format !== 'int' || wav.bits !== 24) throw new Error('only 48 kHz, 24-bit masters are opened');
  const parts = tracks.map(() => [] as Blob[]);
  const heard = tracks.map(() => false);
  for (let at = 0; at < wav.frames; at += PIECE) {
    const length = Math.min(PIECE, wav.frames - at);
    const from = wav.dataStart + at * wav.align;
    const bytes = new Uint8Array(await file.slice(from, from + length * wav.align).arrayBuffer());
    tracks.forEach(({ channel }, i) => {
      const mono = new Uint8Array(length * 3);
      let any = 0;
      for (let f = 0, o = channel * 3; f < length; f++, o += wav.align) {
        any |= (mono[3 * f] = bytes[o]!) | (mono[3 * f + 1] = bytes[o + 1]!) | (mono[3 * f + 2] = bytes[o + 2]!);
      }
      if (any) heard[i] = true;
      parts[i]!.push(new Blob([mono]));
    });
    progress(at / wav.frames);
  }
  const { head, tail } = waveParts({ channels: 1, frames: wav.frames });
  return tracks.flatMap((track, i) => (heard[i] ? [{ track, wav: new Blob([head, ...parts[i]!, tail], { type: 'audio/wav' }) }] : []));
}
