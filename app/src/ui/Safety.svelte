<script lang="ts">
  // What guards against losing work: earlier versions of the song, and a folder it is copied to.
  import { bridge } from '../native/device.ts';
  import { app, backUp, chooseBackupFolder, restoreVersion } from '../state.svelte.ts';
  import { listVersions } from '../storage/versions.ts';

  const { onrestored }: { onrestored: () => void } = $props();
  const id = $derived(app.project?.id);
  const when = (at: number) => new Date(at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  let confirming = $state(0);
</script>

{#if bridge()?.chooseBackupFolder}
  <div class="row">
    <span>
      <b>Backup folder</b>
      <small>{app.backupFolder ? `${app.backupFolder}. Each song is copied there when you leave it.` : 'None. A copy kept in a folder survives the app being removed.'}</small>
    </span>
    <button onclick={chooseBackupFolder}>{app.backupFolder ? 'Change' : 'Choose'}</button>
    {#if app.backupFolder && id}<button onclick={() => void backUp(true)}>Back up now</button>{/if}
  </div>
  {#if app.backup}<p role="status">{app.backup}</p>{/if}
{/if}
{#if id}
  <b>Earlier versions of this song</b>
  {#await listVersions(id)}
    <p>Reading</p>
  {:then versions}
    <ul aria-label="Earlier versions">
      {#each versions as version (version.at)}
        <li class="row">
          <span>{when(version.at)}<small>{version.sounds === 1 ? '1 sound' : `${version.sounds} sounds`}</small></span>
          {#if confirming === version.at}
            <button onclick={async () => (await restoreVersion(version.at), onrestored())}>Restore it</button>
            <button onclick={() => (confirming = 0)}>Keep this one</button>
          {:else}
            <button aria-label="Restore the version of {when(version.at)}" onclick={() => (confirming = version.at)}>Restore</button>
          {/if}
        </li>
      {:else}
        <li class="row"><small>None yet. One is kept each time the song is opened and as you work.</small></li>
      {/each}
    </ul>
  {/await}
{/if}

<style>
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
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
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
</style>
