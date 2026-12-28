import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readDawproject } from '../src/import/dawproject.ts';
import { zipped } from './zipped.ts';

// 120 beats a minute, so a beat is half a second. The layout follows the format's own example:
// a clip holding clips, and audio given through warps.
const XML = `<?xml version="1.0" encoding="UTF-8"?>
<Project version="1.0">
  <Transport><Tempo unit="bpm" value="120.0"/><TimeSignature numerator="3" denominator="4"/></Transport>
  <Structure>
    <Track id="t1" name="Drums &amp; bass" contentType="audio"><Channel role="regular">
      <Mute value="false"/><Pan value="0.0" unit="normalized"/><Volume value="0.5" unit="linear"/>
      <Devices><ClapPlugin deviceName="x"/></Devices></Channel></Track>
    <Track id="t2" name="Keys" contentType="notes"><Channel role="regular"/></Track>
    <Track id="m" name="Master"><Channel role="master"/></Track>
  </Structure>
  <Arrangement>
    <Lanes timeUnit="beats">
      <Lanes track="t1"><Clips>
        <Clip time="4" duration="8" playStart="0" loopStart="0" loopEnd="4" fadeTimeUnit="seconds" fadeInTime="0.25" fadeOutTime="0">
          <Clips><Clip time="2" duration="4" contentTimeUnit="seconds" playStart="1">
            <Audio channels="1" sampleRate="48000" duration="9"><File path="audio/a.wav"/></Audio>
          </Clip></Clips>
        </Clip>
        <Clip time="16" duration="4" enable="false"><Audio><File path="audio/a.wav"/></Audio></Clip>
        <Clip time="20" duration="4" playStart="0">
          <Warps timeUnit="beats" contentTimeUnit="seconds"><Audio><File path="audio/a.wav"/></Audio>
            <Warp time="0" contentTime="0"/><Warp time="4" contentTime="3"/></Warps>
        </Clip>
      </Clips><Points/></Lanes>
      <Lanes track="t2"><Clips><Clip time="0" duration="4"><Notes/></Clip></Clips></Lanes>
    </Lanes>
    <Markers><Marker time="8" name="Verse"/></Markers>
  </Arrangement>
</Project>`;

test('a DAWproject gives its audio tracks, and says what it left behind', async () => {
  const audio = Uint8Array.from({ length: 4000 }, (_, i) => i % 251);
  for (const deflate of [false, true]) {
    const file = zipped({ 'project.xml': new TextEncoder().encode(XML), 'audio/a.wav': audio }, deflate);
    const song = await readDawproject(file, 'Tune');
    assert.deepEqual([song.name, song.bpm, song.beats, song.unit], ['Tune', 120, 3, 4]);
    assert.equal(song.tracks.length, 1);
    const [drums] = song.tracks;
    assert.deepEqual([drums!.name, drums!.gainDb, drums!.pan, drums!.mute], ['Drums & bass', -6, -1, false]);
    const [first, stretched] = drums!.clips;
    assert.equal(drums!.clips.length, 2);
    // Two beats into the outer clip, itself at beat four; a second into the audio.
    assert.deepEqual([first!.start, first!.offset, first!.length], [3, 1, 2]);
    assert.deepEqual([stretched!.start, stretched!.offset, stretched!.length], [10, 0, 2]);
    assert.deepEqual(song.markers, [{ name: 'Verse', start: 4 }]);
    assert.deepEqual(new Uint8Array(await song.files.get('audio/a.wav')!.arrayBuffer()), audio);
    for (const word of ['Plugins', 'Looped', 'Muted clips', 'Time-stretched', 'Note clips', 'Automation']) {
      assert.ok(song.left.some((s) => s.includes(word)), word);
    }
  }
});

test('a file that is not a DAWproject is refused', async () => {
  await assert.rejects(readDawproject(new Blob(['RIFF']), 'x'), /not a ZIP/);
  await assert.rejects(readDawproject(zipped({ 'other.txt': new Uint8Array(3) }, false), 'x'), /not a DAWproject/);
});
