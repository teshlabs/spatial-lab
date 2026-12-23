<script lang="ts">
  // What applies to the whole song: the reverb's room, the limiter and the meters.
  import { onMount } from 'svelte';
  import { MASTER, REVERB, type Control } from '../effects.ts';
  import { NO_SPACE, SPACE_MODES, SPACE_NAMES, type SpaceMode } from '../make-space.ts';
  import { app, edit, player } from '../state.svelte.ts';
  import Slider from './Slider.svelte';

  const seconds = (v: number) => `${v.toFixed(1)} s`;
  const room: [keyof typeof REVERB, Control][] = [
    ['seconds', { label: 'Time', min: 0.2, max: 6, step: 0.1, initial: REVERB.seconds, format: seconds }],
    ['damping', { label: 'Damping', min: 0, max: 0.9, step: 0.01, initial: REVERB.damping, format: (v) => `${Math.round(v * 100)}%` }],
    ['predelayMs', { label: 'Pre-delay', min: 0, max: 100, step: 1, initial: REVERB.predelayMs, format: (v) => `${v} ms` }],
  ];
  const limiter: [keyof typeof MASTER, Control][] = [
    ['pushDb', { label: 'Push', min: 0, max: 12, step: 0.5, initial: MASTER.pushDb, format: (v) => `+${v.toFixed(1)} dB` }],
    ['ceilingDb', { label: 'Ceiling', min: -12, max: -1.25, step: 0.25, initial: MASTER.ceilingDb, format: (v) => `${v.toFixed(2)} dB` }],
    ['releaseMs', { label: 'Release', min: 20, max: 500, step: 10, initial: MASTER.releaseMs, format: (v) => `${v} ms` }],
  ];

  const amount: Control = {
    label: 'Amount', min: 0.25, max: 1.5, step: 0.05, initial: NO_SPACE.amount, format: (v) => `${Math.round(v * 100)}%`,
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
  <h2>Whole song</h2>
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
      <Slider control={amount} value={app.project.makeSpace.amount} onchange={(v) => edit((p) => (p.makeSpace.amount = v), 'space')} />
    {/if}
  </section>
  <section class="card" aria-label="Reverb room">
    <h3>Reverb room</h3>
    {#each room as [key, control]}
      <Slider {control} value={app.project.returns[0]!.reverb[key]} onchange={(v) => edit((p) => (p.returns[0]!.reverb[key] = v), `room:${key}`)} />
    {/each}
  </section>
  <section class="card" aria-label="Limiter">
    <h3>Limiter</h3>
    {#each limiter as [key, control]}
      <Slider {control} value={app.project.master[key]} onchange={(v) => edit((p) => (p.master[key] = v), `master:${key}`)} />
    {/each}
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
{/if}

<style>
  .card {
    margin-bottom: 8px;
  }
  h3 {
    margin: 4px 0;
    font-size: 15px;
  }
  .pick {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    font-size: 14px;
  }
  .pick {
    margin-bottom: 6px;
  }
  .pick span {
    width: 9ch;
  }
  .pick select {
    flex: 1;
    min-width: 0;
  }
  .readings {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    font-size: 14px;
    font-variant-numeric: tabular-nums;
  }
  .readings button {
    gap: 4px;
  }
  canvas {
    width: 100%;
    height: 80px;
  }
</style>
