<script lang="ts">
  import { onMount } from 'svelte';
  import { app, refresh } from './state.svelte.ts';
  import Check from './ui/Check.svelte';
  import Frame from './ui/Frame.svelte';
  import { settings } from './settings.svelte.ts';
  import Opening from './ui/Opening.svelte';
  import LoadStems from './ui/LoadStems.svelte';
  import PhoneCheck from './ui/PhoneCheck.svelte';
  import PowerOn from './ui/PowerOn.svelte';
  import SaveStatus from './ui/SaveStatus.svelte';
  import Shell from './ui/Shell.svelte';

  let checking = $state(false);
  /** The phone check opens and closes songs as it goes, so it stands over every other screen. */
  let phone = $state(false);
  let opening = $state(settings.opening !== 'off');
  const supported = !!navigator.storage?.getDirectory && !!window.AudioWorkletNode;

  onMount(() => {
    if (supported) refresh().catch((e: Error) => app.problems.push(e.message));
  });
</script>

<Frame>
  {#if opening && supported}<Opening ondone={() => (opening = false)} />{/if}
  {#if !supported}
    <p class="page">This browser lacks private file storage or audio worklets. Current Chrome has both.</p>
  {:else if app.project && app.stems}
    <LoadStems />
  {:else if app.project}
    <Shell />
  {:else if checking}
    <Check onclose={() => (checking = false)} />
  {:else}
    <PowerOn oncheck={() => (checking = true)} onphone={() => (phone = true)} />
  {/if}
  {#if phone}<PhoneCheck onclose={() => (phone = false)} />{/if}

  <div class="saving"><SaveStatus /></div>

  {#if (app.busy && !app.stems) || app.problems.length}
    <div class="notices" role="status">
      {#if app.busy && !app.stems}<p>{app.busy}</p>{/if}
      {#each app.problems as problem}<p class="bad">{problem}</p>{/each}
      {#if !app.busy}<button onclick={() => (app.problems = [])}>OK</button>{/if}
    </div>
  {/if}
</Frame>

<style>
  .page {
    padding: 24px;
  }
  .saving {
    position: absolute;
    right: 8px;
    bottom: 8px;
    z-index: 9;
    width: min(460px, 90%);
  }
  .notices {
    position: absolute;
    left: 50%;
    bottom: 12px;
    z-index: 10;
    width: min(480px, 90%);
    padding: 0 12px 12px;
    translate: -50% 0;
    background: var(--raised);
    border: 1px solid var(--line);
    border-radius: 8px;
    box-shadow: 0 4px 16px #000a;
  }
</style>
