<script lang="ts">
  import { backBase } from '../back.ts';
  // What has just been brought in: each sound's number, name, colour and type, before the song
  // opens. Nothing is placed here: every sound starts in front at one metre.
  import { MAX_SOUNDS } from '../audio/engine.ts';
  import { COLOURS, KINDS, songFrames, suggestsBed, type Kind, type Sound } from '../project.ts';
  import { addSounds, app, close, openSession, save, seconds, setKind } from '../state.svelte.ts';
  import FileButton from './FileButton.svelte';
  import Mark from './Mark.svelte';
  import { megabytes } from '../import/space.ts';
  import { goSideways } from './screen.svelte.ts';

  const kindName: Record<Kind, string> = { voice: 'Voice', drum: 'Drum', bass: 'Bass', keys: 'Keys', string: 'String', effect: 'Effect' };

  let chosen = $state('');

  const sounds = $derived(app.project?.sounds ?? []);
  const sound = $derived(sounds.find((s) => s.id === chosen) ?? sounds[0]);
  const number = $derived(sound ? sounds.indexOf(sound) + 1 : 0);
  // Files still being converted, and files refused, in the order they were picked.
  const waiting = $derived((app.stems ?? []).filter((f) => f.done < 1 || f.refused));
  const count = $derived(sounds.length === 1 ? '1 file' : `${sounds.length} files`);

  function change(set: (s: Sound) => void) {
    set(sound!);
    save();
  }

  function enter() {
    void goSideways();
    void openSession();
  }
</script>

{#if app.project}
  <div class="load">
    <header>
      <button class="home" aria-label="Back to songs" disabled={!!app.busy} {@attach backBase(close)} onclick={close}><Mark width={34} /></button>
      <h1>Load stems</h1>
      <p>{count}, all start together, {seconds(songFrames(app.project))}{app.needed ? `, about ${megabytes(app.needed)} stored` : ''}</p>
      {#if sounds.length < MAX_SOUNDS}<FileButton label="Add files" multiple testid="add-files" onfiles={addSounds} />{/if}
      <!-- Open as soon as there is one sound; the rest arrive in the song. -->
      <button class="primary open" disabled={!sounds.length} onclick={enter}>Open session</button>
    </header>

    <ul class="files">
      {#each sounds as s, i (s.id)}
        <li>
          <button class={['file', { chosen: s === sound }]} aria-pressed={s === sound} onclick={() => (chosen = s.id)}>
            <span class="number" style:background={s.colour}>{i + 1}</span>
            <span class="names"><b>{s.name}</b><small>{s.file}</small></span>
          </button>
        </li>
      {/each}
      {#each waiting as f (f.id)}
        <li class={['pending', { refused: f.refused }]} role="status">
          <span class="names">
            <b>{f.file}</b>
            <small>{f.refused ? `Not loaded: ${f.refused}` : `Loading ${Math.floor(f.done * 100)}%`}</small>
          </span>
          {#if !f.refused}<i style:width="{f.done * 100}%"></i>{/if}
        </li>
      {/each}
    </ul>

    <section aria-label="Selected object">
      {#if sound}
        <label class="name">
          <span>Object {number}</span>
          <input value={sound.name} onchange={(e) => change((s) => (s.name = e.currentTarget.value.trim() || s.name))} />
        </label>
        <div class="group" role="group" aria-label="What it is">
          <span>What it is</span>
          <div class="kinds">
            {#each KINDS as kind}
              <button aria-pressed={sound.kind === kind} onclick={() => setKind(sound, kind)}>{kindName[kind]}</button>
            {/each}
          </div>
        </div>
        <div class="group" role="group" aria-label="In an Atmos file">
          <span>In an Atmos file</span>
          <div class="kinds">
            <button aria-pressed={!sound.bed} onclick={() => change((s) => (s.bed = false))}>Object</button>
            <button aria-pressed={!!sound.bed} onclick={() => change((s) => (s.bed = true))}>Bed</button>
          </div>
          {#if !sound.bed && suggestsBed(sound.file)}<small>Its name suggests the bed.</small>{/if}
        </div>
        <div class="group" role="group" aria-label="Colour">
          <span>Colour</span>
          <div class="colours">
            {#each COLOURS as colour, i}
              <button
                class="swatch"
                aria-label="Colour {i + 1}"
                aria-pressed={sound.colour === colour}
                style:background={colour}
                onclick={() => change((s) => (s.colour = colour))}
              ></button>
            {/each}
          </div>
        </div>
        <p class="note">It starts in front of you at 1 m. Placing it is your decision, so the app never guesses.</p>
      {/if}
    </section>
  </div>
{/if}

<style>
  .load {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 227px;
    grid-template-rows: 48px minmax(0, 1fr);
    width: 100%;
    height: 100%;
  }
  header {
    grid-column: 1 / 3;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 0 14px;
    background: linear-gradient(#3a332b, #26211b 55%, #1d1915);
    box-shadow: inset 0 1px 0 #5a5044, 0 2px 5px #000;
  }
  .home {
    padding: 0;
    background: none;
    border: 0;
    box-shadow: none;
  }
  h1 {
    font-size: 20px;
    font-weight: 600;
  }
  header p {
    flex: 1;
    margin: 0;
    font-size: 14px;
    color: var(--muted);
  }
  .open {
    width: 120px;
  }
  .files {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(155px, 1fr));
    align-content: start;
    gap: 5px 6px;
    margin: 0;
    padding: 9px 14px;
    overflow-y: auto;
    list-style: none;
  }
  .file,
  .pending {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: flex-start;
    width: 100%;
    height: 40px;
    padding: 0;
    overflow: hidden;
    text-align: left;
    background: linear-gradient(#2f2922, #241f1a);
    border-radius: 5px;
    box-shadow: inset 0 1px 0 #4a4238, 0 1px 2px #000;
    border: 0;
  }
  .file.chosen {
    color: var(--text);
    box-shadow: 0 0 0 2px #ffc46b;
  }
  .file[aria-pressed='true'] {
    background: linear-gradient(#3b342b, #2c261f);
  }
  .number {
    align-self: stretch;
    display: flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 26px;
    font-weight: 700;
    color: #17100a;
  }
  .names {
    display: flex;
    flex-direction: column;
    min-width: 0;
    padding: 0 6px 0 7px;
  }
  .names b,
  .names small {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .names b {
    font-size: 15px;
    line-height: 17px;
  }
  .names small {
    font-size: 14px;
    line-height: 13px;
    color: var(--muted);
  }
  .pending i {
    position: absolute;
    left: 0;
    bottom: 0;
    height: 2px;
    background: var(--amber);
  }
  .refused {
    height: auto;
    min-height: 40px;
  }
  .refused .names small {
    white-space: normal;
    color: var(--bad);
  }
  section {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 9px 14px;
    overflow-y: auto;
    background: linear-gradient(90deg, #0b0907, #2a251e 8px, #211d18);
  }
  .name,
  .group {
    display: flex;
    flex-direction: column;
    gap: 3px;
    font-size: 14px;
    color: var(--muted);
  }
  .name input {
    height: 40px;
    width: 100%;
    font-size: 20px;
    color: #ffc46b;
  }
  .kinds {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 4px;
  }
  .kinds button {
    min-width: 0;
    height: 40px;
    padding: 0;
  }
  .colours {
    display: grid;
    grid-template-columns: repeat(6, 1fr);
    gap: 4px;
  }
  .swatch {
    min-width: 0;
    height: 40px;
    padding: 0;
  }
  .swatch[aria-pressed='true'] {
    box-shadow: 0 0 0 2px #fff3dd;
  }
  .note {
    margin: 0;
    font-size: 14px;
    color: var(--muted);
  }
</style>
