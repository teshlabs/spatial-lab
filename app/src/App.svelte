<script lang="ts">
  import { onMount } from 'svelte';
  import { app, refresh } from './state.svelte.ts';
  import Home from './ui/Home.svelte';
  import Song from './ui/Song.svelte';

  const supported = !!navigator.storage?.getDirectory && !!window.AudioWorkletNode;

  onMount(() => {
    if (supported) refresh().catch((e: Error) => app.problems.push(e.message));
  });
</script>

{#if !supported}
  <main><p>This browser lacks private file storage or audio worklets. Current Chrome has both.</p></main>
{:else if app.project}
  <Song />
{:else}
  <Home />
{/if}

{#if app.busy || app.problems.length}
  <div class="notices" role="status">
    {#if app.busy}<p>{app.busy}</p>{/if}
    {#each app.problems as problem}<p class="bad">{problem}</p>{/each}
    {#if !app.busy}<button onclick={() => (app.problems = [])}>OK</button>{/if}
  </div>
{/if}
