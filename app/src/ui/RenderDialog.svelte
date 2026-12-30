<script lang="ts">
  import { tap } from '../haptics.ts';
  // Every file the song can be turned into, said plainly, each made and saved with one press.
  import { fileSetup } from '../setups.ts';
  import { app, cancelRender, downloadDecisions, exportMore, exportSong, saveExport, saveMore, saveSession, setReference } from '../state.svelte.ts';
  import { FORMATS, type Format } from '../export/compressed.ts';
  import { lines, type Report } from '../export/report.ts';
  import type { More } from '../export/more.worker.ts';
  import Delivery from './Delivery.svelte';
  import FileButton from './FileButton.svelte';
  import SaveStatus from './SaveStatus.svelte';

  let { onclose }: { onclose: () => void } = $props();

  const setup = $derived(fileSetup(app.project!.layout));
  const EARS = [
    ['binaural', 'Binaural', 'The 3D mix for headphones.'],
    ['stereo', 'Stereo', 'For speakers and ordinary release.'],
  ] as const;
  const OTHERS = $derived<[More, string, string][]>([
    ['adm', 'ADM BWF', 'The immersive master: a 7.1.2 bed and moving objects, for delivery through a distributor.'],
    ['speakers', `${setup.name} speakers`, `${setup.channels} channels in one 24-bit WAV.`],
    ['ambisonics', 'Ambisonics', 'Third order AmbiX, 16 channels in one 24-bit WAV, for 360 and VR work.'],
    ['iamf', 'IAMF', 'The open immersive format: 7.1.4, lossless, for players and services that read it.'],
    ['objects', 'IAMF objects', 'IAMF version 2: a 7.1.4 bed and up to sixteen sounds as objects, the rest in the bed. Only newer players read it.'],
    ['stems', 'Stems', 'Each sound with its effects, as WAVs in a ZIP, to open in any DAW.'],
  ]);

  const printing = $derived(!!app.export && app.export.done < 1);
  const making = $derived(!!app.more && app.more.done < 1);
  const printed = (kind: string) => app.export?.files.find((f) => f.kind === kind);
  const file = (kind: string) => printed(kind)?.file;
  let wanted = $state<string | null>(null);
  let format = $state<Format>('wav');
  const NAMES = { wav: 'WAV', flac: 'FLAC', mp3: 'MP3' } as const;
  const ABOUT = { wav: '24-bit, 48 kHz', flac: 'Lossless, smaller than WAV', mp3: '320 kbps, smallest' } as const;

  // The song's own stereo mix beside the spatial one, at one loudness, for someone to compare.
  let pair = $state(false);
  function both() {
    pair = true;
    if (!(file('binaural') && file('stereo')) && !printing) void exportSong();
  }
  async function savePair(original: File, spatial: File) {
    await saveExport(original, 'stereo', format, 'original');
    await saveExport(spatial, 'binaural', format, 'spatial');
  }
  $effect(() => {
    if (!pair) return;
    const spatial = file('binaural'), original = file('stereo');
    if (spatial && original) {
      pair = false;
      tap();
      void savePair(original, spatial);
    } else if (!app.export) pair = false;
  });

  function ears(kind: 'binaural' | 'stereo') {
    const made = file(kind);
    if (made) return saveExport(made, kind, format);
    wanted = kind;
    if (!printing) void exportSong();
  }
  $effect(() => {
    const made = wanted && file(wanted);
    if (made) {
      tap();
      saveExport(made, wanted!, format);
      wanted = null;
    } else if (!app.export) wanted = null;
  });

  function open(dialog: HTMLDialogElement) {
    dialog.showModal();
  }
</script>

{#snippet check(name: string, report: Report | undefined, adm: boolean)}
  {#if report}
    <ul class="check" aria-label="Delivery check, {name}">
      {#each lines(report, adm) as line}
        <li class={{ good: line.passes === true, bad: line.passes === false }}>
          {line.passes === true ? '✓ ' : line.passes === false ? '✗ ' : ''}{line.text}
        </li>
      {/each}
    </ul>
  {/if}
{/snippet}

<dialog {@attach open} {onclose} aria-label="Render">
  <header>
    <h2>Render</h2>
    <div class="ends">
      {#if printing || making || app.encoding}
        <button aria-label="Cancel the render" onclick={cancelRender}>Cancel</button>
      {/if}
      <button onclick={onclose}>Done</button>
    </div>
  </header>
  <div class="pair">
    <div>
      <b>Before and after</b>
      <span>{app.project!.reference
        ? 'Your stereo mix and the spatial one, equally loud. Listen on headphones.'
        : 'Add your finished stereo song to save it beside the spatial mix, equally loud.'}</span>
    </div>
    {#if app.project!.reference}
      <button aria-label="Save before and after" disabled={pair || !!app.encoding} onclick={both}>
        {pair ? `${Math.floor((app.export?.done ?? 0) * 100)}%` : 'Save both'}
      </button>
    {:else}
      <FileButton label="Add stereo mix" testid="pair-mix" onfiles={setReference} />
    {/if}
  </div>
  <div class="formats" role="group" aria-label="Format of Binaural and Stereo">
    {#each FORMATS as each}
      <button aria-pressed={format === each} onclick={() => (format = each)}>{NAMES[each]}</button>
    {/each}
    <span>{ABOUT[format]}</span>
  </div>
  <ul>
    {#each EARS as [kind, name, what]}
      {const report = $derived(printed(kind)?.report)}
      <li>
        <div><b>{name}</b><span>{what}</span>{@render check(name, report, false)}</div>
        <button aria-label="Render {name}" disabled={(printing && wanted !== null) || !!app.encoding} onclick={() => ears(kind)}>
          {app.encoding?.kind === kind
            ? `${Math.floor(app.encoding.done * 100)}%`
            : file(kind) ? 'Save' : wanted === kind ? `${Math.floor((app.export?.done ?? 0) * 100)}%` : 'Render'}
        </button>
      </li>
    {/each}
    {#each OTHERS as [kind, name, what]}
      {const made = $derived(app.more?.kind === kind ? app.more : null)}
      <li>
        <div><b>{name}</b><span>{what}</span>{#if kind === 'adm'}<Delivery />{/if}{@render check(name, made?.report, kind === 'adm')}</div>
        <button aria-label="Render {name}" disabled={making} onclick={() => (made?.file ? saveMore() : void exportMore(kind))}>
          {made?.file ? 'Save' : made ? `${Math.floor(made.done * 100)}%` : 'Render'}
        </button>
      </li>
    {/each}
    <li>
      <div><b>Session file</b><span>The whole song with its recordings, to back up or open on another device.</span></div>
      <button aria-label="Save session file" onclick={saveSession}>Save</button>
    </li>
    <li>
      <div><b>Decision file</b><span>The song's settings and movements, as JSON.</span></div>
      <button aria-label="Save decision file" onclick={downloadDecisions}>Save</button>
    </li>
  </ul>
  {#each app.problems as problem}<p class="bad" role="alert">{problem}</p>{/each}
  <!-- In the dialog because nothing outside it is seen while it is open. -->
  <div class="saving"><SaveStatus /></div>
</dialog>

<style>
  dialog {
    width: 620px;
    max-height: 396px;
  }
  header {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .pair {
    display: flex;
    align-items: center;
    gap: 12px;
    margin: 6px 0;
  }
  .pair div {
    flex: 1;
    display: flex;
    flex-direction: column;
  }
  .pair > button {
    width: 92px;
    flex: none;
  }
  .ends {
    display: flex;
    gap: 8px;
  }
  .saving {
    position: sticky;
    bottom: 0;
  }
  h2 {
    margin: 0;
    font-size: 18px;
  }
  ul {
    margin: 8px 0 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 4px 0;
    border-top: 1px solid var(--line);
  }
  li div {
    flex: 1;
    display: flex;
    flex-direction: column;
  }
  span {
    font-size: 14px;
    color: var(--muted);
  }
  li button {
    width: 92px;
    flex: none;
  }
  .check {
    margin: 4px 0 0;
    padding: 0;
    list-style: none;
    font-size: 14px;
  }
  .check li {
    display: block;
    padding: 0;
    border: 0;
  }
  .good {
    color: var(--good);
  }
  .formats {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 4px 0;
  }
  .formats span {
    font-size: 14px;
    opacity: 0.7;
  }
</style>
