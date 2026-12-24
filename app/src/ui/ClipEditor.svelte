<script lang="ts">
  // One stretch of a sound, close up: its trim and fades on the waveform, cutting it at hits or
  // at its gaps, playing it backwards, higher or longer, and choosing which take plays each part.
  // The recordings themselves are never changed.
  import { fadeAt } from '../audio/compose.ts';
  import { cleanGaps, hits, originalOf, originals, phrase, shapeOf, splitAt, type Shape, type Span } from '../clip/phrase.ts';
  import type { Control } from '../effects.ts';
  import { RATE } from '../audio/engine.ts';
  import { dbToGain, type Clip } from '../project.ts';
  import { onPeaks, peaksOf } from '../session/load-peaks.ts';
  import { trimEnd, trimStart } from '../session/view.ts';
  import { addTake, app, editPhrase, shapePhrase, takeFor } from '../state.svelte.ts';
  import FileButton from './FileButton.svelte';
  import Knob from './Knob.svelte';

  const project = $derived(app.project!);
  const editing = $derived(app.editing!);
  const sound = $derived(project.sounds.find((s) => s.id === editing.sound));
  const clips = $derived(sound ? phrase(sound.clips, editing) : []);
  const ref = (id: string) => sound!.takes.find((t) => t.id === id)!;
  const shape = $derived<Shape | null>(clips.length ? shapeOf(ref(clips[0]!.audio)) : null);

  // An undo can take the clips away from under the editor.
  $effect(() => {
    if (!clips.length) app.editing = null;
  });

  let loaded = $state(0);
  $effect(() => onPeaks(() => loaded++));

  /** How high a clip's recording is between two of its own frames, or 0 while that is loading. */
  function height(clip: Clip, from: number, to: number): number {
    return peaksOf(project.id, ref(clip.audio))?.height(from, to) ?? 0;
  }

  const level = $derived.by(() => {
    void loaded;
    return (from: number, to: number) => {
      let most = 0;
      for (const clip of clips) {
        const a = Math.max(from, clip.start), b = Math.min(to, clip.start + clip.length);
        if (b <= a) continue;
        most = Math.max(most, height(clip, clip.offset + a - clip.start, clip.offset + b - clip.start) * dbToGain(clip.gainDb));
      }
      return most;
    };
  });

  const own = $derived.by(() => {
    void loaded;
    return (clip: Clip, from: number, to: number) =>
      height(clip, clip.offset + from - clip.start, clip.offset + to - clip.start) * dbToGain(clip.gainDb);
  });

  const found = $derived(clips.length ? hits(level, editing) : []);
  /** Where the parts begin: at each hit, and wherever a clip already does. */
  const marks = $derived.by(() => {
    const all = [...found, ...clips.slice(1).map((c) => c.start)].sort((a, b) => a - b);
    return all.filter((at, i) => at > editing.from && at < editing.to && (i === 0 || at - all[i - 1]! > RATE / 20));
  });
  const parts = $derived<Span[]>([editing.from, ...marks].map((from, i) => ({ from, to: marks[i] ?? editing.to })));

  const takes = $derived(sound ? originals(sound.takes) : []);
  /** The take a part plays. */
  function playing(part: Span): string | undefined {
    const middle = (part.from + part.to) / 2;
    const clip = clips.find((c) => middle >= c.start && middle < c.start + c.length);
    return clip && originalOf(ref(clip.audio));
  }

  const takeNumber = $derived(clips.length ? takes.findIndex((t) => t.id === originalOf(ref(clips[0]!.audio))) + 1 : 1);
  const seconds = (frames: number) => `${(frames / RATE).toFixed(1)} s`;

  // ---- The waveform ----

  let width = $state(0);
  let tall = $state(0);
  let canvas = $state<HTMLCanvasElement>();

  // A little of what lies either side of the phrase is shown, so that it can be trimmed out.
  const margin = $derived(Math.max(RATE / 10, (editing.to - editing.from) * 0.04));
  const left = $derived(editing.from - margin);
  const perPx = $derived((editing.to - editing.from + 2 * margin) / Math.max(1, width));
  const x = (frame: number) => (frame - left) / perPx;

  const TOP = 24;

  $effect(() => {
    void loaded;
    if (!canvas || !width || !tall || !clips.length) return;
    const scale = window.devicePixelRatio;
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(tall * scale);
    const g = canvas.getContext('2d')!;
    g.scale(scale, scale);
    const middle = tall / 2 + 8, most = tall / 2 - TOP;
    const first = clips[0]!, last = clips.at(-1)!;
    for (let px = 0; px < width; px++) {
      const from = left + px * perPx, to = from + perPx;
      let high = 0, inside = false;
      for (const clip of clips) {
        const a = Math.max(from, clip.start), b = Math.min(to, clip.start + clip.length);
        if (b <= a) continue;
        inside = true;
        const fade = fadeAt(clip, Math.min(clip.length - 1, a - clip.start));
        high = Math.max(high, height(clip, clip.offset + a - clip.start, clip.offset + b - clip.start) * dbToGain(clip.gainDb) * fade);
      }
      // Outside the phrase, what its first and last clips have left unplayed.
      if (!inside && from < first.start && first.offset + from - first.start >= 0) {
        high = height(first, first.offset + from - first.start, first.offset + to - first.start) * dbToGain(first.gainDb);
      } else if (!inside && from >= last.start + last.length) {
        high = height(last, last.offset + from - last.start, last.offset + to - last.start) * dbToGain(last.gainDb);
      }
      const h = Math.max(0.5, Math.min(1, high) * most);
      g.fillStyle = inside ? '#f2bb8e' : '#f2bb8e55';
      g.fillRect(px, middle - h, 1, 2 * h);
    }
  });

  const fadePath = $derived.by(() => {
    if (!clips.length || !tall) return '';
    const first = clips[0]!, last = clips.at(-1)!;
    const curve = (from: number, frames: number, rising: boolean) =>
      Array.from({ length: 9 }, (_, i) => {
        const u = rising ? i / 8 : 1 - i / 8;
        return `L${x(from + (i / 8) * frames)} ${tall - (tall - TOP) * Math.sin((u * Math.PI) / 2) ** 2}`;
      }).join('');
    const end = last.start + last.length;
    return `M${x(first.start)} ${tall}${curve(first.start, first.fadeIn, true)}${curve(end - last.fadeOut, last.fadeOut, false)}`;
  });

  type Handle = 'fadeIn' | 'fadeOut' | 'start' | 'end';

  /** Puts a fade's end or an edge of the phrase at a frame of the song. */
  function put(handle: Handle, frame: number) {
    editPhrase((all) => {
      const next = [...all];
      const first = next[0]!, at = next.length - 1, last = next[at]!;
      const within = (v: number, clip: Clip) => Math.round(Math.max(0, Math.min(clip.length, v)));
      if (handle === 'fadeIn') next[0] = { ...first, fadeIn: within(frame - first.start, first) };
      else if (handle === 'fadeOut') next[at] = { ...last, fadeOut: within(last.start + last.length - frame, last) };
      else if (handle === 'start') next[0] = trimStart(first, Math.round(Math.max(editing.from, frame)));
      else next[at] = trimEnd(last, Math.round(Math.min(editing.to, frame)), ref(last.audio).frames);
      return next;
    }, `clip:${handle}`);
  }

  const handleAt = (handle: Handle): number => {
    const first = clips[0]!, last = clips.at(-1)!;
    if (handle === 'fadeIn') return first.start + first.fadeIn;
    if (handle === 'fadeOut') return last.start + last.length - last.fadeOut;
    return handle === 'start' ? first.start : last.start + last.length;
  };

  let held: { pointer: number; handle: Handle } | null = null;

  function grab(e: PointerEvent & { currentTarget: HTMLElement }, handle: Handle) {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    held = { pointer: e.pointerId, handle };
  }

  function drag(e: PointerEvent) {
    if (!held || e.pointerId !== held.pointer) return;
    const box = canvas!.getBoundingClientRect();
    put(held.handle, left + ((e.clientX - box.left) / box.width) * width * perPx);
  }

  function step(e: KeyboardEvent, handle: Handle) {
    const by = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
    if (!by) return;
    e.preventDefault();
    put(handle, handleAt(handle) + by * (RATE / 100));
  }

  const HANDLES: [Handle, string][] = [['fadeIn', 'Fade in'], ['fadeOut', 'Fade out'], ['start', 'Start'], ['end', 'End']];

  // ---- The knobs ----

  const dB = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`;
  const st = (v: number) => `${v > 0 ? '+' : ''}${v} st`;
  const LEVEL: Control = { label: 'Level', min: -24, max: 12, step: 0.1, initial: 0, format: dB };
  const SHAPED: (Control & { key: 'pitch' | 'stretch' | 'throat' })[] = [
    { key: 'pitch', label: 'Pitch', min: -12, max: 12, step: 1, initial: 0, format: st },
    { key: 'stretch', label: 'Stretch', min: 0.5, max: 2, step: 0.01, initial: 1, shown: 100, format: (v) => `${Math.round(v * 100)}%` },
    { key: 'throat', label: 'Throat', min: -12, max: 12, step: 1, initial: 0, format: st },
  ];

  /** Where the hand has a knob while the take has not been worked out that way yet. */
  let asked = $state<Partial<Shape>>({});
  let resting: ReturnType<typeof setTimeout> | undefined;

  async function commit() {
    clearTimeout(resting);
    if (!shape || app.shaping || !Object.keys(asked).length) return;
    const will = { ...shape, ...asked };
    if (will.pitch !== shape.pitch || will.stretch !== shape.stretch || will.throat !== shape.throat) await shapePhrase(will);
    asked = {};
  }

  function turn(key: 'pitch' | 'stretch' | 'throat', v: number) {
    asked[key] = v;
    // Working a take out takes a moment, so it waits for the knob to rest.
    clearTimeout(resting);
    resting = setTimeout(commit, 600);
  }
</script>

{#if sound && clips.length && shape}
  <div class="editor">
    <header>
      <h1>{sound.name}</h1>
      <p role="status">{app.shaping ? 'Working' : `Take ${takeNumber}, ${seconds(editing.to - editing.from)}`}</p>
      <button disabled={!found.length || app.shaping} onclick={() => editPhrase((all) => splitAt(all, found, () => crypto.randomUUID()))}>Split at hits</button>
      <button disabled={app.shaping} onclick={() => editPhrase((all) => cleanGaps(all, own, () => crypto.randomUUID()))}>Clean gaps</button>
      <button disabled={app.shaping} aria-pressed={shape.reverse} onclick={() => shapePhrase({ ...shape, reverse: !shape.reverse })}>Reverse</button>
      <button class="primary" onclick={() => (app.editing = null)}>Done</button>
    </header>

    <div class="wave" bind:clientWidth={width} bind:clientHeight={tall}>
      <canvas bind:this={canvas} style:width="{width}px" style:height="{tall}px"></canvas>
      <svg aria-hidden="true">
        {#each marks as at}<path class="mark" d="M{x(at)} {TOP + 8}V{tall}" /><path class="point" d="M{x(at)} {tall - 12}l7 12h-14z" />{/each}
        <path class="fade" d={fadePath} />
      </svg>
      {#each HANDLES as [handle, label]}
        <button
          class="handle {handle}"
          style:left="{x(handleAt(handle))}px"
          role="slider"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={Math.round(((editing.to - editing.from) / RATE) * 100) / 100}
          aria-valuenow={Math.round(((handleAt(handle) - editing.from) / RATE) * 100) / 100}
          aria-valuetext={seconds(handleAt(handle) - editing.from)}
          onpointerdown={(e) => grab(e, handle)}
          onpointermove={drag}
          onpointerup={() => (held = null)}
          onpointercancel={() => (held = null)}
          onkeydown={(e) => step(e, handle)}
        ></button>
      {/each}
      <span class="length">{seconds(editing.to - editing.from)}</span>
    </div>

    <div class="lower">
      <div class="knobs">
        <Knob
          control={LEVEL}
          value={clips[0]!.gainDb}
          arc
          onchange={(v) => editPhrase((all) => all.map((c) => ({ ...c, gainDb: v })), 'clip:level')}
        />
        {#each SHAPED as control}
          <Knob {control} value={asked[control.key] ?? shape[control.key]} disabled={app.shaping} arc onchange={(v) => turn(control.key, v)} onrelease={commit} />
        {/each}
      </div>

      <section class="takes" aria-label="Takes">
        <div class="heading">
          <h2>Takes</h2>
          <FileButton label="Add take" testid="add-take" accept="audio/*" onfiles={(files) => addTake(sound.id, files[0]!)} />
        </div>
        <div class="grid">
          {#each takes as take, t (take.id)}
            <div class="row">
              <span>Take {t + 1}</span>
              {#each parts as part, i}
                <button
                  aria-label="Take {t + 1}, part {i + 1}"
                  aria-pressed={playing(part) === take.id}
                  disabled={app.shaping}
                  onclick={() => playing(part) !== take.id && takeFor(part, take.id)}
                ></button>
              {/each}
            </div>
          {/each}
        </div>
      </section>
    </div>
    {#if app.problems.length}<p class="problem" role="alert">{app.problems.at(-1)}</p>{/if}
  </div>
{/if}

<style>
  .editor {
    position: relative;
    display: grid;
    grid-template-rows: auto minmax(0, 1fr) auto;
    height: 100%;
  }
  header {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 12px;
    background: linear-gradient(#3a332a, #241f19);
    box-shadow: 0 3px 6px #0009;
  }
  h1 {
    margin: 0;
    font-size: 21px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  header p {
    flex: 1;
    min-width: 0;
    margin: 0;
    font-size: 14px;
    color: var(--muted);
    white-space: nowrap;
    overflow: hidden;
  }
  header button {
    white-space: nowrap;
  }
  .wave {
    position: relative;
    min-height: 0;
    margin: 8px 12px;
    background: repeating-linear-gradient(90deg, #0b0906 0 59px, #2a241d 59px 60px);
    border-radius: 4px;
    box-shadow: inset 0 2px 8px #000;
  }
  canvas,
  svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }
  svg {
    pointer-events: none;
  }
  .fade {
    fill: none;
    stroke: #ffb000;
    stroke-width: 2.5;
  }
  .mark {
    stroke: #8a8072;
    stroke-dasharray: 2 4;
  }
  .point {
    fill: #fff3dd;
  }
  .handle {
    position: absolute;
    min-width: 0;
    min-height: 0;
    padding: 0;
    translate: -50% 0;
    touch-action: none;
    cursor: ew-resize;
  }
  .fadeIn,
  .fadeOut {
    top: 1px;
    width: 26px;
    height: 26px;
    border-radius: 50%;
    background: #ffb000;
    box-shadow: inset 0 0 0 3px #fff3dd;
  }
  .start,
  .end {
    bottom: 14px;
    width: 16px;
    height: 44px;
    border-radius: 4px;
    background: linear-gradient(#fff3dd, #c9b99a);
  }
  .length {
    position: absolute;
    right: 8px;
    bottom: 6px;
    font-size: 15px;
    font-weight: 600;
    color: #ffcf6e;
  }
  .lower {
    display: flex;
    gap: 12px;
    padding: 0 12px 8px;
    min-width: 0;
  }
  .knobs {
    display: flex;
    gap: 12px;
  }
  .takes {
    flex: 1;
    min-width: 0;
    padding: 4px 10px;
    background: #17130f;
    border-radius: 6px;
  }
  .heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  h2 {
    margin: 0;
    font-size: 16px;
  }
  .grid {
    max-height: 66px;
    overflow: auto;
  }
  .row {
    display: flex;
    gap: 4px;
    margin-top: 3px;
  }
  .row span {
    flex: none;
    width: 48px;
    font-size: 14px;
    font-weight: 600;
    line-height: 19px;
  }
  .row button {
    flex: 1 0 26px;
    min-width: 0;
    min-height: 0;
    height: 19px;
    padding: 0;
    background: #3b352d;
    box-shadow: none;
    border-radius: 3px;
  }
  .row button[aria-pressed='true'] {
    background: #ffb000;
  }
  .problem {
    position: absolute;
    left: 12px;
    right: 12px;
    top: 52px;
    margin: 0;
    padding: 8px 12px;
    background: #14110e;
    border-radius: 6px;
  }
</style>
