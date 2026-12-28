<script lang="ts">
  // The song's tempo, time signature and key. The tempo draws the grid and steps the snap: no
  // audio is ever moved to fit it.
  import { onMount } from 'svelte';
  import { songLevels } from '../session/levels.ts';
  import { barAt, spans } from '../session/view.ts';
  import { estimateTempo, Taps } from '../session/tempo.ts';
  import { KEYS } from '../effects.ts';
  import { app, edit } from '../state.svelte.ts';

  let { onclose }: { onclose: () => void } = $props();


  const taps = new Taps();
  let typed = $state(app.project!.tempo.bpm?.toString() ?? '');
  /** The tempo heard in the audio: undefined while listening, null when there is none to hear. */
  let heard = $state<number | null>();
  let from = $state('the drums');

  const tempo = $derived(app.project!.tempo);
  const changes = $derived(tempo.changes ?? []);
  // A change goes on the bar the playhead is in, the second at the earliest.
  const next = $derived(tempo.bpm ? Math.max(2, barAt({ ...tempo, bpm: tempo.bpm }, app.transport.frame)) : 0);

  function addChange() {
    const before = spans({ ...tempo, bpm: tempo.bpm! }).filter((s) => s.bar <= next).at(-1)!;
    const change = { bar: next, bpm: before.bpm, beats: before.beats, unit: before.unit };
    edit((p) => (p.tempo.changes = [...(p.tempo.changes ?? []).filter((c) => c.bar !== next), change].sort((a, b) => a.bar - b.bar)));
  }

  function changeAt(bar: number, key: 'bpm' | 'beats' | 'unit', value: number) {
    if (key === 'bpm' && !(value >= 30 && value <= 300)) return;
    edit((p) => (p.tempo.changes!.find((c) => c.bar === bar)![key] = value), `tempo:${bar}:${key}`);
  }

  function removeChange(bar: number) {
    edit((p) => (p.tempo.changes = p.tempo.changes!.filter((c) => c.bar !== bar)));
  }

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
    heard = estimateTempo(await songLevels(project, sounds));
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
  {#if tempo.bpm}
    <ul aria-label="Changes">
      {#each changes as c (c.bar)}
        <li class="row">
          <span>Bar {c.bar}</span>
          <input inputmode="decimal" aria-label="Beats a minute from bar {c.bar}" value={c.bpm} onchange={(e) => changeAt(c.bar, 'bpm', Number(e.currentTarget.value))} />
          <select aria-label="Beats in a bar from bar {c.bar}" value={c.beats} onchange={(e) => changeAt(c.bar, 'beats', Number(e.currentTarget.value))}>
            {#each [2, 3, 4, 5, 6, 7, 9, 12] as beats}<option value={beats}>{beats}</option>{/each}
          </select>
          <select aria-label="Note from bar {c.bar}" value={c.unit} onchange={(e) => changeAt(c.bar, 'unit', Number(e.currentTarget.value))}>
            <option value={4}>quarter</option>
            <option value={8}>eighth</option>
          </select>
          <button aria-label="Remove the change at bar {c.bar}" onclick={() => removeChange(c.bar)}>✕</button>
        </li>
      {/each}
    </ul>
    <button onclick={addChange}>Change tempo or time at bar {next}</button>
  {/if}
  <div class="actions">
    {#if tempo.bpm}<button onclick={() => set(null)}>Forget the tempo</button>{/if}
    <button class="primary" onclick={onclose}>Done</button>
  </div>
</dialog>

<style>
  dialog {
    width: 380px;
    max-height: calc(100% - 16px);
    overflow-y: auto;
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    align-items: center;
    margin-bottom: 8px;
  }
  li span {
    flex: none;
  }
  li input {
    width: 72px;
    font-size: 16px;
  }
  li select {
    width: auto;
    min-width: 0;
  }
  li button {
    flex: none;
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
