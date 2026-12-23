<script lang="ts">
  import { app, createSong, open, openDemo, remove, seconds } from '../state.svelte.ts';
  import { songFrames } from '../project.ts';
  import FileButton from './FileButton.svelte';

  let { oncheck }: { oncheck: () => void } = $props();

  let confirming = $state('');
</script>

<header class="top"><h1>Spatial Lab</h1></header>

<main>
  <p class="muted">Choose one WAV file for each sound, all starting at the same moment. They stay on this device.</p>
  <div class="row">
    <FileButton label="New song" multiple testid="new-song" onfiles={createSong} />
    <button onclick={openDemo}>Demo song</button>
    <button onclick={oncheck}>Engine check</button>
  </div>

  {#if app.projects.length}
    <h2>Songs</h2>
    <ul class="list">
      {#each app.projects as project (project.id)}
        <li class="card">
          <button class="wide plain" onclick={() => open(project.id)}>
            <span>{project.name}</span>
            <span class="muted">{project.sounds.length === 1 ? '1 sound' : `${project.sounds.length} sounds`}, {seconds(songFrames(project))}</span>
          </button>
          {#if confirming === project.id}
            <button class="danger" onclick={() => remove(project.id)}>Delete</button>
            <button onclick={() => (confirming = '')}>Keep</button>
          {:else}
            <button aria-label="Delete {project.name}" onclick={() => (confirming = project.id)}>✕</button>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}

  <p class="muted small"><a href="filters/LICENSE.txt">Renderer licence</a> · <a href="filters/PATENTS.txt">Patent licence</a></p>
</main>

<style>
  .card {
    display: flex;
    gap: 8px;
    align-items: stretch;
  }
  .wide {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: center;
    min-width: 0;
  }
  .small {
    margin-top: 32px;
  }
</style>
