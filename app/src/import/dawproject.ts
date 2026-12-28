// DAWproject (github.com/bitwig/dawproject, MIT): a ZIP of project.xml and its audio. Audio tracks
// come over with their clips, level, pan, mute, the tempo, the meter and the markers.
import { parse, type Node } from '../export/adm-read.ts';
import { gainDb, type Foreign, type ForeignClip, type ForeignTrack } from './foreign.ts';
import { readZip } from './zip-read.ts';

const all = (node: Node, tag: string, into: Node[] = []): Node[] => {
  for (const child of node.inside) {
    if (child.tag === tag) into.push(child);
    all(child, tag, into);
  }
  return into;
};
const one = (node: Node, tag: string) => node.inside.find((c) => c.tag === tag);
const number = (node: Node | undefined, at: string, otherwise: number) => {
  const v = Number(node?.at[at]);
  return node?.at[at] !== undefined && Number.isFinite(v) ? v : otherwise;
};

type Unit = 'beats' | 'seconds';

export async function readDawproject(file: Blob, name: string): Promise<Foreign> {
  const zip = await readZip(file);
  const entry = zip.get('project.xml');
  if (!entry) throw new Error('not a DAWproject file');
  const root = one(parse(await (await entry.read()).text()), 'Project');
  if (!root) throw new Error('not a DAWproject file');

  const left = new Set<string>();
  const transport = one(root, 'Transport');
  const tempo = transport && one(transport, 'Tempo');
  const meter = transport && one(transport, 'TimeSignature');
  const bpm = number(tempo, 'value', 0) || null;
  const seconds = (value: number, unit: Unit) => (unit === 'beats' ? (value * 60) / (bpm ?? 120) : value);
  const unitOf = (node: Node, at: string, otherwise: Unit) => (node.at[at] as Unit | undefined) ?? otherwise;

  const tracks = new Map<string, ForeignTrack>();
  const structure = one(root, 'Structure');
  for (const track of structure ? all(structure, 'Track') : []) {
    const channel = one(track, 'Channel');
    if (channel?.at.role === 'master') continue;
    const value = (tag: string, otherwise: number) => number(channel && one(channel, tag), 'value', otherwise);
    const mute = channel && one(channel, 'Mute');
    tracks.set(track.at.id!, {
      name: track.at.name || `Track ${tracks.size + 1}`,
      gainDb: gainDb(value('Volume', 1)),
      mute: mute?.at.value === 'true',
      pan: Math.max(-1, Math.min(1, value('Pan', 0.5) * 2 - 1)),
      clips: [],
    });
    if (channel && one(channel, 'Sends')) left.add('Sends were not carried over.');
    if (channel && one(channel, 'Devices')) left.add('Plugins and devices were not carried over.');
    if (all(track, 'Track').length) left.add('Group tracks were not carried over; the tracks in them were.');
  }

  const files = new Map<string, Blob>();
  async function audioOf(audio: Node): Promise<string | null> {
    const ref = one(audio, 'File');
    const path = ref?.at.path ?? '';
    const found = zip.get(path);
    if (!found || ref?.at.external === 'true') {
      left.add(`Audio kept outside the project file was not carried over: ${path || 'a clip with no file'}.`);
      return null;
    }
    if (!files.has(path)) files.set(path, await found.read());
    return path;
  }

  /**
   * The audio inside a clip. The clip shows its content from `from` for `length` seconds, starting
   * at `at` in the song.
   */
  async function clip(node: Node, track: ForeignTrack, unit: Unit, base: number, window: [number, number]): Promise<void> {
    if (node.at.enable === 'false') return void left.add('Muted clips were left out.');
    if (node.at.reference !== undefined) return void left.add('Clips that only repeat another clip were not carried over.');
    const start = base + seconds(number(node, 'time', 0), unit);
    const inside = unitOf(node, 'contentTimeUnit', unit);
    const from = seconds(number(node, 'playStart', 0), inside);
    // Without a duration, the clip ends where its content stops.
    const length = node.at.duration !== undefined ? seconds(number(node, 'duration', 0), unit) : seconds(number(node, 'playStop', 0), inside) - from;
    const fades = unitOf(node, 'fadeTimeUnit', unit);
    if (node.at.loopStart !== undefined || node.at.loopEnd !== undefined) left.add('Looped clips play once through.');
    const begin = Math.max(start, window[0]);
    const end = Math.min(start + length, window[1]);
    if (end <= begin) return;
    // Where song time `start` falls in the content.
    const into = from + (begin - start);
    const nested = one(node, 'Clips');
    if (nested) {
      const own = unitOf(nested, 'timeUnit', inside);
      for (const child of nested.inside.filter((c) => c.tag === 'Clip')) await clip(child, track, own, start - from, [begin, end]);
      return;
    }
    const warps = one(node, 'Warps');
    const audio = warps ? one(warps, 'Audio') : one(node, 'Audio');
    if (!audio) {
      if (one(node, 'Notes')) left.add('Note clips were not carried over.');
      return;
    }
    let offset = into;
    if (warps) {
      // A warp pins a time of the clip to a time of the audio. Where the two run at one speed,
      // the clip is the audio as it is; anything else is stretched, which is not carried.
      const points = warps.inside
        .filter((c) => c.tag === 'Warp')
        .map((w) => [seconds(number(w, 'time', 0), unitOf(warps, 'timeUnit', inside)), seconds(number(w, 'contentTime', 0), unitOf(warps, 'contentTimeUnit', 'seconds'))] as const);
      const [first, last] = [points[0], points.at(-1)];
      if (first && last && last[0] > first[0]) {
        const speed = (last[1] - first[1]) / (last[0] - first[0]);
        if (Math.abs(speed - 1) > 0.005 || points.length > 2) left.add('Time-stretched clips play at their own speed.');
        offset = first[1] + (into - first[0]) * speed;
      }
    }
    const path = await audioOf(audio);
    if (!path) return;
    const made: ForeignClip = {
      file: path,
      start: begin,
      offset: Math.max(0, offset),
      length: end - begin,
      gainDb: 0,
      fadeIn: seconds(number(node, 'fadeInTime', 0), fades),
      fadeOut: seconds(number(node, 'fadeOutTime', 0), fades),
    };
    track.clips.push(made);
  }

  const arrangement = one(root, 'Arrangement');
  const lanes = arrangement && one(arrangement, 'Lanes');
  async function walk(node: Node, unit: Unit, track: ForeignTrack | undefined): Promise<void> {
    const own = unitOf(node, 'timeUnit', unit);
    const current = (node.at.track && tracks.get(node.at.track)) || track;
    for (const child of node.inside) {
      if (child.tag === 'Lanes') await walk(child, own, current);
      else if (child.tag === 'Points') left.add('Automation was not carried over.');
      else if (child.tag === 'Audio' || child.tag === 'Warps') left.add('Audio laid on a track without a clip was not carried over.');
      else if (child.tag === 'Clips') {
        const on = (child.at.track && tracks.get(child.at.track)) || current;
        if (!on) continue;
        const inner = unitOf(child, 'timeUnit', own);
        for (const c of child.inside.filter((x) => x.tag === 'Clip')) await clip(c, on, inner, 0, [0, Infinity]);
      }
    }
  }
  if (lanes) await walk(lanes, unitOf(lanes, 'timeUnit', 'beats'), undefined);
  if (arrangement && one(arrangement, 'TempoAutomation')) left.add('Tempo changes were not carried over; the first tempo was.');
  const markers = arrangement && one(arrangement, 'Markers');
  if (one(root, 'Scenes')?.inside.length) left.add('The clip launcher’s scenes were not carried over.');

  return {
    name,
    bpm,
    beats: number(meter, 'numerator', 4),
    unit: number(meter, 'denominator', 4),
    tracks: [...tracks.values()].filter((t) => t.clips.length),
    markers: (markers?.inside ?? []).filter((m) => m.tag === 'Marker').map((m) => ({
      name: m.at.name || 'Marker',
      start: seconds(number(m, 'time', 0), unitOf(markers!, 'timeUnit', unitOf(arrangement!, 'timeUnit', lanes ? unitOf(lanes, 'timeUnit', 'beats') : 'beats'))),
    })),
    files,
    left: [...left],
  };
}
