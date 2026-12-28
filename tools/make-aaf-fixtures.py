#!/usr/bin/env python3
"""Writes the AAF files app/test/aaf.test.ts reads, with pyaaf2 (MIT; pip install pyaaf2==1.7.1),
so that the reader is tested against another implementation's idea of the format."""
import gzip, math, os, struct, sys, tempfile, uuid, wave

import aaf2

OUT = sys.argv[1] if len(sys.argv) > 1 else 'app/test/fixtures'


def make(name, sector_size):
    folder = tempfile.mkdtemp()
    sound = os.path.join(folder, 'hit.wav')
    with wave.open(sound, 'wb') as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(48000)
        w.writeframes(b''.join(struct.pack('<h', int(8000 * math.sin(2 * math.pi * 220 * i / 48000))) for i in range(48000)))
    target = os.path.join(folder, name)
    with aaf2.open(target, 'w', sector_size=sector_size) as f:
        mix = f.create.CompositionMob('Tune')
        mix.usage = 'Usage_TopLevel'
        f.content.mobs.append(mix)

        held = f.create.MasterMob('Talking drum')
        f.content.mobs.append(held)
        held_slot = held.import_audio_essence(sound, edit_rate=48000)

        # A master whose audio is a file beside the AAF.
        source = f.create.SourceMob('shaker.wav')
        description = f.create.PCMDescriptor()
        for key, value in [('SampleRate', '48000/1'), ('AudioSamplingRate', '48000/1'), ('Channels', 1),
                           ('QuantizationBits', 16), ('BlockAlign', 2), ('AverageBPS', 96000), ('Length', 48000)]:
            description[key].value = value
        locator = f.create.NetworkLocator()
        locator['URLString'].value = 'file:///C%3A/Session/Audio%20Files/shaker%20loop.wav'
        description['Locator'].append(locator)
        source.descriptor = description
        source.create_timeline_slot(edit_rate=48000).segment = f.create.SourceClip(length=48000, media_kind='sound')
        outside = f.create.MasterMob('Shaker')
        outside_slot = outside.create_timeline_slot(edit_rate=48000)
        outside_slot.segment = source.create_source_clip(slot_id=1, start=0, length=48000, media_kind='sound')
        f.content.mobs.append(source)
        f.content.mobs.append(outside)

        def clip(master, slot, start, length):
            return master.create_source_clip(slot_id=slot.slot_id, start=start, length=length, media_kind='sound')

        first = mix.create_sound_slot(edit_rate=48000)
        first.name = 'Drum'
        operation = f.create.OperationDef(uuid.UUID('9d2ea894-0968-11d3-8a38-0050040ef7d2'), 'Mono Audio Gain')
        operation.media_kind = 'sound'
        operation['NumberInputs'].value = 1
        f.dictionary.register_def(operation)
        dissolve = f.create.OperationGroup(operation, length=4800, media_kind='sound')
        gain = f.create.OperationGroup(operation, length=12000, media_kind='sound')
        gain.segments.append(clip(held, held_slot, 0, 12000))
        transition = f.create.Transition('sound', 4800)
        transition['OperationGroup'].value = dissolve
        transition['CutPoint'].value = 2400
        first.segment.components.extend([
            f.create.Filler('sound', 48000), clip(held, held_slot, 24000, 24000), transition,
            clip(held, held_slot, 0, 24000), f.create.Filler('sound', 100), gain,
        ])
        second = mix.create_sound_slot(edit_rate=25)
        second.name = 'Shaker'
        second.segment.components.extend([f.create.Filler('sound', 50), clip(outside, outside_slot, 0, 25)])

    with open(target, 'rb') as whole, open(os.path.join(OUT, name + '.gz'), 'wb') as out:
        out.write(gzip.compress(whole.read(), 9, mtime=0))


make('mix-4096.aaf', 4096)
make('mix-512.aaf', 512)
