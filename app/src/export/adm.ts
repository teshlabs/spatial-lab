// The Audio Definition Model of ITU-R BS.2076 for a song: a 4+7+0 bed, taken from the common
// definitions of BS.2094, and one object for every sound, moving as it did.

/** Where an object is from one frame to the next block's. Degrees, anticlockwise and upwards. */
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

const BED = ['00010001', '00010002', '00010003', '00010004', '0001000a', '0001000b', '0001001c', '0001001d', '00010022', '00010023', '0001001e', '0001001f'];

const hex = (n: number, digits: number) => n.toString(16).padStart(digits, '0');
const escape = (s: string) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

function time(frame: number): string {
  const s = frame / 48000;
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(Math.floor(s / 3600))}:${two(Math.floor(s / 60) % 60)}:${(s % 60).toFixed(5).padStart(8, '0')}`;
}

/** The XML and the chna table. The file's tracks are the bed's twelve, then each object's. */
export function adm(name: string, frames: number, objects: readonly AdmObject[]): { axml: string; chna: Uint8Array } {
  const tracks: [string, string][] = BED.map((id) => [`AT_${id}_01`, 'AP_00010017']);
  const uid = (i: number) => `ATU_${hex(i + 1, 8)}`;
  const refs = (from: number, count: number) => Array.from({ length: count }, (_, i) => `<audioTrackUIDRef>${uid(from + i)}</audioTrackUIDRef>`).join('');
  const contents = ['<audioContentIDRef>ACO_1001</audioContentIDRef>'];
  const xml: string[] = [
    `<audioContent audioContentID="ACO_1001" audioContentName="Bed"><audioObjectIDRef>AO_1001</audioObjectIDRef></audioContent>`,
    `<audioObject audioObjectID="AO_1001" audioObjectName="Bed"><audioPackFormatIDRef>AP_00010017</audioPackFormatIDRef>${refs(0, BED.length)}</audioObject>`,
  ];
  let channel = 0x1000;
  objects.forEach((object, o) => {
    const n = hex(0x1002 + o, 4);
    const pack = `AP_0003${hex(0x1001 + o, 4)}`;
    contents.push(`<audioContentIDRef>ACO_${n}</audioContentIDRef>`);
    const first = tracks.length;
    const ids: string[] = [];
    object.channels.forEach((blocks, c) => {
      const id = hex(++channel, 4);
      ids.push(`AC_0003${id}`);
      tracks.push([`AT_0003${id}_01`, pack]);
      const label = escape(object.channels.length > 1 ? `${object.name} ${c ? 'right' : 'left'}` : object.name);
      const body = blocks.map((b, i) => {
        const next = blocks[i + 1]?.frame ?? frames;
        return `<audioBlockFormat audioBlockFormatID="AB_0003${id}_${hex(i + 1, 8)}" rtime="${time(b.frame)}" duration="${time(next - b.frame)}">` +
          `<position coordinate="azimuth">${b.azimuth.toFixed(2)}</position><position coordinate="elevation">${b.elevation.toFixed(2)}</position>` +
          `<position coordinate="distance">1.0</position></audioBlockFormat>`;
      });
      xml.push(
        `<audioChannelFormat audioChannelFormatID="AC_0003${id}" audioChannelFormatName="${label}" typeLabel="0003" typeDefinition="Objects">${body.join('')}</audioChannelFormat>`,
        `<audioStreamFormat audioStreamFormatID="AS_0003${id}" audioStreamFormatName="PCM_${label}" formatLabel="0001" formatDefinition="PCM"><audioChannelFormatIDRef>AC_0003${id}</audioChannelFormatIDRef><audioTrackFormatIDRef>AT_0003${id}_01</audioTrackFormatIDRef></audioStreamFormat>`,
        `<audioTrackFormat audioTrackFormatID="AT_0003${id}_01" audioTrackFormatName="PCM_${label}" formatLabel="0001" formatDefinition="PCM"><audioStreamFormatIDRef>AS_0003${id}</audioStreamFormatIDRef></audioTrackFormat>`,
      );
    });
    xml.push(
      `<audioContent audioContentID="ACO_${n}" audioContentName="${escape(object.name)}"><audioObjectIDRef>AO_${n}</audioObjectIDRef></audioContent>`,
      `<audioObject audioObjectID="AO_${n}" audioObjectName="${escape(object.name)}"><audioPackFormatIDRef>${pack}</audioPackFormatIDRef>${refs(first, object.channels.length)}</audioObject>`,
      `<audioPackFormat audioPackFormatID="${pack}" audioPackFormatName="${escape(object.name)}" typeLabel="0003" typeDefinition="Objects">${ids.map((id) => `<audioChannelFormatIDRef>${id}</audioChannelFormatIDRef>`).join('')}</audioPackFormat>`,
    );
  });
  tracks.forEach(([track, pack], i) => {
    xml.push(`<audioTrackUID UID="${uid(i)}" sampleRate="48000" bitDepth="24"><audioTrackFormatIDRef>${track}</audioTrackFormatIDRef><audioPackFormatIDRef>${pack}</audioPackFormatIDRef></audioTrackUID>`);
  });
  xml.unshift(
    `<audioProgramme audioProgrammeID="APR_1001" audioProgrammeName="${escape(name)}" start="00:00:00.00000" end="${time(frames)}">${contents.join('')}</audioProgramme>`,
  );
  const axml =
    `<?xml version="1.0" encoding="UTF-8"?>\n<ebuCoreMain xmlns="urn:ebu:metadata-schema:ebuCore_2016"><coreMetadata><format><audioFormatExtended version="ITU-R_BS.2076-2">` +
    `${xml.join('\n')}</audioFormatExtended></format></coreMetadata></ebuCoreMain>\n`;

  const chna = new Uint8Array(4 + 40 * tracks.length);
  const view = new DataView(chna.buffer);
  view.setUint16(0, tracks.length, true);
  view.setUint16(2, tracks.length, true);
  const put = (at: number, s: string) => chna.set(Uint8Array.from(s, (c) => c.charCodeAt(0)), at);
  tracks.forEach(([track, pack], i) => {
    const at = 4 + 40 * i;
    view.setUint16(at, i + 1, true);
    put(at + 2, uid(i));
    put(at + 14, track);
    put(at + 28, pack);
  });
  return { axml, chna };
}
