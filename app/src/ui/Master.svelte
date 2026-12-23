<script lang="ts">
  // What applies to the whole song: making space for speech, the reverb's room, the limiter,
  // the meters and the files to print.
  import { onMount } from 'svelte';
  import { MASTER, REVERB, type Control } from '../effects.ts';
  import { NO_SPACE, SPACE_MODES, SPACE_NAMES, type SpaceMode } from '../make-space.ts';
  import { app, downloadDecisions, edit, exportSong, player, saveExport } from '../state.svelte.ts';
  import Knob from './Knob.svelte';
  import Snapshots from './Snapshots.svelte';

  const seconds = (v: number) => `${v.toFixed(1)} s`;
  const room: [keyof typeof REVERB, Control][] = [
    ['seconds', { label: 'Time', min: 0.2, max: 6, step: 0.1, initial: REVERB.seconds, format: seconds }],
    ['damping', { label: 'Damping', min: 0, max: 0.9, step: 0.01, initial: REVERB.damping, shown: 100, format: (v) => `${Math.round(v * 100)}%` }],
    ['predelayMs', { label: 'Pre-delay', min: 0, max: 100, step: 1, initial: REVERB.predelayMs, format: (v) => `${v} ms` }],
  ];
  const limiter: [keyof typeof MASTER, Control][] = [
    ['pushDb', { label: 'Push', min: 0, max: 12, step: 0.5, initial: MASTER.pushDb, format: (v) => `+${v.toFixed(1)} dB` }],
    ['ceilingDb', { label: 'Ceiling', min: -12, max: -1.25, step: 0.25, initial: MASTER.ceilingDb, format: (v) => `${v.toFixed(2)} dB` }],
    ['releaseMs', { label: 'Release', min: 20, max: 500, step: 10, initial: MASTER.releaseMs, format: (v) => `${v} ms` }],
  ];

  const amount: Control = {
    label: 'Amount', min: 0.25, max: 1.5, step: 0.05, initial: NO_SPACE.amount, shown: 100, format: (v) => `${Math.round(v * 100)}%`,
  };

  // Choosing a way of making space picks the likely voice if none is chosen yet.
  function setMode(mode: SpaceMode) {
    edit((p) => {
      p.makeSpace.mode = mode;
      if (!p.sounds.some((s) => s.id === p.makeSpace.voice)) {
        p.makeSpace.voice = (p.sounds.find((s) => s.role === 'spotlight') ?? p.sounds[0])?.id ?? null;
      }
    });
  }

  let canvas = $state<HTMLCanvasElement>();
  let held = $state(-120);

  onMount(() => {
    const data = new Float32Array(1024);
    let frame = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      held = app.transport.playing ? Math.max(held, app.transport.truePeak) : held;
      const g = canvas?.getContext('2d');
      if (!canvas || !g || !player.spectrum(data)) return;
      const { width, height } = canvas;
      g.clearRect(0, 0, width, height);
      g.fillStyle = '#e8a33d';
      // One bar for each sixth of an octave from 30 Hz to 18 kHz.
      const bars = 56;
      for (let b = 0; b < bars; b++) {
        const hz = (i: number) => 30 * 600 ** (i / bars);
        const from = Math.floor((hz(b) / 24000) * data.length);
        const to = Math.max(from + 1, Math.floor((hz(b + 1) / 24000) * data.length));
        let top = -120;
        for (let i = from; i < to; i++) top = Math.max(top, data[i]!);
        const tall = Math.max(0, Math.min(1, (top + 90) / 80)) * height;
        g.fillRect((b * width) / bars, height - tall, width / bars - 1, tall);
      }
    };
    draw();
    return () => cancelAnimationFrame(frame);
  });

  const level = (v: number) => (v > -100 ? v.toFixed(1) : '—');
</script>

{#if app.project}
  <div class="master">
    <header>
      <button onclick={() => (app.screen = 'console')}>Console</button>
      <h1>Master</h1>
      <span class="muted">{app.project.name}</span>
      <Snapshots />
    </header>
  <section class="card" aria-label="Make space">
    <h3>Make space for speech</h3>
    <label class="pick">
      <span>While it talks</span>
      <select value={app.project.makeSpace.mode} onchange={(e) => setMode(e.currentTarget.value as SpaceMode)}>
        {#each SPACE_MODES as mode}<option value={mode}>{SPACE_NAMES[mode]}</option>{/each}
      </select>
    </label>
    {#if app.project.makeSpace.mode !== 'off'}
      <label class="pick">
        <span>Speech is</span>
        <select value={app.project.makeSpace.voice} onchange={(e) => edit((p) => (p.makeSpace.voice = e.currentTarget.value))}>
          {#each app.project.sounds as sound (sound.id)}<option value={sound.id}>{sound.name}</option>{/each}
        </select>
      </label>
      <div class="knobs">
        <Knob control={amount} value={app.project.makeSpace.amount} onchange={(v) => edit((p) => (p.makeSpace.amount = v), 'space')} />
      </div>
    {/if}
  </section>
  <section class="card" aria-label="Reverb room">
    <h3>Reverb room</h3>
    <div class="knobs">
      {#each room as [key, control]}
        <Knob {control} value={app.project.returns[0]!.reverb![key]} onchange={(v) => edit((p) => (p.returns[0]!.reverb![key] = v), `room:${key}`)} />
      {/each}
    </div>
  </section>
  <section class="card" aria-label="Limiter">
    <h3>Limiter</h3>
    <div class="knobs">
      {#each limiter as [key, control]}
        <Knob {control} value={app.project.master[key]} onchange={(v) => edit((p) => (p.master[key] = v), `master:${key}`)} />
      {/each}
    </div>
    <p class="muted">The last thing before your ears, and always on. Push and ceiling apply to Space.</p>
  </section>
  <section class="card" aria-label="Meters">
    <h3>Meters</h3>
    <div class="readings">
      <span>Loudness <b data-testid="lufs">{level(app.transport.lufs)}</b> LUFS</span>
      <button class="plain" onclick={() => (held = -120)}>True peak <b data-testid="true-peak">{level(held)}</b> dBTP</button>
    </div>
    <canvas bind:this={canvas} width="640" height="160" aria-label="Spectrum"></canvas>
  </section>
  <section class="card" aria-label="Print">
    <h3>Print</h3>
    <div class="row">
      <button class="primary" disabled={!!app.export && app.export.done < 1} onclick={exportSong}>
        {app.export && app.export.done < 1 ? `Rendering ${Math.floor(app.export.done * 100)}%` : 'Render WAV files'}
      </button>
      {#each app.export?.files ?? [] as { kind, file }}
        <button class="primary" onclick={() => saveExport(file, kind)}>Save {kind}</button>
      {/each}
      <button onclick={downloadDecisions}>Save decision file</button>
    </div>
    <p class="muted">24-bit, 48 kHz, with the full room, at matched loudness. The same song gives the same file every time.</p>
  </section>
  </div>
{/if}

<style>
  .master {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    align-content: start;
    gap: 6px;
    box-sizing: border-box;
    height: 100%;
    padding: 6px 10px 10px;
    overflow-y: auto;
  }
  header {
    grid-column: 1 / -1;
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .pick {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    margin-bottom: 6px;
    font-size: 14px;
  }
  .pick span {
    width: 9ch;
  }
  .pick select {
    flex: 1;
    min-width: 0;
  }
  .knobs {
    display: flex;
    justify-content: space-around;
    --knob-width: 84px;
  }
  .readings {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    font-size: 14px;
  }
  .readings button {
    gap: 4px;
  }
  canvas {
    width: 100%;
    height: 80px;
  }
  p {
    margin: 6px 0 0;
  }
</style>
