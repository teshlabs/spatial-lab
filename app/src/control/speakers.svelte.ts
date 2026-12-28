// Playing to real loudspeakers through a multichannel USB or HDMI output (the Android app).
import type { Layout } from '../audio/engine.ts';
import { bridge } from '../native/device.ts';
import { SETUPS } from '../setups.ts';
import { app, listenAs, player } from '../state.svelte.ts';
import { trimsOf, type Output, type SpeakerTrim } from './speaker-out.ts';

export const room = $state({
  /** The output in use, or null while the phone plays as usual. */
  on: null as Output | null,
  found: [] as Output[],
  layout: '7.1.4' as Layout,
  trims: [] as SpeakerTrim[],
  /** The speaker playing noise, or -1. */
  checking: -1,
  problem: '',
});

export const canFeed = () => !!bridge()?.setOutput;

export function look(): void {
  room.found = JSON.parse(bridge()?.outputs?.() ?? '[]') as Output[];
}

/** The setup that will be played: the one being listened to, or 7.1.4 for headphones. */
export function setupToPlay(): Layout {
  const heard = app.listenAs ?? app.project!.layout;
  return heard === 'free' || heard === 'stereo' ? '7.1.4' : heard;
}

export function play(output: Output): void {
  const layout = setupToPlay();
  const needed = SETUPS[layout].channels;
  room.problem = '';
  if (output.channels < needed) {
    room.problem = `${output.name} has ${output.channels} channels, and ${SETUPS[layout].name} needs ${needed}. Listen as a smaller setup.`;
    return;
  }
  const got = bridge()!.setOutput!(output.id, needed);
  if (got < needed) {
    bridge()!.setOutput!(0, 2);
    room.problem = `The phone would open ${output.name} with ${got} channels, not ${needed}.`;
    return;
  }
  if ((app.listenAs ?? app.project!.layout) !== layout) listenAs(layout);
  room.on = output;
  room.layout = layout;
  room.trims = trimsOf(localStorage.getItem('speakers'), layout, needed);
  player.outputs(needed);
  room.trims.forEach((trim, i) => player.speakerTrim(i, $state.snapshot(trim)));
}

export function stop(): void {
  check(-1);
  if (!room.on) return;
  room.on = null;
  player.outputs(2);
  bridge()?.setOutput?.(0, 2);
}

export function check(channel: number): void {
  room.checking = channel;
  player.speakerCheck(channel);
}

export function trim(channel: number, change: Partial<SpeakerTrim>): void {
  const next = { ...room.trims[channel]!, ...change };
  room.trims[channel] = next;
  player.speakerTrim(channel, $state.snapshot(next));
  const kept = JSON.parse(localStorage.getItem('speakers') ?? '{}') as Record<string, SpeakerTrim[]>;
  kept[room.layout] = $state.snapshot(room.trims);
  localStorage.setItem('speakers', JSON.stringify(kept));
}
