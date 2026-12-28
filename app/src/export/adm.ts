// The Audio Definition Model (ITU-R BS.2076) of a song, shaped as the Dolby Atmos Master ADM
// Profile has it, which is what distributors' tools read: one 7.1.2 bed, then one object for
// every channel of every sound, with cartesian positions.

/** Where an object is from `frame` until the next block. Degrees, anticlockwise and upwards. */import type { Boxed, Zone } from '../audio/engine.ts';

export interface Block {
  frame: number;
  azimuth: number;
  elevation: number;
  /** ADM's X, Y and Z, for a sound placed in the room (Standard mode). */
  at?: [number, number, number];
}

export interface AdmObject {
  name: string;
  /** One list of blocks for each of its channels. */
  channels: Block[][];
  /** Its size, snap and zones, when placed in the room. */
  box?: Boxed;
}

/** The profile takes this many objects beside the bed, 128 tracks in all. */
export const MOST_OBJECTS = 118;

/** The bed's channels: speaker label, channel name and place in the unit cube, in file order. */
const BED: [string, string, number, number, number][] = [
  ['RC_L', 'RoomCentricLeft', -1, 1, 0],
  ['RC_R', 'RoomCentricRight', 1, 1, 0],
  ['RC_C', 'RoomCentricCenter', 0, 1, 0],
  ['RC_LFE', 'RoomCentricLFE', -1, 1, -1],
  ['RC_Lss', 'RoomCentricLeftSideSurround', -1, 0, 0],
  ['RC_Rss', 'RoomCentricRightSideSurround', 1, 0, 0],
  ['RC_Lrs', 'RoomCentricLeftRearSurround', -1, -1, 0],
  ['RC_Rrs', 'RoomCentricRightRearSurround', 1, -1, 0],
  ['RC_Lts', 'RoomCentricLeftTopSurround', -1, 0, 1],
  ['RC_Rts', 'RoomCentricRightTopSurround', 1, 0, 1],
];
export const BED_CHANNELS = BED.length;

/** The corners of the floor, going clockwise from straight ahead. */
const FLOOR: [azimuth: number, x: number, y: number][] = [[0, 0, 1], [-30, 1, 1], [-110, 1, -1], [110, -1, -1], [30, -1, 1]];
const rad = (degrees: number) => (degrees * Math.PI) / 180;

/** A direction as a point of the cube, as BS.2127 section 10 converts it. */
export function cartesian(azimuth: number, elevation: number): [number, number, number] {
  let z: number;
  let reach = 1;
  if (Math.abs(elevation) > 30) {
    z = Math.sign(elevation);
    reach = Math.tan(rad(90 - (45 + (45 * (Math.abs(elevation) - 30)) / 60)));
  } else {
    z = Math.tan(rad(1.5 * elevation));
  }
  const clockwise = (from: number, to: number) => (((from - to) % 360) + 360) % 360;
  const i = FLOOR.findIndex(([left], k) => clockwise(left, azimuth) <= clockwise(left, FLOOR[(k + 1) % FLOOR.length]![0]));
  const [left, lx, ly] = FLOOR[i]!;
  const [right, rx, ry] = FLOOR[(i + 1) % FLOOR.length]!;
  const half = clockwise(left, right) / 2;
  // Degrees right of the middle of the two corners.
  const off = half - clockwise(azimuth, right);
  const share = 0.5 + (0.5 * Math.tan(rad(off))) / Math.tan(rad(half));
  const p = Math.atan2(share, 1 - share) / (Math.PI / 2);
  const clamp = (v: number) => Math.max(-1, Math.min(1, v));
  return [clamp(reach * (lx + (rx - lx) * p)), clamp(reach * (ly + (ry - ly) * p)), clamp(z)];
}

/** A point of the cube as a direction and a distance: `cartesian` the other way. */
export function polar(x: number, y: number, z: number): { azimuth: number; elevation: number; distance: number } {
  const clockwise = (from: number, to: number) => (((from - to) % 360) + 360) % 360;
  let azimuth = 0;
  // How far out towards the walls the point is, 1 on them.
  let reach = 0;
  for (let i = 0; i < FLOOR.length; i++) {
    const [left, lx, ly] = FLOOR[i]!;
    const [right, rx, ry] = FLOOR[(i + 1) % FLOOR.length]!;
    const det = lx * ry - rx * ly;
    const a = (x * ry - rx * y) / det;
    const b = (lx * y - x * ly) / det;
    if (a < -1e-9 || b < -1e-9 || a + b < 1e-9) continue;
    const p = Math.max(0, b / (a + b));
    const share = Math.sin((p * Math.PI) / 2) / (Math.sin((p * Math.PI) / 2) + Math.cos((p * Math.PI) / 2));
    const half = clockwise(left, right) / 2;
    const off = (Math.atan((2 * share - 1) * Math.tan(rad(half))) * 180) / Math.PI;
    azimuth = ((((right + half - off + 180) % 360) + 360) % 360) - 180;
    reach = a + b;
    break;
  }
  const up = (Math.atan2(Math.abs(z), reach) * 180) / Math.PI;
  const elevation = Math.sign(z) * (up <= 45 ? up / 1.5 : 30 + ((up - 45) * 60) / 45);
  // The cube has no distance of its own: the walls, floor and ceiling are a metre away.
  return { azimuth: Math.round(azimuth * 1000) / 1000, elevation: Math.round(elevation * 1000) / 1000, distance: Math.max(reach, Math.abs(z)) || 1 };
}

const hex = (n: number, digits: number) => n.toString(16).padStart(digits, '0');
const escape = (s: string) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

function time(frame: number): string {
  const s = frame / 48000;
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(Math.floor(s / 3600))}:${two(Math.floor(s / 60) % 60)}:${(s % 60).toFixed(5).padStart(8, '0')}`;
}

const place = (x: number, y: number, z: number) =>
  `<position coordinate="X">${x.toFixed(10)}</position><position coordinate="Y">${y.toFixed(10)}</position><position coordinate="Z">${z.toFixed(10)}</position>`;

/** The boxes of the room a zone setting shuts out, as BS.2076 writes them: min and max of X, Y and Z. */
const SHUT: Record<Zone, number[][]> = {
  all: [],
  'no-back': [[-1, 1, -1, -1, -1, 1]],
  'no-sides': [[-1, -1, -0.999, 0.999, -1, 1], [1, 1, -0.999, 0.999, -1, 1]],
  screen: [[-1, 1, -1, 0.999, -1, 1]],
  surround: [[-1, 1, 0.999, 1, -1, 1]],
  'no-heights': [[-1, 1, -1, 1, 0.001, 1]],
};

/** What a block says of a sound beside its place. */
function beside(box: AdmObject['box']): { before: string; after: string } {
  if (!box) return { before: '', after: '' };
  const size = box.size > 0 ? ['width', 'height', 'depth'].map((n) => `<${n}>${box.size.toFixed(6)}</${n}>`).join('') : '';
  const zones = SHUT[box.zones].map(([x0, x1, y0, y1, z0, z1]) =>
    `<zone minX="${x0}" maxX="${x1}" minY="${y0}" maxY="${y1}" minZ="${z0}" maxZ="${z1}">${box.zones}</zone>`).join('');
  return { before: size, after: `${box.snap ? '<channelLock>1</channelLock>' : ''}${zones ? `<zoneExclusion>${zones}</zoneExclusion>` : ''}` };
}

/** The XML and the chna table. The file's tracks are the bed's ten, then the objects'. */
export function adm(name: string, frames: number, objects: readonly AdmObject[]): { axml: string; chna: Uint8Array } {
  const mono = objects.flatMap((o) =>
    o.channels.map((blocks, c) => ({ name: o.channels.length > 1 ? `${o.name} ${c ? 'right' : 'left'}` : o.name, blocks, box: o.box })),
  );
  if (mono.length > MOST_OBJECTS) throw new Error(`ADM takes ${MOST_OBJECTS} object channels and this song has ${mono.length}: make some sounds mono or mute them`);

  const tracks: [track: string, pack: string][] = [];
  const xml: string[] = [];
  const objectIds = ['AO_1001'];
  const uid = (i: number) => `ATU_${hex(i + 1, 8)}`;
  const trackUids = (from: number, count: number) => Array.from({ length: count }, (_, i) => `<audioTrackUIDRef>${uid(from + i)}</audioTrackUIDRef>`).join('');
  const object = (id: string, title: string, pack: string, from: number, count: number) =>
    `<audioObject audioObjectID="${id}" audioObjectName="${title}" start="${time(0)}" duration="${time(frames)}"><audioPackFormatIDRef>${pack}</audioPackFormatIDRef>${trackUids(from, count)}</audioObject>`;
  const pack = (id: string, title: string, type: [string, string], channels: string[]) =>
    `<audioPackFormat audioPackFormatID="${id}" audioPackFormatName="${title}" typeLabel="${type[0]}" typeDefinition="${type[1]}">${channels.map((c) => `<audioChannelFormatIDRef>${c}</audioChannelFormatIDRef>`).join('')}</audioPackFormat>`;
  /** A channel with its stream and track formats. */
  const channel = (id: string, title: string, type: [string, string], packId: string, blocks: string[]) => {
    tracks.push([`AT_${id}_01`, packId]);
    xml.push(
      `<audioChannelFormat audioChannelFormatID="AC_${id}" audioChannelFormatName="${title}" typeLabel="${type[0]}" typeDefinition="${type[1]}">${blocks.join('')}</audioChannelFormat>`,
      `<audioStreamFormat audioStreamFormatID="AS_${id}" audioStreamFormatName="PCM_${title}" formatLabel="0001" formatDefinition="PCM"><audioChannelFormatIDRef>AC_${id}</audioChannelFormatIDRef><audioTrackFormatIDRef>AT_${id}_01</audioTrackFormatIDRef></audioStreamFormat>`,
      `<audioTrackFormat audioTrackFormatID="AT_${id}_01" audioTrackFormatName="PCM_${title}" formatLabel="0001" formatDefinition="PCM"><audioStreamFormatIDRef>AS_${id}</audioStreamFormatIDRef></audioTrackFormat>`,
    );
  };

  const BEDS: [string, string] = ['0001', 'DirectSpeakers'];
  const OBJECTS: [string, string] = ['0003', 'Objects'];
  const bed = BED.map(([label, title, x, y, z], i) => {
    const id = `0001${hex(0x1001 + i, 4)}`;
    channel(id, title, BEDS, 'AP_00011001', [
      `<audioBlockFormat audioBlockFormatID="AB_${id}_00000001"><speakerLabel>${label}</speakerLabel>${place(x, y, z)}<cartesian>1</cartesian></audioBlockFormat>`,
    ]);
    return `AC_${id}`;
  });
  xml.push(pack('AP_00011001', 'Bed', BEDS, bed), object('AO_1001', 'Bed', 'AP_00011001', 0, BED.length));

  mono.forEach((o, i) => {
    const id = `0003${hex(0x1001 + BED.length + i, 4)}`;
    const packId = `AP_0003${hex(0x1002 + i, 4)}`;
    const objectId = `AO_${hex(0x100b + i, 4)}`;
    const title = escape(o.name);
    const extra = beside(o.box);
    const blocks = o.blocks.map((b, n) => {
      const next = o.blocks[n + 1]?.frame ?? frames;
      // The profile moves a block to its place in 5.208 ms (250 samples) and holds it there.
      return `<audioBlockFormat audioBlockFormatID="AB_${id}_${hex(n + 1, 8)}" rtime="${time(b.frame)}" duration="${time(next - b.frame)}">` +
        `${place(...(b.at ?? cartesian(b.azimuth, b.elevation)))}${extra.before}<cartesian>1</cartesian>${extra.after}` +
        `<jumpPosition interpolationLength="${n ? '0.005208' : '0'}">1</jumpPosition></audioBlockFormat>`;
    });
    channel(id, title, OBJECTS, packId, blocks);
    xml.push(pack(packId, title, OBJECTS, [`AC_${id}`]), object(objectId, title, packId, BED.length + i, 1));
    objectIds.push(objectId);
  });

  tracks.forEach(([track, packId], i) => {
    xml.push(`<audioTrackUID UID="${uid(i)}" sampleRate="48000" bitDepth="24"><audioTrackFormatIDRef>${track}</audioTrackFormatIDRef><audioPackFormatIDRef>${packId}</audioPackFormatIDRef></audioTrackUID>`);
  });
  xml.unshift(
    `<audioProgramme audioProgrammeID="APR_1001" audioProgrammeName="${escape(name)}" start="${time(0)}" end="${time(frames)}"><audioContentIDRef>ACO_1001</audioContentIDRef></audioProgramme>`,
    `<audioContent audioContentID="ACO_1001" audioContentName="Atmos_Master_Content">${objectIds.map((id) => `<audioObjectIDRef>${id}</audioObjectIDRef>`).join('')}<dialogue mixedContentKind="0">2</dialogue></audioContent>`,
  );
  const axml =
    `<?xml version="1.0" encoding="UTF-8"?>\n<ebuCoreMain xmlns="urn:ebu:metadata-schema:ebuCore_2016"><coreMetadata><format><audioFormatExtended version="ITU-R_BS.2076-2">` +
    `${xml.join('\n')}</audioFormatExtended></format></coreMetadata></ebuCoreMain>\n`;

  const chna = new Uint8Array(4 + 40 * tracks.length);
  const view = new DataView(chna.buffer);
  view.setUint16(0, tracks.length, true);
  view.setUint16(2, tracks.length, true);
  const put = (at: number, s: string) => chna.set(Uint8Array.from(s, (c) => c.charCodeAt(0)), at);
  tracks.forEach(([track, packId], i) => {
    const at = 4 + 40 * i;
    view.setUint16(at, i + 1, true);
    put(at + 2, uid(i));
    put(at + 14, track);
    put(at + 28, packId);
  });
  return { axml, chna };
}
