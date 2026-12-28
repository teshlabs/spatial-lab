// The phone check: one run that loads a generated song, renders it every way and plays it for a
// while, timing each and noting memory, temperature, the audio buffer and any gaps. It uses the
// app's own paths, so that what it times is what the person waits for.
import { bridge, read } from '../native/device.ts';
import { PIECE } from '../save/queue.ts';
import { app, close, createSong, edit, exportMore, exportSong, openSession, player, saveText, toggle, unmeasure } from '../state.svelte.ts';
import { sessionFile } from '../session/file.ts';
import { deleteProject } from '../storage/opfs.ts';
import type { More } from '../export/more.worker.ts';
import type { EncodeReply, EncodeRequest } from '../export/compressed.worker.ts';
import { checkSong, type CheckSong } from './song.ts';

export interface PhoneFigures {
  model: string;
  android: string;
  version: string;
  cores: number;
  totalMb: number;
  availableMb: number;
  appMb: number;
  /** Android's thermal status, 0 for none up to 6 for shutting down. */
  thermal: number;
  batteryC: number;
  stream: { open: boolean; mixGaps?: number; xruns?: number; bufferFrames?: number; burstFrames?: number; capacityFrames?: number; rate?: number; lowLatency?: boolean; audioBytes?: number };
}

export interface PhoneReport {
  check: 'Spatial Lab phone check';
  date: string;
  length: 'quick' | 'full';
  phone: Omit<PhoneFigures, 'stream' | 'availableMb' | 'appMb' | 'thermal' | 'batteryC'>;
  song: { stems: number; seconds: number; bytes: number };
  /** Until the song plays: by the app's own import, and the way it was done before it. */
  load: { seconds: number; oldSeconds?: number } | null;
  renders: { kind: string; seconds: number; bytes: number; error?: string }[];
  playback: {
    seconds: number;
    /** Times the song waited for audio from storage. */
    stalls: number;
    /** Times the stream to the headphones ran dry. */
    xruns: number;
    /** Times the mix fell behind what was mixed ahead. */
    mixGaps: number;
    averageBlockMs: number;
    slowBlockMs: number;
    bufferFrames: number;
    burstFrames: number;
    sampleRate: number;
    lowLatency: boolean;
    latencyMs: number;
    /** Audio the engine holds in memory for the song, in bytes. */
    audioBytes: number;
    /** The most the playback gave up to keep up, 0 for nothing. */
    stepDown: number;
  } | null;
  memory: { startAppMb: number; peakAppMb: number; startAvailableMb: number; lowestAvailableMb: number; peakPageHeapMb: number };
  temperature: { startC: number; peakC: number; endC: number; startThermal: number; peakThermal: number };
  problems: string[];
}

export const LENGTHS = {
  quick: { stems: 8, seconds: 10, play: 20 },
  full: { stems: 24, seconds: 30, play: 600 },
} as const;

const RENDERS: More[] = ['adm', 'speakers', 'ambisonics', 'iamf', 'stems'];
const BLOCK_MS = 128 / 48;

const figures = (): PhoneFigures => JSON.parse(bridge()!.phone()) as PhoneFigures;
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const heapMb = () => Math.round(((performance as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0) / 2 ** 20);
const round = (v: number, places = 1) => Math.round(v * 10 ** places) / 10 ** places;

export async function phoneCheck(length: 'quick' | 'full', say: (line: string) => void, stopped: () => boolean): Promise<PhoneReport> {
  const native = bridge()!;
  const plan = LENGTHS[length];
  const first = figures();
  const report: PhoneReport = {
    check: 'Spatial Lab phone check',
    date: new Date().toISOString(),
    length,
    phone: { model: first.model, android: first.android, version: first.version, cores: first.cores, totalMb: first.totalMb },
    song: { stems: plan.stems, seconds: plan.seconds, bytes: 0 },
    load: null,
    renders: [],
    playback: null,
    memory: { startAppMb: first.appMb, peakAppMb: first.appMb, startAvailableMb: first.availableMb, lowestAvailableMb: first.availableMb, peakPageHeapMb: heapMb() },
    temperature: { startC: first.batteryC, peakC: first.batteryC, endC: first.batteryC, startThermal: first.thermal, peakThermal: first.thermal },
    problems: [],
  };
  const note = () => {
    const now = figures();
    const { memory, temperature } = report;
    memory.peakAppMb = Math.max(memory.peakAppMb, now.appMb);
    memory.lowestAvailableMb = Math.min(memory.lowestAvailableMb, now.availableMb);
    memory.peakPageHeapMb = Math.max(memory.peakPageHeapMb, heapMb());
    temperature.peakC = Math.max(temperature.peakC, now.batteryC);
    temperature.peakThermal = Math.max(temperature.peakThermal, now.thermal);
    temperature.endC = now.batteryC;
    return now;
  };
  const sampling = setInterval(note, 1000);
  native.awake(true);
  let project = '';
  try {
    say('Making the test song');
    const song: CheckSong = checkSong(plan.stems, plan.seconds);
    report.song.bytes = song.bytes;

    let start = 0;
    // From the files being picked until the song is open with its audio ready to play.
    const load = async () => {
      start = performance.now();
      await createSong(song.files);
      project = app.project?.id ?? '';
      const loaded = app.project?.sounds.length ?? 0;
      if (loaded !== plan.stems) report.problems.push(`${loaded} of ${plan.stems} stems loaded. ${app.problems.join(' ')}`);
      app.project!.name = 'Phone check';
      await openSession();
      return round((performance.now() - start) / 1000, 2);
    };
    let oldSeconds: number | undefined;
    if (native.offer) {
      say(`Loading ${plan.stems} stems the old way`);
      native.offered!(false);
      oldSeconds = await load();
      await close();
      await deleteProject(project);
      for (const file of song.files) {
        for (let at = 0; at < file.size; at += PIECE) native.offer(file.name, await read(file.slice(at, at + PIECE)), at === 0);
        note();
      }
      native.offered!(true);
    }
    say(`Loading ${plan.stems} stems`);
    report.load = { seconds: await load(), ...(oldSeconds === undefined ? {} : { oldSeconds }) };
    native.offered?.(false);

    // Renders are timed as a first render is: with the loudness still to be measured.
    const render = async (kind: string, work: () => Promise<number>) => {
      if (stopped()) return;
      say(`Rendering ${kind}`);
      unmeasure();
      app.problems = [];
      start = performance.now();
      try {
        const bytes = await work();
        report.renders.push({ kind, seconds: round((performance.now() - start) / 1000, 2), bytes });
      } catch (error) {
        report.renders.push({ kind, seconds: round((performance.now() - start) / 1000, 2), bytes: 0, error: (error as Error).message });
      }
      note();
    };
    const twoChannels = async (inPage: boolean) => {
      await exportSong(inPage);
      if (app.export?.done !== 1) throw new Error(app.problems.join(' ') || 'not rendered');
      return app.export.files.reduce((sum, f) => sum + f.file.size, 0);
    };
    // The way renders were made before the app's engine made them, timed on the same phone.
    if (native.renderNew) await render('binaural and stereo, the old way', () => twoChannels(true));
    await render('binaural and stereo', () => twoChannels(false));
    const more = async (kind: More, inPage: boolean) => {
      await exportMore(kind, false, inPage);
      // Progress reaches 1 before the file is in hand, so the file is what is waited for.
      while (app.more && !app.more.file && !stopped()) await wait(100);
      if (!app.more?.file) throw new Error(app.problems.join(' ') || 'not rendered');
      return app.more.file.size;
    };
    for (const kind of RENDERS) {
      if (native.renderSurround && (kind === 'adm' || kind === 'speakers')) await render(`${kind}, the old way`, () => more(kind, true));
      await render(kind, () => more(kind, false));
    }
    for (const format of ['flac', 'mp3'] as const) {
      const wav = app.export?.files.find((f) => f.kind === 'binaural')?.file;
      if (wav) await render(`binaural as ${format.toUpperCase()}`, () => encoded(wav, format));
    }
    await render('session file', async () => (await sessionFile(app.project!)).size);

    if (!stopped()) {
      say(`Playing for ${plan.play >= 60 ? `${plan.play / 60} minutes` : `${plan.play} seconds`}`);
      edit((p) => (p.loop = { ...p.loop, on: true }));
      const before = figures().stream.xruns ?? 0;
      const gapsBefore = figures().stream.mixGaps ?? 0;
      let stepDown = 0;
      let average = 0;
      let slow = 0;
      toggle();
      start = performance.now();
      let now = figures();
      while (performance.now() - start < plan.play * 1000 && !stopped()) {
        await wait(1000);
        now = note();
        stepDown = Math.max(stepDown, app.level);
        average = Math.max(average, player.lastLoad?.average ?? 0);
        slow = Math.max(slow, player.lastLoad?.slow ?? 0);
      }
      const { stream } = now;
      report.playback = {
        seconds: round((performance.now() - start) / 1000),
        stalls: app.transport.stalls,
        xruns: (stream.xruns ?? 0) - (before < 0 ? 0 : before),
        mixGaps: (stream.mixGaps ?? 0) - gapsBefore,
        averageBlockMs: round(average, 3),
        slowBlockMs: round(slow, 3),
        bufferFrames: stream.bufferFrames ?? 0,
        burstFrames: stream.burstFrames ?? 0,
        sampleRate: stream.rate ?? 0,
        lowLatency: !!stream.lowLatency,
        latencyMs: round(native.latency() * 1000),
        audioBytes: stream.audioBytes ?? 0,
        stepDown,
      };
      if (app.transport.playing) toggle();
    }
    if (stopped()) report.problems.push('Stopped before the end.');
  } catch (error) {
    report.problems.push((error as Error).message);
  } finally {
    clearInterval(sampling);
    note();
    native.awake(false);
    player.pause();
    app.transport.playing = false;
    if (app.project?.id === project) await close();
    if (project) await deleteProject(project).catch(() => {});
    app.projects = app.projects.filter((p) => p.id !== project);
  }
  return report;
}

/** Encodes a WAV as the app does when that format is asked for, without saving it. */
function encoded(wav: File, format: 'flac' | 'mp3'): Promise<number> {
  const worker = new Worker(new URL('../export/compressed.worker.ts', import.meta.url), { type: 'module' });
  return new Promise<number>((done, fail) => {
    worker.onerror = (e) => fail(new Error(e.message));
    worker.onmessage = (event: MessageEvent<EncodeReply>) => {
      if (event.data.type === 'done') done(event.data.file.size);
      else if (event.data.type === 'failed') fail(new Error(event.data.reason));
    };
    worker.postMessage({ wav, format } satisfies EncodeRequest);
  }).finally(() => worker.terminate());
}

/** The report in words, with the figures it holds. */
export function summary(r: PhoneReport): string[] {
  const lines = [
    `${r.phone.model}, Android ${r.phone.android}, ${r.phone.cores} cores, version ${r.phone.version} (${r.length} check)`,
    r.load
      ? `Loading ${r.song.stems} stems of ${r.song.seconds} s: ${r.load.seconds} s${r.load.oldSeconds === undefined ? '' : ` (the old way ${r.load.oldSeconds} s)`}`
      : 'Loading: not done',
    ...r.renders.map((x) => (x.error ? `${x.kind}: failed, ${x.error}` : `${x.kind}: ${x.seconds} s`)),
  ];
  const p = r.playback;
  if (p) {
    lines.push(
      `Playback ${p.seconds} s: ${p.stalls} waits, ${p.xruns} gaps, mix behind ${p.mixGaps} times, block ${p.averageBlockMs} ms of ${BLOCK_MS.toFixed(2)}, buffer ${p.bufferFrames} frames at ${p.sampleRate} Hz, delay ${p.latencyMs} ms, ${round(p.audioBytes / 1e6)} MB of audio held`,
    );
  }
  lines.push(
    `Memory: app ${r.memory.startAppMb} to ${r.memory.peakAppMb} MB, phone free ${r.memory.startAvailableMb} down to ${r.memory.lowestAvailableMb} MB`,
    `Battery ${r.temperature.startC} to ${r.temperature.peakC} C, thermal status up to ${r.temperature.peakThermal}`,
    ...r.problems,
  );
  return lines;
}

export function savePhoneReport(r: PhoneReport): void {
  const stamp = r.date.slice(0, 16).replace('T', ' ').replace(':', '.');
  saveText(JSON.stringify({ summary: summary(r), ...r }, null, 2), 'application/json', `Spatial Lab phone check ${stamp}.json`);
}
