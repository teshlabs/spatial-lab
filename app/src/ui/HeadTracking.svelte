<script lang="ts">
  import { canTrack, recentre, setTracking, track, tracking } from '../control/tracking.svelte.ts';

  const { onclose }: { onclose: () => void } = $props();
  const AXES = [['yaw', 'Turning'], ['pitch', 'Nodding'], ['roll', 'Tilting']] as const;
</script>

<dialog {@attach (d: HTMLDialogElement) => d.showModal()} {onclose} aria-label="Head tracking">
  <h2>Head tracking</h2>
  <p>
    A tracker on your headphones sends where your head points as OSC to this phone, over Wi-Fi: /ypr, or quaternions as
    head-tracking plugins send them. What you hear turns with you. It is for listening only and is not in a render.
  </p>
  <p>Earphones with their own head tracker keep it for the phone's system, which does not let apps read it.</p>
  {#if !canTrack()}
    <p role="alert">Head tracking needs the Android app.</p>
  {:else}
    <label>
      Port
      <input type="number" aria-label="Port" min="1024" max="65535" value={tracking.port} onchange={(e) => setTracking({ port: +e.currentTarget.value })} />
    </label>
    {#if tracking.problem}<p role="alert">{tracking.problem}</p>{/if}
    {#if tracking.on}
      <p role="status">
        {tracking.arriving
          ? `Turned ${tracking.at.yaw.toFixed(0)}°, nodding ${tracking.at.pitch.toFixed(0)}°, tilted ${tracking.at.roll.toFixed(0)}°`
          : 'Waiting for the tracker.'}
      </p>
    {/if}
    <div class="row" role="group" aria-label="Turn round an axis">
      {#each AXES as [axis, name]}
        <button aria-pressed={tracking.flips[axis]} onclick={() => setTracking({ flips: { ...tracking.flips, [axis]: !tracking.flips[axis] } })}>
          Reverse {name.toLowerCase()}
        </button>
      {/each}
    </div>
  {/if}
  <div class="row">
    {#if canTrack()}
      <button aria-pressed={tracking.on} onclick={() => track(!tracking.on)}>{tracking.on ? 'Tracking on' : 'Start tracking'}</button>
      <button disabled={!tracking.arriving} onclick={recentre}>This is the front</button>
    {/if}
    <button class="primary" onclick={onclose}>Done</button>
  </div>
</dialog>
