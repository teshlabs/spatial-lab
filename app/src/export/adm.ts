// The Audio Definition Model (ITU-R BS.2076) of a song, shaped as the Dolby Atmos Master ADM
// Profile has it, which is what distributors' tools read: one 7.1.2 bed, then one object for
// every channel of every sound, with cartesian positions.

/** Where an object is from `frame` until the next block. Degrees, anticlockwise and upwards. */
export interface Block {
  frame: number;
  azimuth: number;
  elevation: number;
}

export interface AdmObject {
  name: string;
  /** One list of blocks for each of its channels. */
  channels: Block[][];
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

const hex = (n: number, digits: number) => n.toString(16).padStart(digits, '0');
const escape = (s: string) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

function time(frame: number): string {
  const s = frame / 48000;
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(Math.floor(s / 3600))}:${two(Math.floor(s / 60) % 60)}:${(s % 60).toFixed(5).padStart(8, '0')}`;
}

const place = (x: number, y: number, z: number) =>
  `<position coordinate="X">${x.toFixed(10)}</position><position coordinate="Y">${y.toFixed(10)}</position><position coordinate="Z">${z.toFixed(10)}</position>`;

/** The XML and the chna table. The file's tracks are the bed's ten, then the objects'. */
export function adm(name: string, frames: number, objects: readonly AdmObject[]): { axml: string; chna: Uint8Array } {
  const mono = objects.flatMap((o) =>
    o.channels.map((blocks, c) => ({ name: o.channels.length > 1 ? `${o.name} ${c ? 'right' : 'left'}` : o.name, blocks })),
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
    const blocks = o.blocks.map((b, n) => {
      const next = o.blocks[n + 1]?.frame ?? frames;
      // The profile moves a block to its place in 5.208 ms (250 samples) and holds it there.
      return `<audioBlockFormat audioBlockFormatID="AB_${id}_${hex(n + 1, 8)}" rtime="${time(b.frame)}" duration="${time(next - b.frame)}">` +
        `${place(...cartesian(b.azimuth, b.elevation))}<cartesian>1</cartesian><jumpPosition interpolationLength="${n ? '0.005208' : '0'}">1</jumpPosition></audioBlockFormat>`;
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
