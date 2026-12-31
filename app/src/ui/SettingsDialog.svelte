<script lang="ts">
  import Licence from './Licence.svelte';
  let reading = $state<[name: string, url: string] | null>(null);
  import { choose, settings, type Settings } from '../settings.svelte.ts';

  import { bridge } from '../native/device.ts';
  import Controllers from './Controllers.svelte';
  import Help from './Help.svelte';
  import Safety from './Safety.svelte';
  import UpdateStatus from './UpdateStatus.svelte';

  let { onclose }: { onclose: () => void } = $props();
  let help = $state(false);

  let found = $state(true);
  let box: HTMLDialogElement;

  function open(dialog: HTMLDialogElement) {
    box = dialog;
    dialog.showModal();
  }

  /** Leaves the settings whose words, or whose group's name, hold what was typed. */
  function sift(typed: string) {
    const wanted = typed.trim().toLowerCase();
    const holds = (element: Element) => element.textContent.toLowerCase().includes(wanted);
    found = false;
    for (const group of box.querySelectorAll('section')) {
      const [name, ...rows] = group.children;
      const whole = holds(name!);
      for (const row of rows) (row as HTMLElement).hidden = !(whole || holds(row));
      group.hidden = rows.every((row) => (row as HTMLElement).hidden);
      found ||= !group.hidden;
    }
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
  <input type="search" aria-label="Search settings" placeholder="Search settings" oninput={(e) => sift(e.currentTarget.value)} />
  {#if !found}<p class="none">No setting has those words.</p>{/if}

  {#if bridge()}
    <section>
    <h3>Updates and version</h3>
    <UpdateStatus full />
    </section>
  {/if}

  <section>
  <h3>Appearance</h3>
  <label class="row">
    <span><b>Touch feedback</b><small>A light tap at centre, 0 dB, snap points and when a render ends.</small></span>
    <input type="checkbox" checked={settings.haptics} onchange={(e) => choose('haptics', e.currentTarget.checked)} />
  </label>
  <label class="row">
    <span><b>Opening</b><small>Heard in full the first time, then short and silent.</small></span>
    <select value={settings.opening} onchange={(e) => choose('opening', e.currentTarget.value as Settings['opening'])}>
      <option value="on">With sound</option>
      <option value="silent">Silent</option>
      <option value="off">Off</option>
    </select>
  </label>
  </section>
  <section>
  <h3>Screen</h3>
  {@render toggle('names', 'Names on the Stage', 'Each sound is labelled where it stands.')}
  {@render toggle('loudness', 'Loudness in the top bar', 'The running LUFS reading.')}
  {@render toggle('awake', 'Keep the screen on', 'While the song is playing.')}
  {@render toggle('notices', 'Performance notices', 'A small message if the sound breaks up. Swipe it away.')}
  </section>
  <section>
  <h3>Touch</h3>
  <label class="row">
    <span><b>Press and hold</b><small>How long before a sound's options open.</small></span>
    <select value={String(settings.hold)} onchange={(e) => choose('hold', Number(e.currentTarget.value))}>
      <option value="350">Short</option>
      <option value="550">Medium</option>
      <option value="800">Long</option>
    </select>
  </label>
  </section>
  <section>
  <h3>Keeping work safe</h3>
  <Safety onrestored={onclose} />
  </section>
  <section>
  <h3>Controllers</h3>
  <Controllers />
  </section>
  <section>
  <h3>Licences</h3>
  <p class="licences">
    <button class="plain link" onclick={() => (reading = ['Renderer licence', 'filters/LICENSE.txt'])}>Renderer licence</button>
    <button class="plain link" onclick={() => (reading = ['Patent licence', 'filters/PATENTS.txt'])}>Patent licence</button>
    <button class="plain link" onclick={() => (reading = ['Font licences', 'fonts/LICENSE.txt'])}>Font licences</button>
    <button class="plain link" onclick={() => (reading = ['MP3 encoder licence', 'licences/lamejs.txt'])}>MP3 encoder licence</button>
    <button class="plain link" onclick={() => (reading = ['Room recordings', 'licences/rooms.txt'])}>Room recordings</button>
  </p>
  </section>
</dialog>

{#if reading}<Licence name={reading[0]} url={reading[1]} onclose={() => (reading = null)} />{/if}

<style>
  .link {
    padding: 14px 0;
    color: var(--amber);
    text-decoration: underline;
    min-width: 0;
  }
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
    font-size: 14px;
    color: var(--muted);
  }
  input[type='checkbox'] {
    width: 24px;
    height: 24px;
    accent-color: var(--amber);
  }
  select {
    width: 130px;
  }
  :global(section[hidden]),
  section :global([hidden]) {
    display: none !important;
  }
  .none {
    color: var(--muted);
  }
  input[type='search'] {
    box-sizing: border-box;
    width: 100%;
    height: var(--control);
  }
  .licences {
    display: flex;
    flex-wrap: wrap;
    gap: 0 18px;
    margin: 0;
  }
</style>
