<script lang="ts">
  // A new sound from the microphone or an instrument, with the song playing alongside if wanted.
  // The microphone is asked for when Record is first pressed, not before.
  import { inputs, startRecording, type Recorder } from '../session/recorder.ts';
  import { app, recordedSound, toggle } from '../state.svelte.ts';

  const { onclose }: { onclose: () => void } = $props();

  let devices = $state<{ id: string; name: string }[]>([]);
  let device = $state('');
  let along = $state(true);
  let level = $state(0);
  let seconds = $state(0);
  let running = $state(false);
  let problem = $state('');
  let recorder: Recorder | null = null;
  let timer = 0;
  let from = 0;
  let busy = false;

  void inputs().then((found) => (devices = found));

  async function start() {
    if (busy) return;
    busy = true;
    problem = '';
    try {
      from = app.transport.frame;
      recorder = await startRecording(device, `Recording ${new Date().toTimeString().slice(0, 8).replaceAll(':', '.')}.wav`);
      running = app.capturing = true;
      seconds = 0;
      const began = performance.now();
      timer = window.setInterval(() => {
        level = recorder?.peak() ?? 0;
        seconds = (performance.now() - began) / 1000;
      }, 100);
      if (along && !app.transport.playing) toggle();
      // Now that leave has been given, the inputs have their names.
      devices = await inputs();
    } catch (error) {
      const e = error as Error;
      problem = e.name === 'NotAllowedError' ? 'The microphone was not allowed. It can be allowed in the app’s settings on the phone.' : `Not recording: ${e.message}`;
    }
    busy = false;
  }

  async function stop(keep: boolean) {
    clearInterval(timer);
    const done = recorder;
    recorder = null;
    running = false;
    level = 0;
    if (along && app.transport.playing) toggle();
    const made = await done?.stop();
    app.capturing = false;
    if (!keep || !made) return;
    await recordedSound(made.wav, along ? from : 0, along ? made.latency : 0);
    onclose();
  }

  function leave() {
    if (running) void stop(false);
    onclose();
  }
</script>

<dialog {@attach (d: HTMLDialogElement) => d.showModal()} oncancel={(e) => (e.preventDefault(), leave())} aria-label="Record a sound">
  <h2>Record a sound</h2>
  <label>Input
    <select bind:value={device} disabled={running}>
      <option value="">The system’s choice</option>
      {#each devices as d (d.id)}{#if d.id && d.id !== 'default'}<option value={d.id}>{d.name}</option>{/if}{/each}
    </select>
  </label>
  <label class="along"><input type="checkbox" bind:checked={along} disabled={running} /> Play the song while recording</label>
  <p class="hint">Wear headphones, or the song is recorded too.</p>
  <meter aria-label="Input level" min="0" max="1" high="0.9" value={level}></meter>
  {#if running}<p role="status">Recording, {Math.floor(seconds)} s{level >= 0.999 ? ', too loud' : ''}</p>{/if}
  {#if problem}<p role="alert">{problem}</p>{/if}
  <div class="row">
    {#if running}
      <button class="primary" onclick={() => void stop(true)}>Stop and keep</button>
      <button onclick={() => void stop(false)}>Discard</button>
    {:else}
      <button class="primary" onclick={() => void start()}>Record</button>
    {/if}
    <button onclick={leave}>Close</button>
  </div>
</dialog>

<style>
  dialog {
    width: min(420px, calc(100% - 16px));
    max-height: calc(100% - 16px);
    overflow-y: auto;
  }
  h2,
  p {
    margin: 0 0 8px;
  }
  label {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
  }
  select {
    flex: 1;
    min-width: 0;
    min-height: 44px;
  }
  meter {
    width: 100%;
    height: 14px;
  }
  .hint {
    font-size: 14px;
    color: var(--muted);
  }
  [role='alert'] {
    color: var(--bad);
  }
  .row {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }
  .row button {
    min-height: 44px;
  }
</style>
