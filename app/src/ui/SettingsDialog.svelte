<script lang="ts">
  import { ACCENTS, choose, settings, type Settings } from '../settings.svelte.ts';

  import { bridge } from '../native/device.ts';
  import Help from './Help.svelte';
  import UpdateStatus from './UpdateStatus.svelte';

  let { onclose }: { onclose: () => void } = $props();
  let help = $state(false);

  function open(dialog: HTMLDialogElement) {
    dialog.showModal();
  }
</script>

{#snippet toggle(key: 'notices' | 'names' | 'loudness' | 'awake', name: string, what: string)}
  <label class="row">
    <span><b>{name}</b><small>{what}</small></span>
    <input type="checkbox" checked={settings[key]} onchange={(e) => choose(key, e.currentTarget.checked)} />
  </label>
{/snippet}

<dialog {@attach open} onclose={(e) => e.target === e.currentTarget && onclose()} aria-label="Settings">
  <header>
    <h2>Settings</h2>
    <button onclick={() => (help = true)}>How to use</button>
    <button onclick={onclose}>Done</button>
  </header>
  {#if help}<Help onclose={() => (help = false)} />{/if}

  {#if bridge()}
    <h3>Updates</h3>
    <UpdateStatus full />
  {/if}

  <h3>Appearance</h3>
  <div class="row">
    <span><b>Accent colour</b></span>
    <div class="swatches" role="radiogroup" aria-label="Accent colour">
      {#each Object.entries(ACCENTS) as [name, colour]}
        <button
          role="radio"
          aria-label={name}
          aria-checked={settings.accent === name}
          style:--swatch={colour}
          onclick={() => choose('accent', name as Settings['accent'])}
        ></button>
      {/each}
    </div>
  </div>
  <label class="row">
    <span><b>Opening</b><small>What is seen and heard when the app starts.</small></span>
    <select value={settings.opening} onchange={(e) => choose('opening', e.currentTarget.value as Settings['opening'])}>
      <option value="on">With sound</option>
      <option value="silent">Silent</option>
      <option value="off">Off</option>
    </select>
  </label>

  <h3>Screen</h3>
  {@render toggle('names', 'Names on the Stage', 'Each sound is labelled where it stands.')}
  {@render toggle('loudness', 'Loudness in the top bar', 'The running LUFS reading.')}
  {@render toggle('awake', 'Keep the screen on', 'While the song is playing.')}

  <h3>Touch</h3>
  <label class="row">
    <span><b>Press and hold</b><small>How long before a sound's options open.</small></span>
    <select value={String(settings.hold)} onchange={(e) => choose('hold', Number(e.currentTarget.value))}>
      <option value="350">Short</option>
      <option value="550">Medium</option>
      <option value="800">Long</option>
    </select>
  </label>

  <h3>Notices</h3>
  {@render toggle('notices', 'Performance notices', 'A small message if the device cannot keep up. Swipe it away.')}
</dialog>

<style>
  dialog {
    width: 480px;
    max-height: 380px;
  }
  header {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  h2 {
    margin: 0;
    font-size: 18px;
  }
  h3 {
    margin: 12px 0 0;
    font-size: 14px;
    color: var(--muted);
  }
  .row {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 46px;
    border-bottom: 1px solid var(--line);
  }
  .row > span {
    flex: 1;
    display: flex;
    flex-direction: column;
  }
  small {
    font-size: 13px;
    color: var(--muted);
  }
  input {
    width: 24px;
    height: 24px;
    accent-color: var(--amber);
  }
  select {
    width: 130px;
  }
  .swatches {
    display: flex;
    gap: 6px;
  }
  .swatches button {
    width: 44px;
    min-width: 0;
    background: var(--swatch);
    border: 3px solid var(--raised);
  }
  .swatches button[aria-checked='true'] {
    border-color: var(--text);
  }
</style>
