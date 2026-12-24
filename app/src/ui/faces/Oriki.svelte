<script module lang="ts">
  // The last curve worked out, so that opening the face again shows it at once.
  let last: { asked: string; curve: Float32Array } | null = null;
</script>

<script lang="ts">
  // Oriki's face: the phrase on a roll of the key's notes, as sung and as heard, a switch for
  // each note, the song's key, and the knobs.
  import { engineAssets } from '../../audio/assets.ts';
  import { KEYS, keyNotes, NOTE_NAMES, ORIKI, type Effect } from '../../effects.ts';
  import { inSong, soundEnd, soundTrack } from '../../project.ts';
  import { app, edit } from '../../state.svelte.ts';
  import { letGo } from '../../steer.svelte.ts';
  import { HOP } from '../../tune/curve.ts';
  import type { TuneReply, TuneRequest } from '../../tune/worker.ts';
  import Plate from '../Plate.svelte';
  import { meter, set, value } from './face.svelte.ts';
  import FaceKnob from './FaceKnob.svelte';

  let { settings, index, still }: { settings: Effect; index: number; still: boolean } = $props();

  const sound = $derived(app.project!.sounds[index]!);
  const at = (k: number) => value(settings, sound.id, k);
  const put = (k: number, v: number) => {
    set(sound.id, index, 'oriki', k, v);
    letGo(sound.id, `fx.oriki.${k}`);
  };

  const KNOBS = [ORIKI.speed, ORIKI.human, ORIKI.vibrato, ORIKI.throat, ORIKI.breath, ORIKI.blend]
    .map((k, i) => ({ k, x: 332 + 102 * i, y: 282 }));

  // What the curve depends on: the sound's clips and Oriki's numbers in this song.
  const asked = $derived(
    JSON.stringify({
      track: soundTrack(sound),
      frames: soundEnd(sound),
      p: inSong(settings, app.project!).p,
    }),
  );
  let curve = $state.raw<Float32Array | null>(last?.curve ?? null);
  let failed = $state('');
  $effect(() => {
    const request = asked;
    if (last?.asked === request) {
      curve = last.curve;
      return;
    }
    const wanted = JSON.parse(request) as Pick<TuneRequest, 'track' | 'frames' | 'p'>;
    const projectId = app.project!.id;
    let worker: Worker | null = null;
    let dropped = false;
    // Waits for a knob to come to rest.
    const soon = setTimeout(async () => {
      const { wasm } = await engineAssets();
      if (dropped) return;
      worker = new Worker(new URL('../../tune/worker.ts', import.meta.url), { type: 'module' });
      worker.onerror = (e) => (failed = e.message);
      worker.onmessage = (event: MessageEvent<TuneReply>) => {
        if (event.data.type === 'done') {
          curve = event.data.curve;
          last = { asked: request, curve };
          failed = '';
        } else failed = event.data.reason;
        worker?.terminate();
      };
      worker.postMessage({ projectId, wasm, ...wanted } satisfies TuneRequest);
    }, 250);
    return () => {
      dropped = true;
      clearTimeout(soon);
      worker?.terminate();
    };
  });

  // The roll shows eight seconds, those the song is in.
  const SPAN = 8 * 48000;
  const LEFT = 76, WIDE = 806, TOP = 22, TALL = 186;
  const from = $derived(Math.floor(app.transport.frame / SPAN) * SPAN);
  const across = (frame: number) => LEFT + (WIDE * (frame - from)) / SPAN;
  const notes = $derived(keyNotes(app.project!.key));
  const off = $derived(NOTE_NAMES.map((_, n) => at(ORIKI.off + n) > 0.5));

  /** The pairs of notes in view, one in every other hop, with where each is. */
  const points = $derived.by(() => {
    const out: { frame: number; sung: number; heard: number }[] = [];
    if (!curve) return out;
    for (let hop = Math.ceil(from / HOP); hop < (from + SPAN) / HOP && 2 * hop + 1 < curve.length; hop += 2) {
      out.push({ frame: hop * HOP, sung: curve[2 * hop]!, heard: curve[2 * hop + 1]! });
    }
    return out;
  });

  // The rows: the notes of the key, from the lowest to the highest that are needed, at least eight.
  const rows = $derived.by(() => {
    const scale: number[] = [];
    for (let n = 24; n < 108; n++) if ((notes >> (n % 12)) & 1) scale.push(n);
    const sung = points.filter((p) => p.sung > 0).map((p) => p.sung).sort((a, b) => a - b);
    const low = sung.length ? sung[Math.floor(sung.length * 0.02)]! : 62;
    const high = sung.length ? sung[Math.floor(sung.length * 0.98)]! : 70;
    const nearest = (note: number) => scale.reduce((best, n, i) => (Math.abs(n - note) < Math.abs(scale[best]! - note) ? i : best), 0);
    let first = nearest(low), last = nearest(high);
    while (last - first < 7) {
      if ((last - first) % 2) first--;
      else last++;
    }
    return scale.slice(first, Math.min(last + 1, first + 14));
  });
  const tall = $derived(TALL / rows.length);
  const middle = (row: number) => TOP + TALL - (row + 0.5) * tall;
  /** Where a note is drawn: between the rows of the notes either side of it. */
  function up(note: number): number {
    let i = 0;
    while (i < rows.length - 2 && rows[i + 1]! < note) i++;
    const share = (note - rows[i]!) / (rows[i + 1]! - rows[i]!);
    return Math.max(TOP, Math.min(TOP + TALL, middle(i) + share * (middle(i + 1) - middle(i))));
  }

  function path(of: 'sung' | 'heard'): string {
    let d = '';
    let drawing = false;
    for (const p of points) {
      if (p[of] > 0) d += `${drawing ? 'L' : 'M'}${across(p.frame).toFixed(1)} ${up(p[of]).toFixed(1)}`;
      drawing = p[of] > 0;
    }
    return d;
  }

  // A bar behind each note held: the row the line is on.
  const bars = $derived.by(() => {
    const out: { row: number; from: number; to: number }[] = [];
    for (const p of points) {
      if (!p.heard) continue;
      let row = 0;
      for (let i = 1; i < rows.length; i++) if (Math.abs(rows[i]! - p.heard) < Math.abs(rows[row]! - p.heard)) row = i;
      const last = out.at(-1);
      if (last && last.row === row && p.frame - last.to <= 4 * HOP) last.to = p.frame;
      else out.push({ row, from: p.frame, to: p.frame });
    }
    return out.filter((b) => b.to - b.from > 12 * HOP);
  });

  // What the engine is singing now.
  let now = $state({ sung: 0, heard: 0 });
  meter(
    () => index,
    'oriki',
    (values) => {
      now = app.transport.playing && settings.on ? { sung: values[0]!, heard: values[1]! } : { sung: 0, heard: 0 };
    },
  );
</script>

<div class="cloth">
  <div class="stage">
    <svg class="roll" viewBox="0 0 915 364" aria-label="The phrase, as sung and as heard" role="img">
      <rect x="20" y="16" width="875" height="212" rx="7" fill="#0f1011" stroke="#d9a33a" stroke-width="3" />
      {#each rows as note, row (note)}
        {#if row % 2}<rect x="22" y={middle(row) - tall / 2} width="871" height={tall} fill="#ffffff" fill-opacity="0.04" />{/if}
      {/each}
      {#each bars as bar (bar.from)}
        <rect x={across(bar.from)} y={middle(bar.row) - tall / 2 + 2} width={across(bar.to) - across(bar.from)} height={tall - 4} fill="#d9a33a" fill-opacity="0.38" />
      {/each}
      <path d={path('sung')} fill="none" stroke="#b9bec4" stroke-width="2" stroke-dasharray="2 5" stroke-linecap="round" />
      <path class="line" d={path('heard')} fill="none" stroke="#e0e2e5" stroke-width="3" stroke-linejoin="round" />
      {#if app.transport.frame > 0}
        <path d="M{across(app.transport.frame)} {TOP - 3}v{TALL + 6}" stroke="#ffb000" stroke-width="1.5" />
        {#if now.heard > 0}
          <circle cx={across(app.transport.frame)} cy={up(now.sung)} r="3" fill="#b9bec4" />
          <circle class="now" cx={across(app.transport.frame)} cy={up(now.heard)} r="5" fill="#e0e2e5" />
        {/if}
      {/if}
      <text x="84" y="222" font-size="13" font-weight="600" fill="#b9bec4">Dots: as sung</text>
      <text x="182" y="222" font-size="13" font-weight="600" fill="#e0e2e5">Line: what you hear</text>
      {#if failed}
        <text x="458" y="126" text-anchor="middle" font-size="16" fill="#e0e2e5">{failed}</text>
      {:else if !curve}
        <text x="458" y="126" text-anchor="middle" font-size="16" fill="#e0e2e5">Listening to the phrase</text>
      {/if}
    </svg>

    <div role="group" aria-label="Notes that may be sung">
      {#each rows as note, row (note)}
        <button
          class="note"
          style:top="{middle(row) - tall / 2}px"
          style:height="{tall}px"
          aria-pressed={!off[note % 12]}
          aria-label="{NOTE_NAMES[note % 12]}, {off[note % 12] ? 'off' : 'on'}"
          disabled={still}
          onclick={() => put(ORIKI.off + (note % 12), off[note % 12] ? 0 : 1)}
        >
          {NOTE_NAMES[note % 12]}
        </button>
      {/each}
    </div>

    <div class="name">
      <p class="title">Pitch correction</p>
      <select aria-label="Key of the song" value={app.project!.key ?? ''} onchange={(e) => edit((p) => (p.key = e.currentTarget.value || null))}>
        <option value="">Every note</option>
        {#each KEYS as key}<option value={key}>{key}</option>{/each}
      </select>
      <div class="plate"><Plate model="TL-09" /></div>
      <p class="how">Follows the singer, then the scale</p>
    </div>
    <div class="board"></div>
    {#each KNOBS as knob}<FaceKnob {settings} {index} {still} {...knob} size={66} gap={-6} />{/each}
  </div>
</div>

<style>
  .cloth {
    position: relative;
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 0;
    overflow: hidden;
    color: #d5d7db;
    /* Woven stripes. */
    background:
      repeating-linear-gradient(rgb(0 0 0 / 0.28) 0 1px, transparent 1px 4px),
      repeating-linear-gradient(
        90deg,
        #3d4248 0 20px, #6a727d 20px 27px, #3d4248 27px 34px, #3a3f45 34px 42px, #3d4248 42px 62px,
        #a3a8b0 62px 66px, #3d4248 66px 84px, #6a727d 84px 98px, #3d4248 98px 110px
      );
  }
  .stage {
    position: relative;
    flex: none;
    width: 915px;
    height: 364px;
    --knob-image: url('../../assets/baked/knob-brass.webp');
    --knob-tick: #d5d7db;
    --knob-value: #d5d7db;
    --muted: #d5d7db;
    --mark: #d5d7db;
  }
  .roll {
    position: absolute;
    inset: 0;
    width: 915px;
    height: 364px;
  }
  .note {
    position: absolute;
    left: 24px;
    width: 46px;
    min-height: 0;
    padding: 0;
    border: 0;
    background: none;
    box-shadow: none;
    color: #c0c4c9;
    font-size: 15px;
    font-weight: 700;
  }
  .note[aria-pressed='false'] {
    opacity: 0.35;
    text-decoration: line-through;
  }
  .name,
  .board {
    position: absolute;
    top: 242px;
    height: 112px;
    border-radius: 7px;
    background: var(--panel);
  }
  .name {
    left: 18px;
    width: 250px;
  }
  .board {
    left: 280px;
    width: 616px;
  }
  .title {
    position: absolute;
    left: 16px;
    top: 4px;
    margin: 0;
    font-family: 'Barlow Condensed', sans-serif;
    font-weight: 700;
    font-size: 44px;
    line-height: 56px;
  }
  .name select {
    position: absolute;
    left: 10px;
    top: 60px;
    width: 108px;
    height: 30px;
    padding: 0 4px;
    border: 0;
    border-radius: 5px;
    color: #ffc46b;
    background: #151719;
    font: inherit;
    font-size: 17px;
    font-weight: 700;
  }
  .plate {
    position: absolute;
    left: 122px;
    top: 62px;
  }
  .how {
    position: absolute;
    left: 16px;
    bottom: 4px;
    margin: 0;
    font-size: 13px;
    font-weight: 500;
  }
  .board {
    z-index: 0;
  }
  .stage :global(.spot) {
    z-index: 1;
  }
</style>
