<script lang="ts">
  import { canFeed, check, look, play, room, setupToPlay, stop, trim } from '../control/speakers.svelte.ts';
  import { TRIMS } from '../control/speaker-out.ts';
  import { SETUPS } from '../setups.ts';
  import { app, toggle } from '../state.svelte.ts';
  import { speakersOf } from '../speakers.ts';

  const { onclose }: { onclose: () => void } = $props();

  const names = $derived(speakersOf(room.layout).map((s) => s.name));
  let chosen = $state(0);

  // Noise is for while this is open.
  function close() {
    check(-1);
    onclose();
  }

  if (canFeed()) look();
</script>

<dialog {@attach (d: HTMLDialogElement) => d.showModal()} onclose={close} aria-label="Loudspeakers">
  <h2>Loudspeakers</h2>
  {#if !canFeed()}
    <p role="alert">Playing to loudspeakers needs the Android app and a multichannel USB or HDMI output.</p>
  {:else if !room.on}
    <p>Plays {SETUPS[setupToPlay()].name} through a wired output, in the channel order {SETUPS[setupToPlay()].order}.</p>
    {#each room.found as output (output.id)}
      <button onclick={() => play(output)}>{output.name}, {output.channels} channels</button>
    {:else}
      <p role="status">No output with more than two channels is plugged in.</p>
    {/each}
    <button onclick={look}>Look again</button>
  {:else}
    <p>{SETUPS[room.layout].name} on {room.on.name}.</p>
    <div class="row">
      <button onclick={toggle}>{app.transport.playing ? 'Pause' : 'Play'}</button>
      <button onclick={stop}>Back to the phone</button>
    </div>
    <p>Pink noise at -18 dBFS names a speaker. It needs the song playing.</p>
    <div class="row" role="group" aria-label="Speaker">
      {#each names as name, i}
        <button aria-pressed={chosen === i} onclick={() => (chosen = i, room.checking >= 0 && check(i))}>{name}</button>
      {/each}
    </div>
    <button aria-pressed={room.checking === chosen} onclick={() => check(room.checking === chosen ? -1 : chosen)}>Noise on {names[chosen]}</button>
    {#each TRIMS as control}
      <label>
        {control.name}
        <input
          type="range"
          aria-label="{control.name} of {names[chosen]}"
          min={control.min}
          max={control.max}
          step={control.step}
          value={room.trims[chosen]?.[control.key] ?? 0}
          oninput={(e) => trim(chosen, { [control.key]: +e.currentTarget.value })}
        />
        <output>{room.trims[chosen]?.[control.key] ?? 0} {control.unit}</output>
      </label>
    {/each}
  {/if}
  {#if room.problem}<p role="alert">{room.problem}</p>{/if}
  <div class="row"><button class="primary" onclick={close}>Done</button></div>
</dialog>
