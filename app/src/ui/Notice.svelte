<script lang="ts">
  // A small message in the corner: it stands for a while, and a swipe or its cross puts it away.
  import { onMount, type Snippet } from 'svelte';

  let { put, lasts = 12000, children }: { put?: () => void; lasts?: number; children: Snippet } = $props();

  let from: number | null = null;
  let moved = $state(0);

  onMount(() => {
    if (!put) return;
    const timer = setTimeout(put, lasts);
    return () => clearTimeout(timer);
  });

  function release() {
    if (Math.abs(moved) > 60) put?.();
    from = null;
    moved = 0;
  }
</script>

<p
  style:translate="{moved}px"
  style:opacity={1 - Math.min(0.8, Math.abs(moved) / 160)}
  onpointerdown={(e) => {
    if (!put || (e.target as HTMLElement).closest('button')) return;
    from = e.clientX;
    e.currentTarget.setPointerCapture(e.pointerId);
  }}
  onpointermove={(e) => from !== null && (moved = e.clientX - from)}
  onpointerup={release}
  onpointercancel={release}
>
  <span>{@render children()}</span>
  {#if put}<button aria-label="Close this notice" onclick={put}>✕</button>{/if}
</p>

<style>
  p {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 4px 0 0;
    padding: 2px 4px 2px 10px;
    min-height: 34px;
    font-size: 13px;
    line-height: 16px;
    background: var(--raised);
    border: 1px solid var(--line);
    border-radius: 8px;
    pointer-events: auto;
    touch-action: none;
  }
  span {
    flex: 1;
  }
  button {
    flex: none;
    min-width: 32px;
    min-height: 32px;
    padding: 0;
    background: none;
    border: 0;
    box-shadow: none;
  }
</style>
