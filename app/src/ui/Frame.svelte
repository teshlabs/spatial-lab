<script lang="ts">
  import type { Snippet } from 'svelte';
  import Mark from './Mark.svelte';
  import { goSideways, screen } from './screen.svelte.ts';

  let { children }: { children: Snippet } = $props();
</script>

{#if screen.upright}
  <div class="upright">
    <Mark width={120} />
    <button class="primary" onclick={goSideways}>Turn your phone sideways</button>
  </div>
{/if}
<!-- Kept while upright, so that turning the phone does not lose the place. -->
<div
  class="frame"
  hidden={screen.upright}
  style:width="{screen.width}px"
  style:height="{screen.height}px"
  style:transform="scale({screen.scale})"
>
  {@render children()}
</div>

<style>
  .frame {
    position: fixed;
    top: 0;
    left: 0;
    transform-origin: 0 0;
    overflow: hidden;
    background: var(--bg);
  }
  .frame[hidden] {
    display: none;
  }
  .upright {
    height: 100dvh;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 32px;
    background: var(--brand-ground);
  }
  .upright button {
    font-size: 18px;
    padding: 0 20px;
  }
</style>
