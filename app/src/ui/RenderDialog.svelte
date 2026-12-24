<script lang="ts">
  // Every file the song can be turned into, said plainly, each made and saved with one press.
  import { fileSetup } from '../setups.ts';
  import { app, downloadDecisions, exportMore, exportSong, saveExport, saveMore, saveSession } from '../state.svelte.ts';
  import type { More } from '../export/more.worker.ts';

  let { onclose }: { onclose: () => void } = $props();

  const setup = $derived(fileSetup(app.project!.layout));
  const EARS = [
    ['binaural', 'Binaural', 'The 3D mix for headphones. 24-bit WAV.'],
    ['stereo', 'Stereo', 'For speakers and ordinary release. 24-bit WAV.'],
  ] as const;
  const OTHERS = $derived<[More, string, string][]>([
    ['adm', 'ADM BWF', 'The immersive master: a 7.1.2 bed and moving objects, for delivery through a distributor.'],
    ['speakers', `${setup.name} speakers`, `${setup.channels} channels in one 24-bit WAV.`],
    ['stems', 'Stems', 'Each sound with its effects, as WAVs in a ZIP, to open in any DAW.'],
  ]);

  const printing = $derived(!!app.export && app.export.done < 1);
  const making = $derived(!!app.more && app.more.done < 1);
  const file = (kind: string) => app.export?.files.find((f) => f.kind === kind)?.file;
  let wanted = $state<string | null>(null);

  function ears(kind: 'binaural' | 'stereo') {
    const made = file(kind);
    if (made) return saveExport(made, kind);
    wanted = kind;
    if (!printing) void exportSong();
  }
  $effect(() => {
    const made = wanted && file(wanted);
    if (made) {
      saveExport(made, wanted!);
      wanted = null;
    } else if (!app.export) wanted = null;
  });

  function open(dialog: HTMLDialogElement) {
    dialog.showModal();
  }
</script>

<dialog {@attach open} {onclose} aria-label="Render">
  <header>
    <h2>Render</h2>
    <button onclick={onclose}>Done</button>
  </header>
  <ul>
    {#each EARS as [kind, name, what]}
      <li>
        <div><b>{name}</b><span>{what}</span></div>
        <button class="primary" aria-label="Render {name}" disabled={printing && wanted !== null} onclick={() => ears(kind)}>
          {file(kind) ? 'Save' : wanted === kind ? `${Math.floor((app.export?.done ?? 0) * 100)}%` : 'Render'}
        </button>
      </li>
    {/each}
    {#each OTHERS as [kind, name, what]}
      {const made = $derived(app.more?.kind === kind ? app.more : null)}
      <li>
        <div><b>{name}</b><span>{what}</span></div>
        <button class="primary" aria-label="Render {name}" disabled={making} onclick={() => (made?.file ? saveMore() : void exportMore(kind))}>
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
      <button onclick={downloadDecisions}>Save</button>
    </li>
  </ul>
  {#each app.problems as problem}<p class="bad" role="alert">{problem}</p>{/each}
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
    font-size: 13px;
    color: var(--muted);
  }
  li button {
    width: 92px;
    flex: none;
  }
</style>
