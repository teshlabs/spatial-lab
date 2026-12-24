<script lang="ts">
  import { fileSetup } from '../setups.ts';
  // What the whole song comes to: both ears, where the energy is, its tone beside the songs it
  // is compared with, four controls on the whole mix, and the files to print.
  import { onMount } from 'svelte';
  import { MASTER, type Control, type Master } from '../effects.ts';
  import { SPECTRUM } from '../audio/player.ts';
  import { RATE, SECTORS } from '../audio/engine.ts';
  import { app, addTones, downloadDecisions, edit, exportMore, exportSong, player, saveExport, saveMore } from '../state.svelte.ts';
  import { addBands, BANDS, centre, shape, suggest, together } from '../tone.ts';
  import FileButton from './FileButton.svelte';
  import Knob from './Knob.svelte';
  import Snapshots from './Snapshots.svelte';
  import SongRoom from './SongRoom.svelte';
  import Transport from './Transport.svelte';

  const master = $derived(app.project!.master);
  const set = <K extends keyof Master>(key: K, to: Master[K]) => edit((p) => (p.master[key] = to), `master:${key}`);
  const signed = (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`;
  const KNOBS: { key: 'pushDb' | 'width' | 'lowsDb' | 'airDb'; control: Control }[] = [
    { key: 'pushDb', control: { label: 'Loudness', min: 0, max: 24, step: 0.1, initial: MASTER.pushDb, format: signed } },
    { key: 'width', control: { label: 'Width', min: 0, max: 2, step: 0.01, initial: 1, shown: 100, format: (v) => `${Math.round(v * 100)}%` } },
    { key: 'lowsDb', control: { label: 'Lows', min: -6, max: 6, step: 0.5, initial: 0, format: signed } },
    { key: 'airDb', control: { label: 'Air', min: -6, max: 6, step: 0.5, initial: 0, format: signed } },
  ];

  let rooms = $state(false);

  // Readings, gathered a frame at a time while the song plays.
  let ears = $state([-120, -120]);
  let share = $state(-1);
  let truePeak = $state(-120);
  let energy = $state(new Array<number>(SECTORS).fill(0));
  let widest = $state(new Array<number>(SECTORS).fill(0));
  /** The mix's average tone since playing began or a control was last turned. */
  let mix = $state<number[] | null>(null);

  const heard = new Float64Array(BANDS);
  let spectra = 0;

  /** Forgets the average, so that it speaks for the mix as it now is. */
  function listenAfresh() {
    heard.fill(0);
    spectra = 0;
    mix = null;
  }
  // A change to the whole-mix controls, or another kept version, is another mix.
  const settings = $derived(JSON.stringify(master));
  $effect(() => {
    void settings;
    listenAfresh();
  });

  onMount(() => {
    const data = new Float32Array(SPECTRUM);
    const power = new Float64Array(SPECTRUM);
    let frame = 0;
    let seen = app.transport;
    let listened = 0;
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const t = app.transport;
      if (t === seen || !t.playing) return;
      seen = t;
      ears = t.ears.map((v) => Math.max(v, -120));
      share = t.readings[1] ?? -1;
      truePeak = Math.max(truePeak, t.truePeak);
      if (t.readings.length) {
        for (let i = 0; i < SECTORS; i++) {
          energy[i] = energy[i]! + 0.25 * (t.readings[2 + i]! - energy[i]!);
          widest[i] = Math.max(energy[i]!, widest[i]! * 0.995);
        }
      }
      // A spectrum about eight times a second is plenty for an average.
      if (now - listened < 120 || !player.spectrum(data) || t.peakDb < -60) return;
      listened = now;
      for (let k = 0; k < SPECTRUM; k++) power[k] = 10 ** (data[k]! / 10);
      addBands(heard, power, RATE / (2 * SPECTRUM));
      if (++spectra >= 8) mix = shape(heard);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  });

  // The two rings and what they share.
  const RING = 2 * Math.PI * 62;
  const fill = (db: number) => Math.max(0, Math.min(1, (db + 48) / 48)) * RING;

  // The energy map: straight ahead at the top, the left on the left.
  const MAP = { x: 135, y: 136, r: 96 };
  /** A sector's energy spread over its neighbours, as a distance from the head. */
  function outline(sectors: number[], loudest: number): string {
    if (loudest <= 0) return '';
    const spread = sectors.map((_, i) => {
      let sum = 0;
      for (let by = -4; by <= 4; by++) sum += sectors[(i + by + SECTORS) % SECTORS]! * (1 + Math.cos((Math.PI * by) / 5));
      return sum / 10;
    });
    return spread
      .map((v, i) => {
        // 30 dB from the rim to the head.
        const r = MAP.r * Math.max(0.04, Math.min(1, 1 + (10 * Math.log10(v / loudest + 1e-12)) / 30));
        const a = (i / SECTORS) * 2 * Math.PI;
        return `${i ? 'L' : 'M'}${(MAP.x - r * Math.sin(a)).toFixed(1)} ${(MAP.y - r * Math.cos(a)).toFixed(1)}`;
      })
      .join('') + 'Z';
  }
  const loudest = $derived(Math.max(0, ...widest));

  // Tone: 30 dB either side of the middle.
  const PLOT = { left: 14, right: 260, top: 76, bottom: 228 };
  const across = (i: number) => PLOT.left + ((PLOT.right - PLOT.left) * i) / (BANDS - 1);
  const down = (db: number) => {
    const middle = (PLOT.top + PLOT.bottom) / 2;
    return Math.max(PLOT.top, Math.min(PLOT.bottom, middle - (db / 30) * (PLOT.bottom - PLOT.top) * 0.5));
  };
  const line = (values: number[]) => values.map((v, i) => `${i ? 'L' : 'M'}${across(i).toFixed(1)} ${down(v).toFixed(1)}`).join('');
  const references = $derived(app.project!.tones ?? []);
  const reference = $derived(references.length ? together(references.map((r) => r.bands)) : null);
  const corridor = $derived.by(() => {
    if (!reference) return '';
    const { mean, spread } = reference;
    const back = mean.map((m, i) => ({ x: across(i), y: down(m - spread[i]!) })).reverse();
    return `${line(mean.map((m, i) => m + spread[i]!))}${back.map((p) => `L${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('')}Z`;
  });
  const advice = $derived(mix && reference ? suggest(mix, reference.mean) : null);
  const moves = $derived(!!advice && (advice.lows !== 0 || advice.air !== 0));

  function match() {
    const { lows, air } = advice!;
    const within = (v: number) => Math.max(-6, Math.min(6, v));
    edit((p) => {
      p.master.lowsDb = within(p.master.lowsDb + lows);
      p.master.airDb = within(p.master.airDb + air);
    });
  }

  // Printing. A file asked for before there is one is saved as soon as it is made.
  const busy = $derived(!!app.export && app.export.done < 1);
  const file = (kind: string) => app.export?.files.find((f) => f.kind === kind)?.file;
  let wanted = $state<string | null>(null);
  function save(kind: 'binaural' | 'stereo') {
    const made = file(kind);
    if (made) return saveExport(made, kind);
    wanted = kind;
    if (!busy) void exportSong();
  }
  $effect(() => {
    const made = wanted && file(wanted);
    if (made) {
      saveExport(made, wanted!);
      wanted = null;
    } else if (!app.export) wanted = null;
  });

  const level = (v: number) => (v > -100 ? v.toFixed(1) : '--');
  const version = $derived(master.side === 'B' ? ', limiter B' : '');
  const setup = $derived(fileSetup(app.project!.layout));
</script>

<div class="master">
  <div class="stage">
    <header>
      <h1>Master</h1>
      <span class="song">{app.project!.name}{version}</span>
      <button onclick={() => (app.limiter = true)}>Last Bus Stop</button>
      <button aria-label="Room and voice" onclick={() => (rooms = true)}>Room</button>
      <div class="mark"><Transport compact /></div>
      <Snapshots count={3} />
      <button
        aria-label={moves ? `Match: Lows ${signed(advice!.lows)}, Air ${signed(advice!.air)}` : 'Match the references'}
        disabled={!moves}
        onclick={match}>Match</button
      >
      <button class="primary print" disabled={busy} onclick={() => void exportSong()}
        >{busy ? `${Math.floor(app.export!.done * 100)}%` : 'Print'}</button
      >
    </header>

    <section class="panel ears" aria-label="Meters">
      <span class="left">Left ear</span><span class="right">Right ear</span>
      <svg viewBox="0 0 262 252" aria-hidden="true">
        {#each [101, 161] as x, ear}
          <circle cx={x} cy="96" r="62" class="track" />
          <circle cx={x} cy="96" r="62" class="level" stroke-dasharray="{fill(ears[ear]!)} {RING}" transform="rotate(90 {x} 96)" />
        {/each}
        <path d="M131 42A62 62 0 0 1 131 150A62 62 0 0 1 131 42Z" class="lens" style:fill-opacity={Math.max(0.08, share)} />
      </svg>
      <p class="share">{share < 0 ? 'Both ears share --' : `Both ears share ${Math.round(share * 100)}%`}</p>
      <p class="numbers">
        <b data-testid="lufs">{level(app.transport.lufs)}</b> LUFS
        <button class="plain" aria-label="Highest true peak, {level(truePeak)} dB. Start again" onclick={() => (truePeak = -120)}
          ><b data-testid="true-peak">{level(truePeak)}</b> dBTP</button
        >
      </p>
    </section>

    <section class="panel map" aria-label="Where the energy is">
      <h2>Where the energy is</h2>
      <svg viewBox="0 0 270 252" aria-hidden="true">
        {#each [96, 64, 32] as r}<circle cx={MAP.x} cy={MAP.y} {r} class="ring" />{/each}
        <path d={outline(widest, loudest)} class="widest" />
        <path d={outline(energy, loudest)} class="now" />
        <path d="M{MAP.x} {MAP.y - 16}c6 8 9 11 9 16a9 9 0 0 1 -18 0c0 -5 3 -8 9 -16Z" class="head" />
        <text x={MAP.x} y="42">front</text>
        <text x={MAP.x} y="246">behind</text>
      </svg>
    </section>

    <section class="panel tone" aria-label="Tone against your references">
      <h2>Tone against your references</h2>
      <svg viewBox="0 0 275 252" aria-hidden="true">
        {#if reference}<path d={corridor} class="corridor" />{/if}
        {#if mix}<path d={line(mix)} class="mine" />{/if}
        {#each [{ at: 0, name: '40' }, { at: 13, name: '800' }, { at: 26, name: '16k' }] as mark}
          <text x={across(mark.at)} y="246">{mark.name}</text>
        {/each}
      </svg>
      {#if !mix}<p class="wait">Play the song to draw its tone.</p>{:else if !reference}<p class="wait">Add a song you like to compare.</p>{/if}
      <div class="refs">
        {#if references.length}
          <button aria-label="Remove the references" onclick={() => edit((p) => delete p.tones)}
            >{references.length === 1 ? references[0]!.name : `${references.length} songs`} ✕</button
          >
        {/if}
        <FileButton label="Add reference" testid="add-reference" accept="audio/*" multiple onfiles={addTones} />
      </div>
      <p class="advice" role="status">
        {#if advice}{moves ? `Try Lows ${signed(advice.lows)}, Air ${signed(advice.air)}` : 'Lows and Air sit with them'}{/if}
      </p>
    </section>

    <div class="knobs">
      {#each KNOBS as knob}
        <Knob control={knob.control} arc value={master[knob.key]} onchange={(v) => set(knob.key, v)} />
      {/each}
    </div>

    <section class="panel print-box" aria-label="Print">
      <h2>Print</h2>
      <p>Same song, same file, every time</p>
      <div>
        {#each [['binaural', 'Binaural'], ['stereo', 'Stereo']] as const as [kind, name]}
          <button class="file" aria-label={file(kind) ? `Save ${kind}` : `${name}, 24-bit WAV`} disabled={busy && wanted !== null} onclick={() => save(kind)}
            ><b>{name}</b><span>{file(kind) ? 'Save' : wanted === kind ? 'Printing' : '24-bit WAV'}</span></button
          >
        {/each}
        {#each [['stems', 'Stems', 'ZIP of WAVs', 'Stems with their plugins, as a ZIP'], ['speakers', setup.name, `${setup.channels} channels`, `${setup.name}, 24-bit WAV`], ['adm', 'ADM', 'objects', 'ADM, objects with their movement']] as const as [kind, name, what, label]}
          {const made = $derived(app.more?.kind === kind ? app.more : null)}
          <button
            class="file"
            aria-label={made?.file ? `Save ${name}` : label}
            disabled={!!app.more && app.more.done < 1}
            onclick={() => (made?.file ? saveMore() : void exportMore(kind))}
            ><b>{name}</b><span>{made?.file ? 'Save' : made ? `${Math.floor(made.done * 100)}%` : what}</span></button
          >
        {/each}
        <button class="file" aria-label="Save decision file" onclick={downloadDecisions}><b>Decisions</b><span>JSON</span></button>
      </div>
    </section>
  </div>
</div>

{#if rooms}<SongRoom onclose={() => (rooms = false)} />{/if}

<style>
  .master {
    display: flex;
    justify-content: center;
    align-items: center;
    height: 100%;
    overflow: auto;
    background: #15120f url('../assets/baked/brushed.webp') center / cover;
  }
  .stage {
    position: relative;
    flex: none;
    width: 859px;
    height: 412px;
  }
  header {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 48px;
    padding: 0 10px 0 16px;
    background: linear-gradient(#3a332b, #26211b 55%, #1d1915);
    box-shadow: inset 0 1px 0 #5a5044, 0 2px 5px #000;
  }
  h1 {
    margin: 0;
    font-size: 20px;
  }
  .song {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-size: 14px;
    color: var(--muted);
  }
  header button {
    min-width: 40px;
    padding: 0 10px;
  }
  .print {
    width: 62px;
  }
  /* The transport hangs from the top of the bar. */
  .mark {
    align-self: flex-start;
    height: 48px;
  }
  .panel {
    position: absolute;
    box-sizing: border-box;
    background: #0d0a07;
    border-radius: 9px;
    box-shadow: inset 0 0 0 1px #2e2820, 0 2px 5px #000;
  }
  .panel h2 {
    position: absolute;
    top: 8px;
    left: 14px;
    margin: 0;
    font-size: 15px;
  }
  .panel svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }
  .ears,
  .map,
  .tone {
    top: 58px;
    height: 252px;
  }
  .ears {
    left: 14px;
    width: 262px;
  }
  .map {
    left: 288px;
    width: 270px;
  }
  .tone {
    left: 570px;
    width: 275px;
  }
  .ears > span {
    position: absolute;
    top: 9px;
    font-size: 13px;
    font-weight: 600;
    color: var(--muted);
  }
  .left {
    left: 12px;
  }
  .right {
    right: 12px;
  }
  .track,
  .level {
    fill: none;
    stroke-width: 16;
  }
  .track {
    stroke: #3a3630;
  }
  .level {
    stroke: #e8e6e1;
  }
  .lens {
    fill: #ffb000;
    stroke: #ffc96b;
    stroke-width: 8;
  }
  .share {
    position: absolute;
    top: 176px;
    width: 100%;
    margin: 0;
    text-align: center;
    font-size: 14px;
    font-weight: 700;
    color: #ffc46b;
  }
  .numbers {
    position: absolute;
    bottom: 8px;
    left: 12px;
    right: 8px;
    display: flex;
    align-items: baseline;
    gap: 8px;
    margin: 0;
    font-size: 13px;
    font-weight: 600;
    color: var(--muted);
  }
  .numbers b {
    font-size: 23px;
    color: #ffb000;
  }
  .numbers .plain {
    display: flex;
    align-items: baseline;
    gap: 8px;
    min-height: 40px;
    margin-left: auto;
    padding: 0 4px;
    font-size: 13px;
    color: var(--muted);
  }
  .ring {
    fill: none;
    stroke: #3a3226;
  }
  .widest {
    fill: #ffb00033;
  }
  .now {
    fill: #ffb00099;
    stroke: #ffd580;
    stroke-width: 2;
  }
  .head {
    fill: #fbf1dc;
  }
  .map text,
  .tone text {
    fill: var(--muted);
    font-size: 12px;
    text-anchor: middle;
  }
  .corridor {
    fill: #f3eadb22;
  }
  .mine {
    fill: none;
    stroke: #ffb000;
    stroke-width: 2.5;
    stroke-linejoin: round;
  }
  .wait {
    position: absolute;
    top: 214px;
    width: 100%;
    margin: 0;
    text-align: center;
    font-size: 13px;
    color: var(--muted);
  }
  .refs {
    position: absolute;
    top: 31px;
    left: 14px;
    right: 8px;
    display: flex;
    justify-content: flex-end;
    gap: 6px;
  }
  .refs :global(.button),
  .refs button {
    display: flex;
    align-items: center;
    box-sizing: border-box;
    min-height: 40px;
    max-width: 150px;
    padding: 0 10px;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-size: 13px;
  }
  .advice {
    position: absolute;
    top: 212px;
    left: 14px;
    right: 14px;
    margin: 0;
    text-align: center;
    font-size: 13px;
    color: #ffc46b;
    text-shadow: 0 0 3px #0d0a07, 0 0 3px #0d0a07, 0 0 3px #0d0a07;
    pointer-events: none;
  }
  .knobs {
    position: absolute;
    top: 318px;
    left: 14px;
    display: flex;
    width: 296px;
    --knob-width: 74px;
    --knob-size: 58px;
    --knob-value-hit: -6px 0 -6px;
  }
  .knobs :global(.value) {
    height: 18px;
    min-height: 18px;
  }
  .print-box {
    top: 320px;
    left: 322px;
    width: 523px;
    height: 84px;
  }
  .print-box p {
    position: absolute;
    top: 9px;
    right: 14px;
    margin: 0;
    font-size: 13px;
    color: var(--muted);
  }
  .print-box > div {
    position: absolute;
    top: 30px;
    left: 12px;
    display: flex;
    gap: 6px;
  }
  .file {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    width: 78px;
    height: 46px;
    padding: 0;
    line-height: 16px;
    color: #17110a;
    background: #ffb000;
  }
  .file span {
    font-size: 12px;
  }
</style>
