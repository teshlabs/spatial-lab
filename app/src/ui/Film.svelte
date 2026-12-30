<script lang="ts">
  import { backable } from '../back.ts';
  // A film beside the timeline: muted, held to the song, with the timecode and how loud the voices
  // come out.
  import { RATE } from '../audio/engine.ts';
  import { DELIVERY_SETTINGS, timecode, timecodeSamples } from '../delivery.ts';
  import { offBy, pictureTime } from '../session/picture.ts';
  import { app, dialogueLoudness, edit, setPicture } from '../state.svelte.ts';
  import { videoFile } from '../storage/opfs.ts';

  const { onclose }: { onclose: () => void } = $props();

  const project = $derived(app.project!);
  const delivery = $derived({ ...DELIVERY_SETTINGS, ...project.delivery });
  const picture = $derived(project.picture);
  const zero = $derived(timecodeSamples(delivery.start, delivery.frameRate) ?? 0);
  const seconds = $derived(app.transport.frame / RATE);

  let video = $state<HTMLVideoElement>();
  let url = $state('');
  let failed = $state('');

  $effect(() => {
    // Read again when another film is chosen.
    void picture?.name;
    let made = '';
    failed = '';
    void videoFile(project.id).then((file) => {
      if (file && picture) url = made = URL.createObjectURL(file);
    });
    return () => {
      url = '';
      if (made) URL.revokeObjectURL(made);
    };
  });

  $effect(() => {
    if (!video || !url) return;
    const at = pictureTime(seconds, picture?.start ?? 0, video.duration || Infinity);
    const playing = app.transport.playing && at !== null;
    if (at !== null && offBy(video.currentTime, at, playing)) video.currentTime = at;
    if (playing && video.paused) void video.play().catch(() => {});
    else if (!playing && !video.paused) video.pause();
  });

  /** The song time the film starts at, written as a timecode from the song's start. */
  const startAt = $derived(timecode(zero + Math.round((picture?.start ?? 0) * RATE), delivery.frameRate));
  function setStart(text: string) {
    const at = timecodeSamples(text, delivery.frameRate);
    if (at !== null) edit((p) => (p.picture!.start = (at - zero) / RATE));
  }
</script>

<section class="film" aria-label="Picture">
  <header>
    <output aria-label="Timecode">{timecode(zero + app.transport.frame, delivery.frameRate)}</output>
    <button {@attach backable(onclose)} onclick={onclose} aria-label="Close the picture">✕</button>
  </header>
  {#if url}
    <!-- The song is the sound of this film; its own is not played. -->
    <video bind:this={video} src={url} muted playsinline onerror={() => (failed = 'This video cannot be played here.')}></video>
  {/if}
  {#if failed}<p role="alert">{failed}</p>{/if}
  <div class="row">
    <label class="choose">
      {picture ? 'Another film' : 'Choose a film'}
      <input type="file" accept="video/*" onchange={(e) => e.currentTarget.files?.[0] && void setPicture(e.currentTarget.files[0])} />
    </label>
    {#if picture}<button onclick={() => void setPicture(null)}>Remove</button>{/if}
  </div>
  {#if picture}
    <label>Film starts at
      <input value={startAt} onchange={(e) => setStart(e.currentTarget.value)} />
    </label>
  {/if}
  <div class="row">
    <button onclick={() => void dialogueLoudness()} disabled={app.dialogue === 'measuring'}>Dialogue loudness</button>
    <output aria-label="Dialogue loudness">
      {app.dialogue === 'measuring' ? 'Measuring' : app.dialogue === null ? '' : app.dialogue === 'none' ? 'No sound is marked as a voice.' : `${app.dialogue.toFixed(1)} LUFS, voices alone`}
    </output>
  </div>
</section>

<style>
  .film {
    position: absolute;
    top: 8px;
    right: 8px;
    z-index: 5;
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: min(300px, 45%);
    max-height: calc(100% - 16px);
    overflow-y: auto;
    padding: 8px;
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 8px;
    box-shadow: 0 6px 18px #000a;
    font-size: 14px;
  }
  header,
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  header output {
    font-size: 20px;
    font-variant-numeric: tabular-nums;
  }
  video {
    width: 100%;
    background: #000;
  }
  button,
  .choose {
    min-height: 44px;
  }
  .choose {
    display: flex;
    align-items: center;
    padding: 0 12px;
    border: 1px solid var(--line);
    border-radius: 6px;
  }
  .choose input {
    position: absolute;
    width: 1px;
    height: 1px;
    opacity: 0;
  }
  label input:not([type]) {
    width: 9em;
    min-height: 44px;
  }
  p {
    margin: 0;
    color: var(--bad);
  }
</style>
