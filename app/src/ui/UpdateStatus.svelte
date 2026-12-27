<script lang="ts">
  // Where a newer version stands, and the one thing to do about it.
  import { bridge } from '../native/device.ts';
  import { update, useUpdate } from '../update.svelte.ts';

  /** Whether to show the versions and Check now too, as Settings does. */
  let { full = false }: { full?: boolean } = $props();

  const now = $derived(update.app);
  const megabytes = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`;

  const line = $derived.by(() => {
    if (!now) {
      if (!update.ready) return '';
      return update.others ? 'Close the other copies of Spatial Lab first.' : 'A new version is ready.';
    }
    const version = `Version ${now.available}${now.size ? `, ${megabytes(now.size)}` : ''}`;
    if (now.waiting) return `${version} installs when the work in hand is finished.`;
    switch (now.state) {
      case 'checking':
        return 'Checking.';
      case 'ask':
        return `${version} is out. You are on mobile data.`;
      case 'downloading':
        return `Downloading ${version.toLowerCase()}: ${Math.floor(now.done * 100)}%.`;
      case 'ready':
        return `${version} is ready.`;
      case 'installing':
        return `Installing version ${now.available}.`;
      case 'failed':
        return now.message;
      case 'current':
        return full ? 'This is the newest version.' : '';
      default:
        return full && now.available ? `${version} is out.` : '';
    }
  });
  // The first screen speaks only when there is something to know.
  const shown = $derived(full || (!!line && now?.state !== 'checking'));
</script>

{#if shown}
  <div class="update" role="status">
    {#if full && now}<span class="versions">Installed: version {now.installed}{now.available ? `. Available: ${now.available}, ${megabytes(now.size)}` : ''}</span>{/if}
    <span class="line">{line}</span>
    {#if !now}
      {#if update.ready}<button onclick={useUpdate}>Update now</button>{/if}
    {:else}
      {#if now.state === 'ask'}
        <button onclick={() => bridge()!.downloadUpdate()}>Download</button>
      {:else if now.state === 'ready' && !now.waiting}
        <button onclick={() => bridge()!.installUpdate()}>Install</button>
      {:else if now.state === 'failed'}
        <button onclick={() => bridge()!.installUpdate()}>Try again</button>
      {/if}
      {#if full}
        <button disabled={now.state === 'checking' || now.state === 'downloading' || now.state === 'installing'} onclick={() => bridge()!.checkUpdate()}>Check now</button>
      {/if}
    {/if}
  </div>
{/if}

<style>
  .update {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 6px 8px;
    font-size: 15px;
  }
  .versions {
    width: 100%;
    color: var(--muted);
    font-size: 13px;
  }
  .line {
    flex: 1;
    min-width: 140px;
  }
  button {
    min-height: 40px;
    flex: none;
  }
</style>
