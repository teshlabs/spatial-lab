<script lang="ts">
  // The song's tempo, time signature and key. The tempo draws the grid and steps the snap: no
  // audio is ever moved to fit it.
  import { onMount } from 'svelte';
  import { songFrames } from '../project.ts';
  import { loadPeaks } from '../session/load-peaks.ts';
  import { PEAK_BLOCK } from '../session/peaks.ts';
  import { estimateTempo, Taps } from '../session/tempo.ts';
  import { app, edit } from '../state.svelte.ts';

  let { onclose }: { onclose: () => void } = $props();

  const KEYS = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'].flatMap((k) => [`${k} major`, `${k} minor`]);

  const taps = new Taps();
  let typed = $state(app.project!.tempo.bpm?.toString() ?? '');
  /** The tempo heard in the audio: undefined while listening, null when there is none to hear. */
  let heard = $state<number | null>();
  let from = $state('the drums');

  const tempo = $derived(app.project!.tempo);

  function set(bpm: number | null) {
    typed = bpm?.toString() ?? '';
    edit((p) => (p.tempo.bpm = bpm), 'tempo');
  }

  function type(text: string) {
    const bpm = Math.round(Number(text) * 10) / 10;
    if (bpm >= 30 && bpm <= 300) set(bpm);
    else typed = tempo.bpm?.toString() ?? '';
  }

  /** Listens to the drums, or to everything when none is marked as a drum. */
  async function listen() {
    const project = app.project!;
    let sounds = project.sounds.filter((s) => s.kind === 'drum' || s.role === 'percussion');
    if (!sounds.length) {
      sounds = project.sounds;
      from = 'the song';
    }
    const levels = new Float32Array(Math.ceil(songFrames(project) / PEAK_BLOCK));
    for (const s of sounds) {
      for (const clip of s.clips) {
        const peaks = await loadPeaks(project.id, s.takes.find((t) => t.id === clip.audio)!);
        const first = Math.ceil(clip.start / PEAK_BLOCK);
        const end = Math.floor((clip.start + clip.length) / PEAK_BLOCK);
        for (let i = first; i < end; i++) {
          const at = clip.offset + i * PEAK_BLOCK - clip.start;
          levels[i] = Math.max(levels[i]!, peaks.height(at, at + PEAK_BLOCK));
        }
      }
    }
    heard = estimateTempo(levels);
  }

  function open(dialog: HTMLDialogElement) {
    dialog.showModal();
  }

  onMount(() => void listen());
</script>

<dialog {@attach open} {onclose} aria-label="Tempo and key">
  <div class="row">
    <label>
      Beats a minute
      <input inputmode="decimal" placeholder="not set" bind:value={typed} onchange={() => type(typed)} />
    </label>
    <button
      class="tap"
      onpointerdown={(e) => {
        const bpm = taps.tap(e.timeStamp);
        if (bpm && bpm >= 30 && bpm <= 300) set(bpm);
      }}>Tap</button
    >
  </div>
  <p role="status">
    {#if heard === undefined}
      Listening to {from}…
    {:else if heard}
      <button onclick={() => set(heard!)}>Use {heard} from {from}</button>
    {:else}
      No steady beat was heard in {from}.
    {/if}
  </p>
  <div class="row">
    <label>
      Beats in a bar
      <select value={tempo.beats} onchange={(e) => edit((p) => (p.tempo.beats = Number(e.currentTarget.value)))}>
        {#each [2, 3, 4, 5, 6, 7, 9, 12] as beats}<option value={beats}>{beats}</option>{/each}
      </select>
    </label>
    <label>
      Each a
      <select value={tempo.unit} onchange={(e) => edit((p) => (p.tempo.unit = Number(e.currentTarget.value)))}>
        <option value={4}>quarter</option>
        <option value={8}>eighth</option>
      </select>
    </label>
    <label>
      Key
      <select value={app.project!.key ?? ''} onchange={(e) => edit((p) => (p.key = e.currentTarget.value || null))}>
        <option value="">not set</option>
        {#each KEYS as key}<option value={key}>{key}</option>{/each}
      </select>
    </label>
  </div>
  <div class="actions">
    {#if tempo.bpm}<button onclick={() => set(null)}>Forget the tempo</button>{/if}
    <button class="primary" onclick={onclose}>Done</button>
  </div>
</dialog>

<style>
  dialog {
    width: 340px;
  }
  .row {
    display: flex;
    align-items: flex-end;
    gap: 8px;
  }
  label {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 3px;
    font-size: 14px;
    color: var(--muted);
  }
  input,
  select {
    width: 100%;
  }
  input {
    font-size: 20px;
  }
  .tap {
    width: 90px;
  }
  p {
    display: flex;
    align-items: center;
    min-height: 40px;
    margin: 8px 0;
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 6px;
    margin-top: 10px;
  }
</style>
